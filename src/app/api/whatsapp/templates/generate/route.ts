import { NextResponse } from 'next/server'
import { loadAiConfig } from '@/lib/ai/config'
import { AiError } from '@/lib/ai/types'
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit'
import {
  generateTemplateDraft,
  TemplateDraftError,
  TEMPLATE_AI_PROMPT_MAX,
} from '@/lib/whatsapp/template-ai'
import { requireTemplateAdmin } from '@/lib/whatsapp/template-route-helpers'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * POST /api/whatsapp/templates/generate  (admin+)
 *
 * Body: { prompt, category?, language? }
 * Returns: { template } — a form-ready draft (name, category, language,
 * header, body, footer, samples, buttons) that the settings UI loads
 * into the normal template editor. Nothing is saved or submitted here.
 */
export async function POST(request: Request) {
  try {
    const auth = await requireTemplateAdmin()
    if (!auth.ok) return auth.response
    const { supabase, accountId, userId } = auth.ctx

    const userLimit = checkRateLimit(
      `ai-template:${userId}`,
      RATE_LIMITS.aiDraft,
    )
    if (!userLimit.success) return rateLimitResponse(userLimit)
    const accountLimit = checkRateLimit(
      `ai-template-acct:${accountId}`,
      RATE_LIMITS.aiDraftAccount,
    )
    if (!accountLimit.success) return rateLimitResponse(accountLimit)

    const body = await request.json().catch(() => null)
    const prompt =
      body && typeof body.prompt === 'string' ? body.prompt.trim() : ''
    if (!prompt) {
      return NextResponse.json(
        { error: t('ai.templatePromptRequired') },
        { status: 400 },
      )
    }
    if (prompt.length > TEMPLATE_AI_PROMPT_MAX) {
      return NextResponse.json(
        {
          error: t('ai.templatePromptTooLong', {
            max: TEMPLATE_AI_PROMPT_MAX,
          }),
        },
        { status: 400 },
      )
    }

    const category =
      body?.category === 'Marketing' || body?.category === 'Utility'
        ? body.category
        : undefined
    const language =
      typeof body?.language === 'string' ? body.language.trim() : undefined

    const config = await loadAiConfig(supabase, accountId).catch((err) => {
      console.error('[templates/generate] loadAiConfig error:', err)
      throw new AiError(t('ai.storedKeyUndecryptable'), {
        code: 'key_decrypt_failed',
        status: 400,
      })
    })
    if (!config) {
      return NextResponse.json(
        {
          error: t('ai.notConfigured'),
          code: 'ai_not_configured',
        },
        { status: 400 },
      )
    }

    try {
      const template = await generateTemplateDraft({
        config,
        prompt,
        category,
        language,
      })
      return NextResponse.json({ template })
    } catch (err) {
      if (err instanceof TemplateDraftError) {
        console.error('[templates/generate] invalid draft:', err.code)
        return NextResponse.json(
          {
            error: t('ai.templateGenerateFailed'),
            code: 'template_generation_failed',
          },
          { status: 502 },
        )
      }
      throw err
    }
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status },
      )
    }
    return NextResponse.json(
      { error: t('ai.templateGenerateFailed') },
      { status: 500 },
    )
  }
}
