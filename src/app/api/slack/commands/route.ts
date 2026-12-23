import { NextResponse } from 'next/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { readCappedBody } from '@/lib/whatsapp/webhook-body'
import { verifySlackSignature } from '@/lib/slack/signature'
import { loadAccountSlackConnection } from '@/lib/slack/connections'
import { answerSlackQuestion } from '@/lib/slack/assistant'
import { suggestNextActions } from '@/lib/ai/suggestions'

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

function commandHelp() {
  return {
    response_type: 'ephemeral',
    text: '*Taisha Slack commands*\n' +
      '• `/taisha tasks` — list open tasks\n' +
      '• `/taisha recordings` — list recordings awaiting review\n' +
      '• `/taisha ask <question>` — ask the AI assistant about your workspace\n' +
      '• `/taisha suggest` — get AI-suggested next actions\n' +
      '• `/taisha help` — show this help',
  }
}

export const dynamic = 'force-dynamic'

/**
 * POST /api/slack/commands
 *
 * Slash command endpoint. Verifies the signature, then routes the
 * command. Responds with ephemeral messages visible only to the
 * requesting user.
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
    const teamId = String(form.team_id ?? '')
    const userId = String(form.user_id ?? '')
    const text = String(form.text ?? '').trim()

    const connection = await loadAccountSlackConnection(supabaseAdmin(), teamId)
    if (!connection) {
      return NextResponse.json({
        response_type: 'ephemeral',
        text: 'Taisha is not connected to this Slack workspace. Ask an admin to install it in Settings → Integrations → Slack.',
      })
    }

    const [cmd, ...rest] = text.split(/\s+/)
    const query = rest.join(' ')

    if (!cmd || cmd === 'help') {
      return NextResponse.json(commandHelp())
    }

    if (cmd === 'tasks') {
      return NextResponse.json({
        response_type: 'ephemeral',
        text: 'Open tasks are listed in the Taisha workspace. Use `/taisha ask` to ask about a specific task.',
      })
    }

    if (cmd === 'recordings') {
      return NextResponse.json({
        response_type: 'ephemeral',
        text: 'Recording versions awaiting review are listed in the Taisha workspace. Approve or request changes from the Recordings page or from Slack notification buttons.',
      })
    }

    if (cmd === 'suggest') {
      if (!connection.ai_assistant_enabled) {
        return NextResponse.json({
          response_type: 'ephemeral',
          text: 'The Taisha AI assistant is not enabled for this workspace. Ask an admin to enable it in Settings → Integrations → Slack.',
        })
      }

      const suggestion = await suggestNextActions(
        supabaseAdmin(),
        connection.account_id,
        userId,
        query || 'What should I work on next?',
      )
      return NextResponse.json({
        response_type: 'ephemeral',
        text: suggestion.ok ? `*Taisha suggestions:*\n${suggestion.text}` : `*Taisha suggestions:*\n${suggestion.text}`,
      })
    }

    if (cmd === 'ask') {
      if (!query) {
        return NextResponse.json({
          response_type: 'ephemeral',
          text: 'Please ask a question, e.g. `/taisha ask what tasks are due this week?`',
        })
      }
      if (!connection.ai_assistant_enabled) {
        return NextResponse.json({
          response_type: 'ephemeral',
          text: 'The Taisha AI assistant is not enabled for this workspace. Ask an admin to enable it in Settings → Integrations → Slack.',
        })
      }

      const reply = await answerSlackQuestion(
        supabaseAdmin(),
        connection,
        { slackUserId: userId, text: query },
      )
      return NextResponse.json({
        response_type: 'ephemeral',
        text: reply.ok ? `*Taisha assistant:*\n${reply.text}` : `*Taisha assistant:*\n${reply.text}`,
      })
    }

    return NextResponse.json({
      response_type: 'ephemeral',
      text: `Unknown command \`/${cmd}\`. Use \`/taisha help\`.`,
    })
  } catch (err) {
    console.error('[slack/commands] failed:', err)
    return NextResponse.json(
      { response_type: 'ephemeral', text: 'The Taisha Slack command failed. Please try again.' },
      { status: 500 },
    )
  }
}
