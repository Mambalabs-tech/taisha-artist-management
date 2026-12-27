import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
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
    const { accountId, userId } = await requireRole('admin')

    const rateLimit = checkRateLimit(`slack-channels:${userId}`, RATE_LIMITS.adminAction)
    if (!rateLimit.success) {
      return rateLimitResponse(rateLimit)
    }

    const { id } = await params

    const { error } = await supabaseAdmin()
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
