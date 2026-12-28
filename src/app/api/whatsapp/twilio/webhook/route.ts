/**
 * POST /api/whatsapp/twilio/webhook
 *
 * Inbound webhook for Twilio WhatsApp messages. Twilio posts
 * `application/x-www-form-urlencoded` with fields like:
 *
 *   MessageSid, From (whatsapp:+...), To (whatsapp:+...),
 *   Body, NumMedia, MediaUrl0, MediaContentType0, MessageStatus
 *
 * Validates the X-Twilio-Signature header, resolves the account by
 * matching the `To` field to a configured Twilio from_number, finds or
 * creates the contact and conversation, stores the inbound message,
 * bumps unread_count, and dispatches flows/automations/AI — mirroring
 * the Meta webhook's behaviour so both providers feed the same CRM
 * inbox.
 *
 * Returns TwiML (empty <Response/>) so Twilio knows we received it.
 */

import { NextResponse } from 'next/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { normalizePhone } from '@/lib/whatsapp/phone-utils'
import { findExistingContact } from '@/lib/contacts/dedupe'
import { reopenClosedConversation } from '@/lib/conversations/reopen'
import { claimFirstInboundMessage } from '@/lib/conversations/first-inbound'
import { dispatchInboundToFlows } from '@/lib/flows/engine'
import { resumeAwaitingReply } from '@/lib/automations/engine'
import { runAutomationsForTrigger } from '@/lib/automations/engine'
import { dispatchInboundToAiReply } from '@/lib/ai/auto-reply'
import { dispatchWebhookEvent } from '@/lib/webhooks/deliver'
import { flagBroadcastReply } from '@/lib/whatsapp/broadcast-recipient-webhook'

let _adminClient: any = null
function supabaseAdmin() {
  if (!_adminClient) {
    _adminClient = createAdminClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    )
  }
  return _adminClient
}

/** TwiML empty response — tells Twilio we got the webhook. */
function twimlResponse(): NextResponse {
  return new NextResponse('<?xml version="1.0" encoding="UTF-8"?><Response></Response>', {
    status: 200,
    headers: { 'Content-Type': 'application/xml' },
  })
}

export const maxDuration = 60

