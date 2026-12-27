import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

export const dynamic = 'force-dynamic'

/**
 * POST /api/slack/settings
 *
 * Toggles notifications_enabled or ai_assistant_enabled on the caller's
 * Slack connection.
 *
 * Body: { connection_id, notifications_enabled?, ai_assistant_enabled? }
 */
export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin')

    const rateLimit = checkRateLimit(`slack-settings:${userId}`, RATE_LIMITS.adminAction)
    if (!rateLimit.success) {
      return rateLimitResponse(rateLimit)
    }

    let body: {
      connection_id?: string
      notifications_enabled?: boolean
      ai_assistant_enabled?: boolean
    }
    try {
      body = await request.json()
    } catch {
      body = {}
    }

    if (!body.connection_id) {
      return NextResponse.json({ error: t('slack.connectionRequired') }, { status: 400 })
    }

    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (typeof body.notifications_enabled === 'boolean') {
      updates.notifications_enabled = body.notifications_enabled
    }
    if (typeof body.ai_assistant_enabled === 'boolean') {
      updates.ai_assistant_enabled = body.ai_assistant_enabled
    }
    if (Object.keys(updates).length <= 1) {
      return NextResponse.json({ error: t('slack.nothingToUpdate') }, { status: 400 })
    }

    const { data, error } = await supabaseAdmin()
      .from('slack_connections')
      .update(updates)
      .eq('id', body.connection_id)
      .eq('account_id', accountId)
      .select('id, notifications_enabled, ai_assistant_enabled')
      .maybeSingle()

    if (error) throw error
    if (!data) {
      return NextResponse.json({ error: t('slack.notFound') }, { status: 404 })
    }

    return NextResponse.json({ ok: true, connection: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}
