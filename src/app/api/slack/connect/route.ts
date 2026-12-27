import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { createSlackOAuthState, buildSlackAuthorizeUrl, slackOAuthConfigured } from '@/lib/slack/oauth'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

export const dynamic = 'force-dynamic'

/**
 * POST /api/slack/connect
 *
 * Starts the Slack OAuth install flow: creates a single-use state row,
 * then redirects the browser to Slack's authorization page.
 *
 * Body: { account_id } (validated against the caller's account)
 */
export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin')

    const rateLimit = checkRateLimit(`slack-oauth:${userId}`, RATE_LIMITS.adminAction)
    if (!rateLimit.success) {
      return rateLimitResponse(rateLimit)
    }

    if (!slackOAuthConfigured()) {
      return NextResponse.json(
        { error: t('slack.oauthNotConfigured') },
        { status: 503 },
      )
    }

    let body: { account_id?: string }
    try {
      body = await request.json()
    } catch {
      body = {}
    }

    if (body.account_id && body.account_id !== accountId) {
      return NextResponse.json({ error: t('slack.accountMismatch') }, { status: 403 })
    }

    const state = await createSlackOAuthState(supabaseAdmin(), {
      accountId,
      userId,
    })

    const authorizeUrl = buildSlackAuthorizeUrl(state)

    return NextResponse.json({ authorizeUrl })
  } catch (err) {
    return toErrorResponse(err)
  }
}