export async function POST(request: Request): Promise<NextResponse> {
  const rawBody = await request.text()
  const signature = request.headers.get('x-twilio-signature')

  if (!signature) {
    console.warn('[twilio/webhook] missing X-Twilio-Signature header')
    return twimlResponse()
  }

  // Parse form fields from the raw body already read for signature
  // verification. A Request body can only be consumed once, so calling
  // request.formData() here would throw.
  const params: Record<string, string> = {}
  for (const [key, value] of new URLSearchParams(rawBody).entries()) {
    params[key] = value
  }

  const messageSid = params.MessageSid || ''
  const fromRaw = params.From || ''
  const toRaw = params.To || ''
  const body = params.Body || null
  const numMedia = parseInt(params.NumMedia || '0', 10)
  const messageStatus = params.MessageStatus || ''

  // Ignore status-only callbacks (no inbound message body).
  if (messageStatus && !body && !params.MediaUrl0) {
    return twimlResponse()
  }

  if (!messageSid) {
    console.warn('[twilio/webhook] no MessageSid, ignoring')
    return twimlResponse()
  }

  // Normalize sender: strip whatsapp: prefix, keep E.164 digits.
  const fromDigits = fromRaw.replace(/^whatsapp:/, '').replace(/\D/g, '')
  const toDigits = toRaw.replace(/^whatsapp:/, '').replace(/\D/g, '')

  // Resolve the account by matching the `To` field (our Twilio number)
  // to a configured Twilio from_number.
  const { data: configs, error: configError } = await supabaseAdmin()
    .from('whatsapp_config')
    .select('id, account_id, user_id, from_number, auth_token')
    .eq('provider', 'twilio')

  if (configError || !configs || configs.length === 0) {
    console.warn('[twilio/webhook] no Twilio configs found')
    return twimlResponse()
  }

  // Find the config whose from_number matches the `To` field.
  let matchedConfig: typeof configs[number] | null = null
  for (const config of configs) {
    const configDigits = (config.from_number || '').replace(/\D/g, '')
    if (configDigits && configDigits === toDigits) {
      matchedConfig = config
      break
    }
  }

  if (!matchedConfig) {
    console.warn(
      `[twilio/webhook] no Twilio config for to_number ${toDigits}`,
    )
    return twimlResponse()
  }

  const accountId = matchedConfig.account_id
  const configOwnerUserId = matchedConfig.user_id

  // Validate signature against the matched config's auth token.
  if (!matchedConfig.auth_token) {
    console.error('[twilio/webhook] matched config has no auth token')
    return twimlResponse()
  }
  let authToken: string
  try {
    const { decrypt } = await import('@/lib/whatsapp/encryption')
    authToken = decrypt(matchedConfig.auth_token)
  } catch {
    console.error('[twilio/webhook] failed to decrypt auth token')
    return twimlResponse()
  }

  const isValid = await validateTwilioSignature(
    params,
    signature,
    canonicalRequestUrl(request),
    authToken
  )

  if (!isValid) {
    console.warn('[twilio/webhook] invalid signature')
    return twimlResponse()
  }

  // Normalize sender identity.
  const senderE164 = fromDigits ? `+${fromDigits}` : ''
  const hasPhone = !!senderE164 && /^\+[1-9]\d{7,14}$/.test(senderE164)

  // Find or create contact by phone.
  let contactRecord: any = null
  let contactWasCreated = false

  if (hasPhone && senderE164) {
    contactRecord = await findExistingContact(supabaseAdmin(), accountId, senderE164)
  }

  if (!contactRecord) {
    const { data: newContact, error: createError } = await supabaseAdmin()
      .from('contacts')
      .insert({
        account_id: accountId,
        user_id: configOwnerUserId,
        phone: senderE164 || '',
        name: '',
        wa_user_id: null,
        wa_parent_user_id: null,
        wa_username: null,
      })
      .select()
      .single()

    if (createError || !newContact) {
      console.error('[twilio/webhook] failed to create contact:', createError)
      return twimlResponse()
    }
    contactRecord = newContact
    contactWasCreated = true
  }

  // Find or create conversation.
  const { data: existingConv, error: convError } = await supabaseAdmin()
    .from('conversations')
    .select('id, status')
    .eq('account_id', accountId)
    .eq('contact_id', contactRecord.id)
    .maybeSingle()

  if (convError) {
    console.error('[twilio/webhook] conversation lookup failed:', convError)
    return twimlResponse()
  }

  let conversation: any = existingConv
  let created = false

  if (!existingConv) {
    const { data: newConv, error: createConvError } = await supabaseAdmin()
      .from('conversations')
      .insert({
        account_id: accountId,
        user_id: configOwnerUserId,
        contact_id: contactRecord.id,
        status: 'open',
      })
      .select()
      .single()

    if (createConvError || !newConv) {
      console.error('[twilio/webhook] failed to create conversation:', createConvError)
      return twimlResponse()
    }
    conversation = newConv
    created = true

    // Emit conversation.created event.
    await dispatchWebhookEvent(supabaseAdmin(), accountId, 'conversation.created', {
      conversation_id: conversation.id,
      contact_id: contactRecord.id,
    })
  }

  // Parse media if present.
  let mediaUrl: string | null = null
  let mediaType: string | null = null
  let contentText = body ?? null

  if (numMedia > 0) {
    const mediaUrl0 = params.MediaUrl0 || null
    const mediaContentType0 = params.MediaContentType0 || null
    if (mediaUrl0) {
      mediaUrl = mediaUrl0
      mediaType = mediaContentType0 || null
      if (!body) contentText = null
    }
  }

  // Determine content type.
  const contentType: InboundContentType = mediaUrl
    ? (mediaType?.startsWith('image') ? 'image'
      : mediaType?.startsWith('audio') ? 'audio'
      : mediaType?.startsWith('video') ? 'video'
      : 'document')
    : 'text'

  const receivedAt = new Date().toISOString()

  // Idempotent insert: unique index on (conversation_id, message_id)
  // where message_id is the Twilio MessageSid.
  const { data: insertedRows, error: msgError } = await supabaseAdmin()
    .from('messages')
    .upsert(
      {
        conversation_id: conversation.id,
        sender_type: 'customer',
        content_type: contentType,
        content_text: contentText,
        media_url: mediaUrl,
        media_type: mediaType,
        message_id: messageSid,
        status: 'delivered',
        created_at: receivedAt,
      },
      { onConflict: 'conversation_id,message_id', ignoreDuplicates: true }
    )
    .select('id')

  if (msgError) {
    console.error('[twilio/webhook] error inserting message:', msgError)
    return twimlResponse()
  }

  // Duplicate delivery — no-op.
  if (!insertedRows || insertedRows.length === 0) {
    return twimlResponse()
  }

  const isFirstInbound = await claimFirstInboundMessage(
    supabaseAdmin(),
    conversation,
    receivedAt
  )

  // Bump unread count + refresh last message summary.
  const { error: convUpdateError } = await supabaseAdmin().rpc(
    'bump_conversation_on_inbound',
    {
      p_conversation_id: conversation.id,
      p_last_message_text: contentText || `[${contentType}]`,
    }
  )
  if (convUpdateError) {
    console.error('[twilio/webhook] error updating conversation:', convUpdateError)
  }

  // Reopen closed conversation.
  await reopenClosedConversation(supabaseAdmin(), conversation)

  // Flag broadcast reply if applicable.
  try {
    await flagBroadcastReply(supabaseAdmin(), accountId, contactRecord.id)
  } catch {
    // best-effort
  }

  // Dispatch to Flows engine.
  const flowResult = await dispatchInboundToFlows({
    accountId,
    userId: configOwnerUserId,
    contactId: contactRecord.id,
    conversationId: conversation.id,
    message: {
      kind: 'text',
      text: contentText ?? '',
      meta_message_id: messageSid,
    },
    isFirstInboundMessage: isFirstInbound,
  })
  const flowConsumed = flowResult.consumed

  // Automation: resume awaiting reply.
  const automationConsumed = flowConsumed
    ? false
    : await resumeAwaitingReply({
        accountId,
        contactId: contactRecord.id,
        context: {
          message_text: contentText ?? '',
          conversation_id: conversation.id,
          interactive_reply_id: undefined,
        },
      })
  const contentConsumed = flowConsumed || automationConsumed

  // Automation triggers.
  const automationTriggers: Array<
    | 'new_contact_created'
    | 'first_inbound_message'
    | 'new_message_received'
    | 'keyword_match'
    | 'interactive_reply'
  > = []

  if (!contentConsumed) {
    automationTriggers.push('new_message_received', 'keyword_match')
  }

  if (contactWasCreated) automationTriggers.unshift('new_contact_created')
  if (isFirstInbound) automationTriggers.unshift('first_inbound_message')

  for (const triggerType of automationTriggers) {
    await runAutomationsForTrigger({
      accountId,
      triggerType,
      contactId: contactRecord.id,
      context: {
        message_text: contentText ?? '',
        conversation_id: conversation.id,
      },
    }).catch((err) => console.error('[twilio/webhook] automation dispatch failed:', err))
  }

  // AI auto-reply (only for plain text, not consumed by flow).
  if (!contentConsumed && contentText?.trim()) {
    await dispatchInboundToAiReply({
      accountId,
      conversationId: conversation.id,
      contactId: contactRecord.id,
      configOwnerUserId,
      inboundMessageId: messageSid,
    })
  }

  // message.received webhook event.
  await dispatchWebhookEvent(supabaseAdmin(), accountId, 'message.received', {
    conversation_id: conversation.id,
    contact_id: contactRecord.id,
    whatsapp_message_id: messageSid,
    content_type: contentType,
    text: contentText,
  })

  return twimlResponse()
}

