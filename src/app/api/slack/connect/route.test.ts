import { beforeEach, describe, expect, it, vi } from 'vitest'

const adminClient = { admin: true }

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  supabaseAdmin: vi.fn(),
  createSlackOAuthState: vi.fn(),
  buildSlackAuthorizeUrl: vi.fn(),
  slackOAuthConfigured: vi.fn(),
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: mocks.requireRole,
  toErrorResponse: vi.fn((error: unknown) =>
    Response.json(
      { error: error instanceof Error ? error.message : 'request failed' },
      {
        status:
          error &&
          typeof error === 'object' &&
          'status' in error &&
          typeof error.status === 'number'
            ? error.status
            : 500,
      },
    ),
  ),
}))

vi.mock('@/lib/automations/admin-client', () => ({
  supabaseAdmin: mocks.supabaseAdmin,
}))

vi.mock('@/lib/slack/oauth', () => ({
  createSlackOAuthState: mocks.createSlackOAuthState,
  buildSlackAuthorizeUrl: mocks.buildSlackAuthorizeUrl,
  slackOAuthConfigured: mocks.slackOAuthConfigured,
}))

import { POST } from './route'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

const STATE = 'a'.repeat(64)

function request(body: Record<string, unknown> = { account_id: 'account-a' }) {
  return new Request('http://localhost/api/slack/connect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  __resetRateLimitForTests()
  mocks.requireRole.mockReset().mockResolvedValue({
    accountId: 'account-a',
    userId: 'user-1',
    role: 'admin',
  })
  mocks.supabaseAdmin.mockReset().mockReturnValue(adminClient)
  mocks.createSlackOAuthState.mockReset().mockResolvedValue(STATE)
  mocks.buildSlackAuthorizeUrl
    .mockReset()
    .mockImplementation((state: string) => `https://slack.test/oauth?state=${state}`)
  mocks.slackOAuthConfigured.mockReset().mockReturnValue(true)
})

describe('POST /api/slack/connect', () => {
  it('creates OAuth state with the service-role client and returns the authorize URL', async () => {
    const response = await POST(request())
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body).toEqual({
      authorizeUrl: `https://slack.test/oauth?state=${STATE}`,
    })
    expect(mocks.requireRole).toHaveBeenCalledWith('admin')
    expect(mocks.createSlackOAuthState).toHaveBeenCalledWith(adminClient, {
      accountId: 'account-a',
      userId: 'user-1',
    })
    expect(mocks.buildSlackAuthorizeUrl).toHaveBeenCalledWith(STATE)
  })

  it('requires an admin role', async () => {
    const forbidden = Object.assign(new Error('forbidden'), { status: 403 })
    mocks.requireRole.mockRejectedValue(forbidden)

    const response = await POST(request())

    expect(response.status).toBe(403)
    expect(mocks.createSlackOAuthState).not.toHaveBeenCalled()
  })

  it('rejects an account mismatch before creating OAuth state', async () => {
    const response = await POST(request({ account_id: 'other-account' }))

    expect(response.status).toBe(403)
    expect(mocks.createSlackOAuthState).not.toHaveBeenCalled()
  })

  it('returns 503 when Slack OAuth is not configured', async () => {
    mocks.slackOAuthConfigured.mockReturnValue(false)

    const response = await POST(request())

    expect(response.status).toBe(503)
    expect(mocks.createSlackOAuthState).not.toHaveBeenCalled()
  })
})
