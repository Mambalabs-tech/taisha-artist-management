import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { loadAiConfig } from '@/lib/ai/config'
import { generateAutomationFromDescription } from '@/lib/ai/automation-generate'
import { AiError } from '@/lib/ai/types'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * POST /api/ai/automation-generate  (agent+)
 *
 * Body: { description: string }
 *
 * Uses the account's saved AI config (Settings → AI Assistant) to turn a
 * plain-language description into a structured automation: name, trigger,
 * and step tree. Returns a BuilderInitial-compatible payload the client
 * can apply directly to the automation canvas.
 *
 * Read-only: it never saves anything — the user reviews and saves via the
 * normal automation save flow.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')

    const userLimit = checkRateLimit(`ai-automation-gen:${userId}`, RATE_LIMITS.aiDraft)
    if (!userLimit.success) return rateLimitResponse(userLimit)
    const accountLimit = checkRateLimit(
      `ai-automation-gen-acct:${accountId}`,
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

    // RLS scopes the SSR client to the caller's account.
    const config = await loadAiConfig(supabase, accountId).catch((err) => {
      console.error('[ai/automation-generate] loadAiConfig error:', err)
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

    const generated = await generateAutomationFromDescription({
      config,
      description,
    })

    return NextResponse.json({
      name: generated.name,
      description: generated.description,
      trigger_type: generated.trigger_type,
      trigger_config: generated.trigger_config,
      steps: generated.steps,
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
