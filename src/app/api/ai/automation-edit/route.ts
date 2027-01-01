import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { loadAiConfig } from '@/lib/ai/config'
import { generateReply } from '@/lib/ai/generate'
import { AiError } from '@/lib/ai/types'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * POST /api/ai/automation-edit  (agent+)
 *
 * Body: { description: string, currentAutomation: { name, description, trigger_type, trigger_config, steps } }
 *
 * Uses the account's saved AI config to edit an existing automation based
 * on the user's instructions. Returns the updated automation payload.
 *
 * Read-only: it never saves anything — the user reviews and saves via the
 * normal automation save flow.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')

    const userLimit = checkRateLimit(`ai-automation-edit:${userId}`, RATE_LIMITS.aiDraft)
    if (!userLimit.success) return rateLimitResponse(userLimit)
    const accountLimit = checkRateLimit(
      `ai-automation-edit-acct:${accountId}`,
      RATE_LIMITS.aiDraftAccount,
    )
    if (!accountLimit.success) return rateLimitResponse(accountLimit)

    const body = await request.json().catch(() => null)
    const description =
      body && typeof body.description === 'string' ? body.description.trim() : ''
    if (!description) {
      return NextResponse.json(
        { error: t('ai.automationDescriptionRequired') },
        { status: 400 },
      )
    }
    if (description.length > 2000) {
      return NextResponse.json(
        { error: t('ai.automationDescriptionTooLong', { max: 2000 }) },
        { status: 400 },
      )
    }

    const currentAutomation = body?.currentAutomation ?? null

    // RLS scopes the SSR client to the caller's account.
    const config = await loadAiConfig(supabase, accountId).catch((err) => {
      console.error('[ai/automation-edit] loadAiConfig error:', err)
      throw new AiError(t('ai.storedKeyUndecryptable'), {
        code: 'key_decrypt_failed',
        status: 400,
      })
    })
    if (!config) {
      return NextResponse.json(
        { error: t('ai.notConfigured'), code: 'ai_not_configured' },
        { status: 400 },
      )
    }

    const systemPrompt = buildEditSystemPrompt(description, currentAutomation)

    const messages: { role: 'user'; content: string }[] = [
      { role: 'user', content: description },
    ]

    let result
    try {
      result = await generateReply({ config, systemPrompt, messages })
    } catch (err) {
      if (err instanceof AiError) throw err
      throw new AiError(
        `AI edit failed: ${err instanceof Error ? err.message : String(err)}`,
        { code: 'ai_edit_failed', status: 502 },
      )
    }

    const raw = result.text.trim()
    const cleaned = raw
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/, '')
      .trim()

    let parsed
    try {
      parsed = JSON.parse(cleaned)
    } catch {
      throw new AiError(
        'The AI returned a response that could not be parsed as automation JSON. Please try rephrasing your instructions.',
        { code: 'ai_invalid_json', status: 422 },
      )
    }

    return NextResponse.json({
      name: (parsed.name ?? currentAutomation?.name) || '',
      description: parsed.description ?? '',
      trigger_type: parsed.trigger_type ?? currentAutomation?.trigger_type,
      trigger_config: parsed.trigger_config ?? currentAutomation?.trigger_config ?? {},
      steps: Array.isArray(parsed.steps) ? parsed.steps : currentAutomation?.steps ?? [],
    })
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      )
    }
    return toErrorResponse(err)
  }
}

type AutomationEditInput = {
  name?: string
  description?: string
  trigger_type?: string
  trigger_config?: Record<string, unknown>
  steps?: Array<{
    step_type: string
    step_config: Record<string, unknown>
    branches?: any
  }>
} | null

function buildEditSystemPrompt(
  userDescription: string,
  currentAutomation: AutomationEditInput,
): string {
  const currentJson = currentAutomation
    ? JSON.stringify(currentAutomation, null, 2)
    : 'null'

  return `You are an automation architect for a WhatsApp CRM. The user wants to EDIT an existing automation. You receive the current automation as JSON and the user's instructions. Output a single JSON object — no markdown fences, no preamble — matching this schema:

{
  "name": "short human-readable automation name",
  "description": "one-sentence description of what it does",
  "trigger_type": "new_message_received | first_inbound_message | keyword_match | interactive_reply | new_contact_created | conversation_assigned | tag_added | time_based",
  "trigger_config": { /* trigger-specific config */ },
  "steps": [
    {
      "step_type": "send_message | send_buttons | send_list | send_template | add_tag | remove_tag | assign_conversation | update_contact_field | create_deal | wait | condition | send_webhook | close_conversation",
      "step_config": { /* step-specific config */ },
      "branches": { "yes": [...same step array...], "no": [...] }  // only for "condition" steps
    }
  ]
}

Current automation:
\`\`\`json
${currentJson}
\`\`\`

User's edit instructions:
${userDescription}

Rules:
- Output ONLY the JSON object. No code fences, no text before or after.
- Use valid JSON only — every string double-quoted, no trailing commas.
- Preserve the existing automation structure unless the user explicitly asks to change it.
- Apply the user's instructions to modify steps, trigger, name, or description as needed.
- For conditions, always include both "yes" and "no" branches.
- Use "new_message_received" as the default trigger if none exists.
- Keep step_config values realistic for WhatsApp automation.

If the user wants to add steps, append them to the steps array.
If the user wants to remove steps, filter them out.
If the user wants to modify a step, update its step_config in place.
-`
}
