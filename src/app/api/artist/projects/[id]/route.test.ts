import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getCurrentAccount: vi.fn(),
  from: vi.fn(),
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

import { GET } from './route';

const projectId = 'a0000000-0000-4000-8000-000000000001';
const query = {
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
};

beforeEach(() => {
  query.select.mockReset().mockReturnThis();
  query.eq.mockReset().mockReturnThis();
  query.maybeSingle.mockReset().mockResolvedValue({
    data: {
      id: projectId,
      account_id: 'owner-account',
      title: 'Shared project',
    },
    error: null,
  });
  mocks.from.mockReset().mockReturnValue(query);
  mocks.getCurrentAccount.mockReset().mockResolvedValue({
    supabase: { from: mocks.from },
    accountId: 'collaborator-account',
    userId: 'collaborator-user',
  });
});

describe('shared project read API', () => {
  it('lets RLS resolve a project share and marks foreign-account results read-only', async () => {
    const response = await GET(new Request('http://localhost'), {
      params: Promise.resolve({ id: projectId }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      project: { id: projectId, shared_access: true },
    });
    expect(query.eq).toHaveBeenCalledTimes(1);
    expect(query.eq).toHaveBeenCalledWith('id', projectId);
  });
});
