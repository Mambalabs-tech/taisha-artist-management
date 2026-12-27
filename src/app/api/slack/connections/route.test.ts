import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getCurrentAccount: vi.fn(),
  loadAccountSlackConnection: vi.fn(),
  publicSlackConnection: vi.fn((connection: Record<string, unknown>) => connection),
  supabaseAdmin: vi.fn(() => ({ admin: true })),
}));

vi.mock('@/lib/auth/account', () => ({
  getCurrentAccount: mocks.getCurrentAccount,
  toErrorResponse: vi.fn((error: unknown) =>
    Response.json(
      { error: error instanceof Error ? error.message : 'request failed' },
      { status: 500 }
    )
  ),
}));

vi.mock('@/lib/automations/admin-client', () => ({
  supabaseAdmin: mocks.supabaseAdmin,
}));

vi.mock('@/lib/slack/connections', () => ({
  loadAccountSlackConnection: mocks.loadAccountSlackConnection,
  publicSlackConnection: mocks.publicSlackConnection,
}));

import { GET } from './route';

const SLACK_ENV_KEYS = [
  'SLACK_CLIENT_ID',
  'SLACK_CLIENT_SECRET',
  'SLACK_SIGNING_SECRET',
] as const;

const originalEnv = Object.fromEntries(
  SLACK_ENV_KEYS.map((key) => [key, process.env[key]])
) as Record<(typeof SLACK_ENV_KEYS)[number], string | undefined>;

function request(accountId = 'account-a') {
  return new Request(
    `http://localhost/api/slack/connections?account_id=${accountId}`
  );
}

beforeEach(() => {
  mocks.getCurrentAccount.mockReset().mockResolvedValue({
    supabase: {},
    accountId: 'account-a',
  });
  mocks.loadAccountSlackConnection.mockReset();
  mocks.publicSlackConnection.mockClear();
  for (const key of SLACK_ENV_KEYS) delete process.env[key];
});

afterEach(() => {
  for (const key of SLACK_ENV_KEYS) {
    const value = originalEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe('Slack connections API', () => {
  it('reports OAuth as unconfigured when Slack credentials are missing', async () => {
    mocks.loadAccountSlackConnection.mockResolvedValue(null);

    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ connection: null, oauthConfigured: false });
  });

  it('reports OAuth as configured when Slack credentials are set', async () => {
    process.env.SLACK_CLIENT_ID = 'client-id';
    process.env.SLACK_CLIENT_SECRET = 'client-secret';
    process.env.SLACK_SIGNING_SECRET = 'signing-secret';
    mocks.loadAccountSlackConnection.mockResolvedValue({
      id: 'connection-1',
      status: 'connected',
    });

    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      connection: { id: 'connection-1', status: 'connected' },
      oauthConfigured: true,
    });
  });
});
