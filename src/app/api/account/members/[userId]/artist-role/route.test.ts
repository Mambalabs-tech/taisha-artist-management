import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('@/lib/auth/account', () => ({
  requireRole: mocks.requireRole,
  toErrorResponse: vi.fn((error: unknown) =>
    Response.json(
      { error: error instanceof Error ? error.message : 'auth error' },
      { status: 500 }
    )
  ),
}));

vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: vi.fn(() => ({ success: true })),
  rateLimitResponse: vi.fn(),
  RATE_LIMITS: { adminAction: {} },
}));

import { PATCH } from './route';

const memberId = 'a0000000-0000-4000-8000-000000000001';
const context = {
  supabase: { rpc: mocks.rpc },
  accountId: 'account-a',
  userId: 'manager-a',
};

function request(body: unknown) {
  return new Request('http://localhost/api/account/members/user/artist-role', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  mocks.requireRole.mockReset().mockResolvedValue(context);
  mocks.rpc.mockReset().mockResolvedValue({ error: null });
});

describe('artist workspace role assignment API', () => {
  it('assigns a specialist role through the account-scoped RPC', async () => {
    const response = await PATCH(request({ role: 'recording_engineer' }), {
      params: Promise.resolve({ userId: memberId }),
    });

    expect(response.status).toBe(200);
    expect(mocks.requireRole).toHaveBeenCalledWith('admin');
    expect(mocks.rpc).toHaveBeenCalledWith('set_artist_workspace_role', {
      p_account_id: 'account-a',
      p_user_id: memberId,
      p_role: 'recording_engineer',
    });
  });

  it('rejects external-collaborator roles before calling the database', async () => {
    const response = await PATCH(request({ role: 'external_collaborator' }), {
      params: Promise.resolve({ userId: memberId }),
    });

    expect(response.status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('rejects malformed member identifiers', async () => {
    const response = await PATCH(request({ role: 'producer' }), {
      params: Promise.resolve({ userId: 'not-a-uuid' }),
    });

    expect(response.status).toBe(404);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
