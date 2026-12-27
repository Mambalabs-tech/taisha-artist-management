/**
 * Outbound message send — Twilio provider core.
 *
 * Mirrors `send-message.ts` but sends via Twilio's REST API instead of
 * Meta's Graph API. It:
 *
 *   1. Validates the params for the message type,
 *   2. Loads the conversation + contact + Twilio config,
 *   3. Sends to Twilio (phone formatted as whatsapp:+E.164),
 *   4. Persists the message + updates the conversation,
 *   5. Pauses any active Flow run for the contact.
 *
 * The DB persistence (message insert, conversation update, flow pause)
 * is shared with the Meta path so both providers feed the same CRM
 * inbox and message store.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { decrypt } from '@/lib/whatsapp/encryption'
import {
  twilioSendMessage,
  decryptTwilioConfig,
  formatTwilioTo,
  type TwilioSendResult,
} from '@/lib/whatsapp/twilio-api'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { resolveContactSendTarget } from '@/lib/whatsapp/wa-identity'
import { applyPendingMessageStatuses } from '@/lib/whatsapp/message-status-sync'
import type { MessageTemplate } from '@/types'
import {
  resolveTemplateRow,
  templateBodyParams,
  templateContentText,
  templateHeaderMediaUrl,
} from '@/lib/whatsapp/template-body'

export class TwilioSendError extends Error {
  readonly code: string
  readonly status: number
  constructor(code: string, message: string, status: number) {
    super(message)
    this.name = 'TwilioSendError'
    this.code = code
    this.status = status
  }
}

export interface TwilioSendMessageParams {
  conversationId: string
  messageType: string
  contentText?: string | null
  mediaUrl?: string | null
  filename?: string | null
  templateName?: string | null
  templateLanguage?: string | null
  templateParams?: string[]
  templateMessageParams?: unknown
  interactivePayload?: unknown
  replyToMessageId?: string | null
  senderId?: string | null
}

export interface TwilioSendMessageResult {
  messageId: string
  providerMessageId: string
}

export function validateTwilioSendMessageParams(params: {
  messageType: string
  contentText?: string | null
  mediaUrl?: string | null
  templateName?: string | null
  interactivePayload?: unknown
}): void {
  const { messageType, contentText, mediaUrl, templateName, interactivePayload } =
    params

  if (!messageType) {
    throw new TwilioSendError('bad_request', 'message_type is required', 400)
  }

  const allowedTypes = ['text', 'template', 'image', 'document', 'audio', 'video']
  if (!allowedTypes.includes(messageType)) {
    throw new TwilioSendError(
      'bad_request',
      `Unsupported message_type "${messageType}" for Twilio provider`,
      400
    )
  }

  if (messageType === 'text' && !contentText) {
    throw new TwilioSendError(
      'bad_request',
      'content_text is required for text messages',
      400
    )
  }

  if (messageType === 'template' && !templateName) {
    throw new TwilioSendError(
      'bad_request',
      'template_name is required for template messages',
      400
    )
  }

  const isMediaKind = ['image', 'document', 'audio', 'video'].includes(messageType)
  if (isMediaKind && !mediaUrl) {
    throw new TwilioSendError(
      'bad_request',
      `media_url is required for ${messageType} messages`,
      400
    )
  }
}

export async function sendTwilioMessage(
  db: SupabaseClient,
  accountId: string,
  params: TwilioSendMessageParams
): Promise<TwilioSendMessageResult> {
  const {
    conversationId,
    messageType,
    contentText,
    mediaUrl,
    filename,
    templateName,
    templateLanguage,
    senderId,
    templateParams,
    templateMessageParams,
    interactivePayload,
    replyToMessageId,
  } = params

  if (!conversationId) {
    throw new TwilioSendError(
      'bad_request',
      'conversation_id is required',
      400
    )
  }

  validateTwilioSendMessageParams({
    messageType,
    contentText,
    mediaUrl,
    templateName,
    interactivePayload,
  })

  // Conversation + contact, account-scoped.
  const { data: conversation, error: convError } = await db
    .from('conversations')
    .select('*, contact:contacts(*)')
    .eq('id', conversationId)
    .eq('account_id', accountId)
    .single()

  if (convError || !conversation) {
    throw new TwilioSendError('not_found', 'Conversation not found', 404)
  }

  const contact = conversation.contact

  // A contact is addressable by phone number. Twilio WhatsApp needs a
  // phone number (E.164). BSUID-only contacts can't be reached via
  // Twilio without a phone number.
  const resolvedTarget = resolveContactSendTarget(contact)
  if (!resolvedTarget || !resolvedTarget.isPhone) {
    throw new TwilioSendError(
      'bad_request',
      contact?.phone
        ? 'Invalid phone number format for Twilio WhatsApp'
        : 'Contact has no phone number — Twilio WhatsApp requires a phone number',
      400
    )
  }
  const sendTarget = resolvedTarget.target

  // Twilio config, account-scoped.
  const { data: config, error: configError } = await db
    .from('whatsapp_config')
    .select('*')
    .eq('account_id', accountId)
    .eq('provider', 'twilio')
    .single()

  if (configError || !config) {
    throw new TwilioSendError(
      'whatsapp_not_configured',
      'Twilio WhatsApp not configured. Please set up your Twilio integration first.',
      400
    )
  }

  const creds = decryptTwilioConfig({
    provider: config.provider,
    account_sid: config.account_sid ?? null,
    auth_token: config.auth_token ?? null,
  })

  if (!creds) {
    throw new TwilioSendError(
      'decryption_failed',
      'Failed to decrypt Twilio credentials',
      500
    )
  }

  // Resolve the reply target to its Twilio message_sid.
  let contextMessageSid: string | undefined
  if (replyToMessageId) {
    const { data: parent, error: parentError } = await db
      .from('messages')
      .select('message_id, conversation_id')
      .eq('id', replyToMessageId)
      .eq('conversation_id', conversationId)
      .maybeSingle()

    if (parentError || !parent) {
      throw new TwilioSendError(
        'bad_request',
        'reply_to_message_id not found in this conversation',
        400
      )
    }
    contextMessageSid = parent.message_id ?? undefined
  }

  // Template row — for Twilio, template names must be Twilio-approved
  // and configured in the Twilio Console. We look up the local row for
  // the body text but send via Twilio's API.
  let templateRow: MessageTemplate | null = null
  let sendLanguage = templateLanguage || 'en_US'
  if (messageType === 'template' && templateName) {
    const resolved = await resolveTemplateRow(
      db,
      accountId,
      templateName,
      templateLanguage
    )
    if (resolved.malformed) {
      throw new TwilioSendError(
        'template_malformed',
        'Template row is malformed locally — run "Sync from Meta" in Settings to repair it.',
        500
      )
    }
    templateRow = resolved.row
    sendLanguage = resolved.language
  }

  // Send via Twilio.
  let twilioMessageSid = ''
  try {
    const result = await twilioSendMessage(
      creds,
      {
        to: formatTwilioTo(sendTarget),
        body:
          messageType === 'template'
            ? templateContentText(
                templateRow,
                templateBodyParams(templateParams, templateMessageParams),
                contentText
              ) ?? undefined
            : contentText ?? undefined,
        mediaUrl:
          messageType === 'image' || messageType === 'document' ||
          messageType === 'audio' || messageType === 'video'
            ? mediaUrl ?? undefined
            : undefined,
      },
      config.from_number ?? undefined,
      config.messaging_service_sid ?? undefined
    )

    if (result.errorCode) {
      throw new Error(result.errorMessage ?? `Twilio send failed: ${result.errorCode}`)
    }

    twilioMessageSid = result.messageSid
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown Twilio API error'
    console.error('[send-twilio] Twilio send failed:', message)
    throw new TwilioSendError('twilio_error', `Twilio API error: ${message}`, 502)
  }

  // Persist the sent message.
  const persistedText =
    messageType === 'template'
      ? templateContentText(
          templateRow,
          templateBodyParams(templateParams, templateMessageParams),
          contentText
        )
      : (contentText ?? null)

  const { data: messageRecord, error: msgError } = await db
    .from('messages')
    .insert({
      conversation_id: conversationId,
      sender_type: 'agent',
      sender_id: senderId ?? null,
      content_type: messageType as any,
      content_text: persistedText,
      media_url:
        messageType === 'template'
          ? templateHeaderMediaUrl(templateRow, templateMessageParams)
          : mediaUrl || null,
      template_name: templateName || null,
      message_id: twilioMessageSid,
      status: 'sent',
      reply_to_message_id: replyToMessageId || null,
    })
    .select()
    .single()

  if (msgError) {
    console.error('[send-twilio] error inserting sent message:', msgError)
    throw new TwilioSendError(
      'db_error',
      `Message sent to Twilio but failed to save to DB: ${msgError.message}`,
      500
    )
  }

  await applyPendingMessageStatuses(supabaseAdmin(), accountId, twilioMessageSid)

  const lastMessageText =
    persistedText || `[${messageType}]`

  await db
    .from('conversations')
    .update({
      last_message_text: lastMessageText,
      last_message_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', conversationId)
    .eq('account_id', accountId)

  // Pause any active Flow run for this contact — the agent stepping in
  // is the strongest "yield, human is here" signal. Best-effort.
  try {
    const { error: pauseErr } = await supabaseAdmin()
      .from('flow_runs')
      .update({
        status: 'paused_by_agent',
        ended_at: new Date().toISOString(),
        end_reason: 'agent_replied',
      })
      .eq('account_id', accountId)
      .eq('contact_id', contact.id)
      .eq('status', 'active')
    if (pauseErr) {
      console.error('[flows] pause-on-agent-send failed:', pauseErr.message)
    }
  } catch (err) {
    console.error(
      '[flows] pause-on-agent-send threw:',
      err instanceof Error ? err.message : err
    )
  }

  return { messageId: messageRecord.id, providerMessageId: twilioMessageSid }
}
