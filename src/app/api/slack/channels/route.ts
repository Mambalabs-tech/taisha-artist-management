import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import {
  loadSlackChannelMappings,
  loadAccountSlackConnection,
} from '@/lib/slack/connections'
import { isSlackEventType } from '@/lib/slack/types'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

export const dynamic = 'force-dynamic'

/**
 * GET /api/slack/channels?account_id=...
 *
 * Lists the active channel mappings for the caller's account.
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await getCurrentAccount()

    const { searchParams } = new URL(request.url)
    const requestedAccount = searchParams.get('account_id')
    if (requestedAccount && requestedAccount !== accountId) {
      return NextResponse.json({ error: t('slack.accountMismatch') }, { status: 403 })
    }

    const mappings = await loadSlackChannelMappings(supabase, accountId)
    return NextResponse.json({ mappings })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/**
 * POST /api/slack/channels
 *
 * Creates or updates a channel mapping. Upserts on (account_id, channel_id).
 *
 * Body: { account_id, channel_id, channel_name?, event_types[] }
 */
export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin')
    const db = supabaseAdmin()

    const rateLimit = checkRateLimit(`slack-channels:${userId}`, RATE_LIMITS.adminAction)
    if (!rateLimit.success) {
      return rateLimitResponse(rateLimit)
    }

    const connection = await loadAccountSlackConnection(db, accountId)
    if (!connection) {
      return NextResponse.json({ error: t('slack.notConnected') }, { status: 400 })
    }

    let body: {
      account_id?: string
      channel_id?: string
      channel_name?: string | null
      event_types?: unknown
    }
    try {
      body = await request.json()
    } catch {
      body = {}
    }

    if (body.account_id && body.account_id !== accountId) {
      return NextResponse.json({ error: t('slack.accountMismatch') }, { status: 403 })
    }
    if (!body.channel_id || typeof body.channel_id !== 'string') {
      return NextResponse.json({ error: t('slack.channelIdRequired') }, { status: 400 })
    }

    const eventTypes = Array.isArray(body.event_types)
      ? body.event_types.filter(isSlackEventType)
      : ['task_created', 'recording_submitted', 'calendar_reminder']

    const { error } = await db
      .from('slack_channel_mappings')
      .upsert(
        {
          account_id: accountId,
          channel_id: body.channel_id,
          channel_name: body.channel_name ?? null,
          event_types: eventTypes,
          is_active: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'account_id,channel_id' },
      )

    if (error) throw error

    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
