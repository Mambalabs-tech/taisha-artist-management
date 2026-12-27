import { beforeEach, describe, expect, it, vi } from 'vitest'

const adminClient = { admin: true }
const upsert = vi.fn()

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  supabaseAdmin: vi.fn(),
  consumeSlackOAuthState: vi.fn(),
  exchangeSlackCode: vi.fn(),
  verifySlackBotToken: vi.fn(),
  slackRedirectUri: vi.fn(() => 'https://app.test/api/slack/oauth/callback'),
  encrypt: vi.fn((value: string) => `enc:${value}`),
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: mocks.requireRole,
}))

vi.mock('@/lib/automations/admin-client', () => ({
  supabaseAdmin: mocks.supabaseAdmin,
}))

vi.mock('@/lib/whatsapp/encryption', () => ({
  encrypt: mocks.encrypt,
}))

vi.mock('@/lib/slack/oauth', () => ({
  consumeSlackOAuthState: mocks.consumeSlackOAuthState,
  exchangeSlackCode: mocks.exchangeSlackCode,
  verifySlackBotToken: mocks.verifySlackBotToken,
  slackRedirectUri: mocks.slackRedirectUri,
}))

import { GET } from './route'

const STATE = 'a'.repeat(64)

function request(query = `code=abc&state=${STATE}`) {
  return new Request(
    `https://app.test/api/slack/oauth/callback?${query}`,
    { headers: { cookie: 'session=test' } },
  )
}

beforeEach(() => {
  upsert.mockReset().mockResolvedValue({ error: null })
  mocks.requireRole.mockReset().mockResolvedValue({
    accountId: 'account-a',
    userId: 'user-1',
    role: 'admin',
  })
  mocks.supabaseAdmin.mockReset().mockReturnValue(adminClient)
  mocks.consumeSlackOAuthState.mockReset().mockResolvedValue({
    account_id: 'account-a',
    user_id: 'user-1',
    redirect_to: null,
  })
  mocks.exchangeSlackCode.mockReset().mockResolvedValue({
    accessToken: 'xoxb-test',
    teamId: 'T1',
    teamName: 'Taisha',
    botUserId: 'U1',
    appId: 'A1',
    scopes: ['chat:write'],
  })
  mocks.verifySlackBotToken.mockReset().mockResolvedValue({
    teamId: 'T1',
    teamName: 'Taisha',
    botUserId: 'U1',
  })
  mocks.encrypt.mockClear()
})

describe('GET /api/slack/oauth/callback', () => {
  it('consumes state and stores the encrypted connection with the service-role client', async () => {
    const db = {
      from: vi.fn((table: string) => {
        expect(table).toBe('slack_connections')
        return { upsert }
      }),
    }
    mocks.supabaseAdmin.mockReturnValue(db)

    const response = await GET(request())

    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe(
      'https://app.test/settings?tab=slack&slack_connected=1',
    )
    expect(mocks.requireRole).toHaveBeenCalledWith('admin')
    expect(mocks.consumeSlackOAuthState).toHaveBeenCalledWith(db, STATE)
    expect(mocks.encrypt).toHaveBeenCalledWith('xoxb-test')
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        account_id: 'account-a',
        team_id: 'T1',
        team_name: 'Taisha',
        app_id: 'A1',
        bot_user_id: 'U1',
        bot_token: 'enc:xoxb-test',
        scopes: ['chat:write'],
        status: 'connected',
        installed_by_user_id: 'user-1',
      }),
      { onConflict: 'account_id' },
    )
  })

  it('rejects state bound to another account or user without exchanging the code', async () => {
    mocks.consumeSlackOAuthState.mockResolvedValue({
      account_id: 'other-account',
      user_id: 'user-1',
      redirect_to: null,
    })

    const response = await GET(request())

    expect(response.status).toBe(307)
    const location = response.headers.get('location') ?? ''
    expect(location).toContain('slack_error=')
    expect(mocks.exchangeSlackCode).not.toHaveBeenCalled()
    expect(upsert).not.toHaveBeenCalled()
  })

  it('redirects with an error when the caller is not an admin', async () => {
    mocks.requireRole.mockRejectedValue(new Error('forbidden'))

    const response = await GET(request())

    expect(response.status).toBe(307)
    const location = response.headers.get('location') ?? ''
    expect(location).toContain('slack_error=')
    expect(mocks.consumeSlackOAuthState).not.toHaveBeenCalled()
  })
})
