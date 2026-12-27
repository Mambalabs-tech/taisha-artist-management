import { NextResponse } from 'next/server'
import { encrypt } from '@/lib/whatsapp/encryption'
import { requireRole } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { consumeSlackOAuthState, exchangeSlackCode, verifySlackBotToken, slackRedirectUri } from '@/lib/slack/oauth'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

export const dynamic = 'force-dynamic'

/**
 * GET /api/slack/oauth/callback
 *
 * Slack redirects here after the user authorizes the app. Exchanges the
 * one-time code for a bot token, verifies it with auth.test, encrypts
 * and stores the connection, then redirects back to the settings page.
 *
 * Query: ?code=...&state=...&error=... (Slack error param)
 */
export async function GET(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin')
    const db = supabaseAdmin()

    const { searchParams } = new URL(request.url)
    const error = searchParams.get('error')
    if (error) {
      const reason = searchParams.get('error_description') || error
      return NextResponse.redirect(
        `${slackRedirectUri().replace(/\/api\/slack\/oauth\/callback$/, '')}/settings?tab=slack&slack_error=${encodeURIComponent(reason)}`,
      )
    }

    const code = searchParams.get('code')
    const state = searchParams.get('state')
    if (!code || !state) {
      return NextResponse.redirect(
        `${slackRedirectUri().replace(/\/api\/slack\/oauth\/callback$/, '')}/settings?tab=slack&slack_error=${encodeURIComponent(t('slack.missingCode'))}`,
      )
    }

    const bound = await consumeSlackOAuthState(db, state)
    if (!bound || bound.account_id !== accountId || bound.user_id !== userId) {
      return NextResponse.redirect(
        `${slackRedirectUri().replace(/\/api\/slack\/oauth\/callback$/, '')}/settings?tab=slack&slack_error=${encodeURIComponent(t('slack.invalidState'))}`,
      )
    }

    const token = await exchangeSlackCode(code)
    const verified = await verifySlackBotToken(token.accessToken)

    const { error: upsertError } = await db
      .from('slack_connections')
      .upsert(
        {
          account_id: accountId,
          team_id: verified.teamId,
          team_name: verified.teamName,
          app_id: token.appId,
          bot_user_id: verified.botUserId,
          bot_token: encrypt(token.accessToken),
          scopes: token.scopes,
          status: 'connected',
          installed_by_user_id: bound.user_id ?? null,
          connected_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'account_id' },
      )

    if (upsertError) {
      console.error('[slack/oauth/callback] store connection failed:', upsertError)
      return NextResponse.redirect(
        `${slackRedirectUri().replace(/\/api\/slack\/oauth\/callback$/, '')}/settings?tab=slack&slack_error=${encodeURIComponent(t('slack.storeFailed'))}`,
      )
    }

    return NextResponse.redirect(
      `${slackRedirectUri().replace(/\/api\/slack\/oauth\/callback$/, '')}/settings?tab=slack&slack_connected=1`,
    )
  } catch (err) {
    console.error('[slack/oauth/callback] failed:', err)
    return NextResponse.redirect(
      `${slackRedirectUri().replace(/\/api\/slack\/oauth\/callback$/, '')}/settings?tab=slack&slack_error=${encodeURIComponent(t('slack.exchangeFailed'))}`,
    )
  }
}
