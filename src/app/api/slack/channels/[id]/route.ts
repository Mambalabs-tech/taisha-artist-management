import { NextResponse } from 'next/server'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

/**
 * DELETE /api/slack/channels/[id]
 *
 * Deletes a channel mapping owned by the caller's account.
 */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase, accountId, userId } = await getCurrentAccount()

    const rateLimit = checkRateLimit(`slack-channels:${userId}`, RATE_LIMITS.adminAction)
    if (!rateLimit.success) {
      return rateLimitResponse(rateLimit)
    }

    const { id } = await params

    const { error } = await supabase
      .from('slack_channel_mappings')
      .delete()
      .eq('id', id)
      .eq('account_id', accountId)

    if (error) throw error

    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
