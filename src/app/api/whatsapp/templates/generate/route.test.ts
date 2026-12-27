import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireTemplateAdmin: vi.fn(),
  loadAiConfig: vi.fn(),
  generateReply: vi.fn(),
}))

vi.mock('@/lib/whatsapp/template-route-helpers', () => ({
  requireTemplateAdmin: mocks.requireTemplateAdmin,
}))

vi.mock('@/lib/ai/config', () => ({
  loadAiConfig: mocks.loadAiConfig,
}))

vi.mock('@/lib/ai/generate', () => ({
  generateReply: mocks.generateReply,
}))

import { POST } from './route'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

const context = {
  supabase: {},
  accountId: 'acct-1',
  userId: 'user-1',
}

function request(body: unknown) {
  return POST(
    new Request('http://localhost/api/whatsapp/templates/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
}

beforeEach(() => {
  __resetRateLimitForTests()
  mocks.requireTemplateAdmin.mockReset()
  mocks.loadAiConfig.mockReset()
  mocks.generateReply.mockReset()
  mocks.requireTemplateAdmin.mockResolvedValue({ ok: true, ctx: context })
  mocks.loadAiConfig.mockResolvedValue({
    provider: 'openai',
    model: 'gpt-test',
    baseUrl: null,
    apiKey: 'key',
    systemPrompt: null,
    isActive: true,
    autoReplyEnabled: false,
    autoReplyMaxPerConversation: 3,
    handoffAgentId: null,
    embeddingsApiKey: null,
  })
})

describe('POST /api/whatsapp/templates/generate', () => {
  it('requires a prompt', async () => {
    const res = await request({ prompt: '   ' })
    expect(res.status).toBe(400)
    expect(mocks.loadAiConfig).not.toHaveBeenCalled()
  })

  it('returns ai_not_configured when the account has no active AI config', async () => {
    mocks.loadAiConfig.mockResolvedValue(null)
    const res = await request({ prompt: 'Shipping update' })
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.code).toBe('ai_not_configured')
  })

  it('returns a normalized draft from the model output', async () => {
    mocks.generateReply.mockResolvedValue({
      text: JSON.stringify({
        name: 'shipping_update',
        category: 'Utility',
        body_text: 'Your order {{1}} is on its way.',
        sample_values: { body: ['ORD-1'] },
      }),
      handoff: false,
      usage: null,
    })

    const res = await request({
      prompt: 'Tell customers their order shipped',
      language: 'en_US',
    })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.template).toMatchObject({
      name: 'shipping_update',
      category: 'Utility',
      language: 'en_US',
      body_text: 'Your order {{1}} is on its way.',
      body_samples: ['ORD-1'],
      buttons: [],
    })
    expect(mocks.generateReply).toHaveBeenCalledTimes(1)
  })

  it('returns 502 when the model output is not valid template JSON', async () => {
    mocks.generateReply.mockResolvedValue({
      text: 'Here is your template!',
      handoff: false,
      usage: null,
    })
    const res = await request({ prompt: 'Shipping update' })
    expect(res.status).toBe(502)
    const body = await res.json()
    expect(body.code).toBe('template_generation_failed')
  })

  it('rejects prompts that exceed the length cap', async () => {
    const res = await request({ prompt: 'x'.repeat(2001) })
    expect(res.status).toBe(400)
    expect(mocks.loadAiConfig).not.toHaveBeenCalled()
  })
})