/**
 * Build the externally visible URL Twilio signed. Cloudflare forwards
 * the original scheme/host via x-forwarded-* headers.
 */
function canonicalRequestUrl(request: Request): string {
  const url = new URL(request.url)
  const proto =
    request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ||
    url.protocol.replace(':', '')
  const host =
    request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
    request.headers.get('host') ||
    url.host
  return `${proto}://${host}${url.pathname}${url.search}`
}

/**
 * Validate a Twilio webhook signature (HMAC-SHA1 over the full URL +
 * sorted POST parameters, keyed by the Auth Token).
 */
async function validateTwilioSignature(
  params: Record<string, string>,
  signature: string,
  requestUrl: string,
  authToken: string
): Promise<boolean> {
  try {
    const sortedKeys = Object.keys(params).sort()
    let data = requestUrl
    for (const key of sortedKeys) {
      data += `${key}${params[key]}`
    }

    const keyData = new TextEncoder().encode(authToken)
    const dataData = new TextEncoder().encode(data)

    const key = await crypto.subtle.importKey(
      'raw',
      keyData,
      { name: 'HMAC', hash: 'SHA-1' },
      false,
      ['sign'],
    )
    const signatureBytes = await crypto.subtle.sign('HMAC', key, dataData)
    const expected = btoa(String.fromCharCode(...new Uint8Array(signatureBytes)))

    return signature === expected
  } catch {
    return false
  }
}

type InboundContentType =
  | 'text'
  | 'image'
  | 'document'
  | 'audio'
  | 'video'
  | 'location'
  | 'template'
  | 'interactive'
