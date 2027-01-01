/**
 * AI-assisted automation/workflow generation.
 *
 * Uses the account's saved AI config (from Settings → AI Assistant, stored
 * in `ai_configs`) to turn a plain-language description into a structured
 * automation: trigger type + config, name, description, and step tree.
 *
 * The result is returned to the builder as a `BuilderInitial`-compatible
 * payload that can be applied directly to the canvas.
 */

import type { BuilderInitial, BuilderStep } from '@/components/automations/automation-builder'
import type { AutomationStepType, AutomationTriggerType } from '@/types'
import {
  AiError,
  type AiConfig,
  type ChatMessage,
  type GenerateResult,
} from './types'
import { generateReply } from './generate'

/** What the model is asked to emit — a single JSON object. */
export interface GeneratedAutomation {
  name: string
  description: string
  trigger_type: AutomationTriggerType
  trigger_config: Record<string, unknown>
  steps: Array<{
    step_type: AutomationStepType
    step_config: Record<string, unknown>
    branches?: { yes: GeneratedAutomation['steps']; no: GeneratedAutomation['steps'] }
  }>
}

/** System prompt that teaches the model the automation schema. */
function buildAutomationSystemPrompt(description: string): string {
  return `You are an automation architect for a WhatsApp CRM. The user describes an automation they want, and you output a single JSON object — no markdown fences, no preamble, no explanation — matching this schema exactly:

{
  "name": "short human-readable automation name",
  "description": "one-sentence description of what it does",
  "trigger_type": "new_message_received | first_inbound_message | keyword_match | interactive_reply | new_contact_created | conversation_assigned | tag_added | time_based",
  "trigger_config": { /* trigger-specific config, empty object {} if not applicable */ },
  "steps": [
    {
      "step_type": "send_message | send_buttons | send_list | send_template | add_tag | remove_tag | assign_conversation | update_contact_field | create_deal | wait | condition | send_webhook | close_conversation",
      "step_config": { /* step-specific config */ },
      "branches": { "yes": [...same step array...], "no": [...] }  // only for "condition" steps
    }
  ]
}

Step config shapes:
- send_message: { "text": "message body" }
- send_buttons / send_list: { kind: "buttons"|"list", header?: "text", body: "text", footer?: "text", buttons?: [{id, title}], rows?: [{id, title}], wait_for_reply?: boolean }
- send_template: { "template_name": "name", "language": "en_US" }
- add_tag / remove_tag: { "tag_id": "tag_uuid_or_name" }
- assign_conversation: { "mode": "round_robin" | "specific", "agent_id?: "agent_uuid_or_name" }
- update_contact_field: { "field": "name|email|company|custom:<id>", "value": "text" }
- create_deal: { "pipeline_id": "uuid", "stage_id": "uuid", "title": "deal title", "value": 0 }
- wait: { "amount": 1, "unit": "minutes|hours|days" }
- condition: { "subject": "contact_field|tag_presence|message_content|time_of_day", "operand?": "...", "value?": "..." } + branches
- send_webhook: { "url": "https://...", "headers?": {}, "body_template?": "..." }
- close_conversation: {}

Rules:
- Output ONLY the JSON object. No code fences, no text before or after.
- Use valid JSON only — every string double-quoted, no trailing commas.
- For conditions, always include both "yes" and "no" branches (can be empty arrays).
- Use "new_message_received" as the default trigger when the description doesn't specify one.
- Keep step_config values realistic for WhatsApp (phone numbers not needed — the system addresses the contact automatically).
- If the user mentions keywords, use trigger_type "keyword_match" with { "keywords": [...], "match_type": "contains" }.
- If the user mentions a schedule/time, use trigger_type "time_based" with { "schedule": "cron or HH:mm" }.

User description: ${description}`
}

export interface GenerateAutomationArgs {
  config: AiConfig
  description: string
}

/**
 * Ask the account's configured AI provider to turn a plain-language
 * description into a structured automation payload. Throws AiError on
 * provider/network failure or if the model returns unparseable JSON.
 */
export async function generateAutomationFromDescription(
  args: GenerateAutomationArgs,
): Promise<GeneratedAutomation> {
  const { config, description } = args
  const systemPrompt = buildAutomationSystemPrompt(description)

  const messages: ChatMessage[] = [
    { role: 'user', content: description },
  ]

  let result: GenerateResult
  try {
    result = await generateReply({ config, systemPrompt, messages })
  } catch (err) {
    if (err instanceof AiError) throw err
    throw new AiError(
      `AI generation failed: ${err instanceof Error ? err.message : String(err)}`,
      { code: 'ai_generation_failed', status: 502 },
    )
  }

  const raw = result.text.trim()
  // Strip any accidental code fences the model might include despite instructions.
  const cleaned = raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()

  let parsed: GeneratedAutomation
  try {
    parsed = JSON.parse(cleaned) as GeneratedAutomation
  } catch {
    throw new AiError(
      'The AI returned a response that could not be parsed as automation JSON. Please try rephrasing your description.',
      { code: 'ai_invalid_json', status: 422 },
    )
  }

  // Minimal validation — ensure required fields exist and are the right type.
  if (!parsed.name || typeof parsed.name !== 'string') {
    throw new AiError('AI response missing a valid "name".', {
      code: 'ai_invalid_json',
      status: 422,
    })
  }
  if (!parsed.trigger_type) {
    throw new AiError('AI response missing a valid "trigger_type".', {
      code: 'ai_invalid_json',
      status: 422,
    })
  }
  if (!Array.isArray(parsed.steps)) {
    parsed.steps = []
  }

  return parsed
}

/**
 * Convert a GeneratedAutomation into a BuilderInitial that the Automation
 * Builder can render directly. Client IDs are generated for new steps.
 */
export function toBuilderInitial(
  generated: GeneratedAutomation,
  isActive = false,
): BuilderInitial {
  return {
    name: generated.name,
    description: generated.description ?? '',
    trigger_type: generated.trigger_type,
    trigger_config: generated.trigger_config ?? {},
    is_active: isActive,
    steps: generated.steps.map((s, idx) => toBuilderStep(s, idx)),
  }
}

function toBuilderStep(
  step: GeneratedAutomation['steps'][number],
  index: number,
): BuilderStep {
  const branches = step.branches
    ? {
        yes: step.branches.yes.map((s, i) => toBuilderStep(s, index * 100 + i)),
        no: step.branches.no.map((s, i) => toBuilderStep(s, index * 100 + i + 1000)),
      }
    : undefined

  return {
    cid: `c_ai_${index}_${Date.now()}_${Math.random().toString(36).slice(2)}`,
    id: undefined,
    step_type: step.step_type,
    step_config: step.step_config ?? {},
    ...(branches ? { branches } : {}),
  }
}
