import { NextResponse } from 'next/server'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

export const dynamic = 'force-dynamic'

/**
 * GET /api/slack/deliveries?account_id=&limit=...
 *
 * Lists recent Slack notification deliveries for the caller's account.
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await getCurrentAccount()

    const { searchParams } = new URL(request.url)
    const requestedAccount = searchParams.get('account_id')
    if (requestedAccount && requestedAccount !== accountId) {
      return NextResponse.json({ error: t('slack.accountMismatch') }, { status: 403 })
    }

    const limit = Math.min(
      Math.max(Number(searchParams.get('limit') ?? '25'), 1),
      100,
    )

    const { data, error } = await supabase
      .from('slack_event_deliveries')
      .select(
        'id, event_key, event_type, channel_id, status, attempts, last_error, slack_ts, sent_at, created_at',
      )
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .limit(limit)

    if (error) throw error

    return NextResponse.json({ deliveries: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}
