import { NextResponse } from 'next/server'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { publicSlackConnection, loadAccountSlackConnection } from '@/lib/slack/connections'
import { slackOAuthConfigured } from '@/lib/slack/oauth'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

export const dynamic = 'force-dynamic'

/**
 * GET /api/slack/connections?account_id=...
 *
 * Returns the caller's account Slack connection without the encrypted
 * bot token (safe for the client). Redirects/404 when not connected.
 */
export async function GET(request: Request) {
  try {
    const { accountId } = await getCurrentAccount()

    const { searchParams } = new URL(request.url)
    const requestedAccount = searchParams.get('account_id')
    if (requestedAccount && requestedAccount !== accountId) {
      return NextResponse.json({ error: t('slack.accountMismatch') }, { status: 403 })
    }

    const oauthConfigured = slackOAuthConfigured()
    const connection = await loadAccountSlackConnection(supabaseAdmin(), accountId)
    if (!connection) {
      return NextResponse.json({ connection: null, oauthConfigured })
    }

    return NextResponse.json({
      connection: publicSlackConnection(connection),
      oauthConfigured,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
