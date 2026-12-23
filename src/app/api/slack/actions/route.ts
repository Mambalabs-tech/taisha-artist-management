import { NextResponse } from 'next/server'
import { readCappedBody } from '@/lib/whatsapp/webhook-body'
import { verifySlackSignature } from '@/lib/slack/signature'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { resolveMappedSlackUser, resolveSlackUserWorkspaceRole } from '@/lib/slack/connections'
import {
  canManageArtistTasks,
  canReviewArtistRecordings,
} from '@/lib/artist-workspace/roles'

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

function requireSigningSecret() {
  const secret = process.env.SLACK_SIGNING_SECRET?.trim()
  if (!secret) throw new Error('SLACK_SIGNING_SECRET is not configured')
  return secret
}

function ephemeral(text: string) {
  return NextResponse.json({ response_type: 'ephemeral', text })
}

export const dynamic = 'force-dynamic'

interface SlackActionPayload {
  type: string
  callback_id?: string
  actions?: Array<{ action_id?: string; value?: string }>
  user?: { id?: string }
  team?: { id?: string }
  message?: { ts?: string; channel?: string }
  response_url?: string
}

/**
 * POST /api/slack/actions
 *
 * Slack interactive component endpoint (button clicks, menus). Verifies
 * the signature, maps the Slack user to a Taisha workspace member, and
 * performs the requested action. Responds with ephemeral messages.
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

    const form = Object.fromEntries(new URLSearchParams(rawBody).entries())
    const payloadRaw = form.payload
    if (!payloadRaw || typeof payloadRaw !== 'string') {
      return NextResponse.json({ error: 'missing payload' }, { status: 400 })
    }

    let payload: SlackActionPayload
    try {
      payload = JSON.parse(payloadRaw)
    } catch {
      return NextResponse.json({ error: 'invalid payload' }, { status: 400 })
    }

    const teamId = payload.team?.id
    const slackUserId = payload.user?.id
    const action = payload.actions?.[0]
    const actionId = action?.action_id ?? ''
    const value = action?.value ?? ''

    if (!teamId || !slackUserId) {
      return ephemeral('Could not identify your Slack workspace or user.')
    }

    const db = supabaseAdmin()
    const { data: connection } = await db
      .from('slack_connections')
      .select('account_id, team_id, ai_assistant_enabled')
      .eq('team_id', teamId)
      .eq('status', 'connected')
      .maybeSingle()

    if (!connection) {
      return ephemeral('Taisha is not connected to this Slack workspace.')
    }

    const userId = await resolveMappedSlackUser(db, connection.account_id, slackUserId)
    if (!userId) {
      return ephemeral('Link your Slack account to a Taisha workspace member in Settings → Integrations → Slack.')
    }

    const role = await resolveSlackUserWorkspaceRole(db, connection.account_id, userId)
    if (!role) {
      return ephemeral('Your Taisha membership is not active in this workspace.')
    }

    if (actionId === 'slack_task_complete') {
      if (!canManageArtistTasks(role)) {
        return ephemeral('Only managers and assistants can complete tasks.')
      }
      const { error } = await db
        .from('artist_tasks')
        .update({ status: 'completed', completed_at: new Date().toISOString() })
        .eq('id', value)
        .eq('account_id', connection.account_id)
      if (error) {
        console.error('[slack/actions] task complete failed:', error)
        return ephemeral("Couldn't complete the task. Please try again.")
      }
      return ephemeral('Task marked complete.')
    }

    if (actionId === 'slack_recording_approve' || actionId === 'slack_recording_changes') {
      if (!canReviewArtistRecordings(role)) {
        return ephemeral('You cannot review recording versions.')
      }
      const decision = actionId === 'slack_recording_approve' ? 'approve' : 'changes_requested'
      const { error } = await db
        .rpc('review_artist_recording_version', {
          p_version_id: value,
          p_action: decision,
          p_notes: `Reviewed via Slack by ${slackUserId}`,
          p_acting_user_id: userId,
        })
      if (error) {
        console.error('[slack/actions] recording review failed:', error)
        return ephemeral("Couldn't record the review decision. Please try again in Taisha.")
      }
      return ephemeral(
        decision === 'approve' ? 'Recording version approved.' : 'Changes requested for the recording version.',
      )
    }

    return ephemeral('Unknown action.')
  } catch (err) {
    console.error('[slack/actions] failed:', err)
    return NextResponse.json(
      { response_type: 'ephemeral', text: 'The Taisha Slack action failed. Please try again.' },
      { status: 500 },
    )
  }
}
