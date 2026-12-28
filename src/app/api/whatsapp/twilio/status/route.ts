/**
 * POST /api/whatsapp/twilio/status
 *
 * Twilio status callback for outbound WhatsApp messages. Twilio posts
 * form-encoded fields like:
 *
 *   MessageSid, MessageStatus (queued/sending/sent/delivered/read/failed/undelivered),
 *   ErrorCode, ErrorMessage, To, From
 *
 * Validates the X-Twilio-Signature against the matching Twilio config's
 * Auth Token, then updates the matching `messages` row's status using the
 * same monotonic transition rules as the Meta webhook. Idempotent — never
 * downgrades a message from a more advanced state.
 *
 * Returns TwiML empty response.
 */

import { NextResponse } from 'next/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { decrypt } from '@/lib/whatsapp/encryption'
import { canAdvanceMessageStatus } from '@/lib/whatsapp/message-status'
import type { MessageStatus } from '@/types'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _adminClient: any = null
function supabaseAdmin() {
  if (!_adminClient) {
    _adminClient = createAdminClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    )
  }
  return _adminClient
}

function twimlResponse(): NextResponse {
  return new NextResponse('<?xml version="1.0" encoding="UTF-8"?><Response></Response>', {
    status: 200,
    headers: { 'Content-Type': 'application/xml' },
  })
}

export const maxDuration = 60

function mapTwilioStatus(status: string): MessageStatus | null {
  switch (status) {
    case 'queued':
    case 'accepted':
    case 'scheduled':
    case 'sending':
      return 'sending'
    case 'sent':
      return 'sent'
    case 'delivered':
      return 'delivered'
    case 'read':
      return 'read'
    case 'failed':
    case 'undelivered':
      return 'failed'
    default:
      return null
  }
}

function canonicalUrl(request: Request): string {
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

async function computeTwilioSignature(
  authToken: string,
  url: string,
  params: Record<string, string>,
): Promise<string> {
  let data = url
  for (const key of Object.keys(params).sort()) {
    data += `${key}${params[key]}`
  }
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(authToken),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(data),
  )
  return btoa(String.fromCharCode(...new Uint8Array(signature)))
}

export async function POST(request: Request): Promise<NextResponse> {
  const form = await request.formData()
  const params: Record<string, string> = {}
  for (const [key, value] of form.entries()) {
    params[key] = typeof value === 'string' ? value : String(value)
  }

  const messageSid = params.MessageSid || ''
  const rawStatus = params.MessageStatus || ''
  const errorCode = params.ErrorCode || null
  const errorMessage = params.ErrorMessage || null

  if (!messageSid || !rawStatus) {
    return twimlResponse()
  }

  const signature = request.headers.get('x-twilio-signature')
  if (!signature) {
    return new NextResponse('Forbidden', { status: 403 })
  }

  // Load Twilio configs and verify the signature with the Auth Token of
  // the account whose sender matches the callback's From number.
  const { data: configs, error: configsError } = await supabaseAdmin()
    .from('whatsapp_config')
    .select('account_id, from_number, auth_token')
    .eq('provider', 'twilio')

  if (configsError || !configs || configs.length === 0) {
    console.warn('[twilio/status] no Twilio configs found', configsError?.message)
    return twimlResponse()
  }

  const fromDigits = (params.From || '').replace(/^whatsapp:/, '').replace(/\D/g, '')
  const url = canonicalUrl(request)

  let matchedAccountId: string | null = null
  for (const config of configs) {
    const configDigits = (config.from_number || '').replace(/\D/g, '')
    if (fromDigits && configDigits && configDigits !== fromDigits) continue
    if (!config.auth_token) continue
    let authToken: string
    try {
      authToken = decrypt(config.auth_token)
    } catch {
      continue
    }
    const expected = await computeTwilioSignature(authToken, url, params)
    if (expected === signature) {
      matchedAccountId = config.account_id
      break
    }
  }

  if (!matchedAccountId) {
    console.warn('[twilio/status] invalid signature')
    return new NextResponse('Forbidden', { status: 403 })
  }

  const mappedStatus = mapTwilioStatus(rawStatus)

  // Find the message by provider message_id (Twilio MessageSid), scoped
  // to the account that owns the signing Twilio config.
  const { data: message, error: msgError } = await supabaseAdmin()
    .from('messages')
    .select('id, status, conversations!inner(account_id)')
    .eq('message_id', messageSid)
    .eq('conversations.account_id', matchedAccountId)
    .maybeSingle()

  if (msgError || !message) {
    // Message not found — may belong to another provider or was
    // already deleted. Acknowledge to stop retries.
    return twimlResponse()
  }

  if (!mappedStatus || !canAdvanceMessageStatus(message.status, mappedStatus)) {
    return twimlResponse()
  }

  const update: Record<string, unknown> = {
    status: mappedStatus,
    updated_at: new Date().toISOString(),
  }

  // Preserve failure info on failed/undelivered.
  if (mappedStatus === 'failed') {
    if (errorCode) {
      const parsed = parseInt(errorCode, 10)
      update.error_code = Number.isFinite(parsed) ? parsed : null
    }
    if (errorMessage) {
      update.error_title = errorMessage
      update.error_details = errorMessage
    }
  }

  await supabaseAdmin()
    .from('messages')
    .update(update)
    .eq('id', message.id)

  return twimlResponse()
}
