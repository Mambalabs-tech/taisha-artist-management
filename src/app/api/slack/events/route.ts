import { NextResponse } from 'next/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { readCappedBody } from '@/lib/whatsapp/webhook-body'
import { verifySlackSignature } from '@/lib/slack/signature'
import { upsertSlackInboundEvent } from '@/lib/slack/inbound'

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

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function requireSigningSecret() {
  const secret = process.env.SLACK_SIGNING_SECRET?.trim()
  if (!secret) throw new Error('SLACK_SIGNING_SECRET is not configured')
  return secret
}

/**
 * POST /api/slack/events
 *
 * Slack Event Subscriptions endpoint. Verifies the request signature,
 * responds to the URL verification challenge, deduplicates inbound
 * event_ids, and stores the event for downstream handling.
 *
 * The raw body is used for signature verification — it must not be
 * parsed as JSON before the signature check.
 */
export async function POST(request: Request) {
  try {
    const signingSecret = requireSigningSecret()

    const rawBody = await readCappedBody(request)
    if (rawBody === null) {
      return NextResponse.json({ error: 'request body too large' }, { status: 413 })
    }

    const signature = request.headers.get('x-slack-signature')
    const timestamp = request.headers.get('x-slack-request-timestamp')

    if (!verifySlackSignature({ rawBody, signature, timestamp, signingSecret })) {
      return NextResponse.json({ error: 'invalid Slack signature' }, { status: 401 })
    }

    let payload: Record<string, unknown>
    try {
      payload = JSON.parse(rawBody)
    } catch {
      return NextResponse.json({ error: 'invalid JSON body' }, { status: 400 })
    }

    // URL verification challenge — Slack sends this when configuring
    // Event Subscriptions to confirm the endpoint is owned by us.
    if (payload.type === 'url_verification') {
      return NextResponse.json({ challenge: payload.challenge })
    }

    const event = payload.event
    const eventId = payload.event_id
    const teamId = payload.team_id

    if (!eventId || !teamId) {
      return NextResponse.json({ error: 'missing event_id or team_id' }, { status: 400 })
    }

    // Idempotency: ignore duplicate inbound events.
    const already = await upsertSlackInboundEvent(
      supabaseAdmin(),
      String(teamId),
      String(eventId),
      String((event as Record<string, unknown>)?.type ?? ''),
      payload,
    )
    if (!already) {
      return NextResponse.json({ ok: true })
    }

    // Acknowledge quickly; downstream handling is best-effort and must
    // never block Slack's delivery retry window.
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[slack/events] failed:', err)
    return NextResponse.json({ error: 'Slack integration is not configured' }, { status: 500 })
  }
}
