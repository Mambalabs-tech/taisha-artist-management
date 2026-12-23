import { NextResponse } from 'next/server'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { loadAccountSlackConnection } from '@/lib/slack/connections'
import { revokeSlackBotToken } from '@/lib/slack/oauth'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

export const dynamic = 'force-dynamic'

/**
 * POST /api/slack/disconnect
 *
 * Revokes the bot token on Slack (best-effort) and deletes the local
 * connection row for the caller's account.
 *
 * Body: { account_id } (validated against the caller's account)
 */
export async function POST(_request: Request) {
  try {
    const { supabase, accountId } = await getCurrentAccount()

    const connection = await loadAccountSlackConnection(supabase, accountId)
    if (!connection) {
      return NextResponse.json({ error: t('slack.notConnected') }, { status: 404 })
    }

    // Best-effort revoke on Slack's side; local row is removed regardless.
    try {
      await revokeSlackBotToken(connection.bot_token)
    } catch {
      // Ignore — the local disconnect proceeds either way.
    }

    const { error } = await supabase
      .from('slack_connections')
      .delete()
      .eq('account_id', accountId)

    if (error) throw error

    return NextResponse.json({ disconnected: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
