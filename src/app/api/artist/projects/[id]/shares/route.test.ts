import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getCurrentAccount: vi.fn(),
  getCurrentArtistWorkspaceRole: vi.fn(),
  getProjectInAccount: vi.fn(),
  from: vi.fn(),
  insert: vi.fn(),
  select: vi.fn(),
  single: vi.fn(),
}));

vi.mock('@/lib/auth/account', () => {
  class ForbiddenError extends Error {}

  return {
    ForbiddenError,
    getCurrentAccount: mocks.getCurrentAccount,
    toErrorResponse: vi.fn((error: unknown) =>
      Response.json(
        { error: error instanceof Error ? error.message : 'request failed' },
        { status: error instanceof ForbiddenError ? 403 : 500 }
      )
    ),
  };
});

vi.mock('@/lib/artist-workspace/role-resource', () => ({
  getCurrentArtistWorkspaceRole: mocks.getCurrentArtistWorkspaceRole,
}));

vi.mock('@/lib/artist-workspace/project-resource', () => ({
  getProjectInAccount: mocks.getProjectInAccount,
  projectResourceFailure: vi.fn(() =>
    Response.json({ error: 'project request failed' }, { status: 500 })
  ),
}));

vi.mock('@/lib/auth/invitations', () => ({
  generateInviteToken: vi.fn(() => ({
    token: 'A'.repeat(43),
    hash: 'sha256-hash-only',
  })),
  inviteExpiresAt: vi.fn(() => new Date('2030-01-08T00:00:00.000Z')),
}));

vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: vi.fn(() => ({ success: true })),
  rateLimitResponse: vi.fn(),
  RATE_LIMITS: { adminAction: {} },
}));

import { POST } from './route';

const projectId = 'a0000000-0000-4000-8000-000000000001';
const context = {
  supabase: { from: mocks.from },
  accountId: 'account-a',
  userId: 'manager-a',
  role: 'owner',
};
const createdShare = {
  id: 'b0000000-0000-4000-8000-000000000002',
  label: 'Studio producer',
  created_at: '2030-01-01T00:00:00.000Z',
  expires_at: '2030-01-08T00:00:00.000Z',
};

function request(body: unknown) {
  return new Request(
    `http://localhost/api/artist/projects/${projectId}/shares`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }
  );
}

beforeEach(() => {
  mocks.getCurrentAccount.mockReset().mockResolvedValue(context);
  mocks.getCurrentArtistWorkspaceRole.mockReset().mockResolvedValue('manager');
  mocks.getProjectInAccount.mockReset().mockResolvedValue({
    data: { id: projectId, archived_at: null },
    error: null,
  });
  mocks.from.mockReset().mockReturnValue({ insert: mocks.insert });
  mocks.insert.mockReset().mockReturnThis();
  mocks.select.mockReset().mockReturnThis();
  mocks.single
    .mockReset()
    .mockResolvedValue({ data: createdShare, error: null });
  mocks.insert.mockImplementation(() => ({
    select: mocks.select,
  }));
  mocks.select.mockImplementation(() => ({
    single: mocks.single,
  }));
});

describe('project share creation API', () => {
  it('stores only the token hash and returns the one-time invitation path', async () => {
    const response = await POST(request({ label: ' Studio producer ' }), {
      params: Promise.resolve({ id: projectId }),
    });

    expect(response.status).toBe(201);
    expect(mocks.from).toHaveBeenCalledWith('artist_project_shares');
    expect(mocks.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        account_id: 'account-a',
        project_id: projectId,
        token_hash: 'sha256-hash-only',
        label: 'Studio producer',
        created_by_user_id: 'manager-a',
      })
    );
    expect(mocks.insert.mock.calls[0]?.[0]).not.toHaveProperty('token');
    await expect(response.json()).resolves.toMatchObject({
      share: createdShare,
      invitePath: `/collaborate/${'A'.repeat(43)}`,
    });
  });

  it('rejects non-managers before looking up or sharing a project', async () => {
    mocks.getCurrentArtistWorkspaceRole.mockResolvedValue('producer');

    const response = await POST(request({ label: 'Producer' }), {
      params: Promise.resolve({ id: projectId }),
    });

    expect(response.status).toBe(403);
    expect(mocks.getProjectInAccount).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('refuses archived projects', async () => {
    mocks.getProjectInAccount.mockResolvedValue({
      data: { id: projectId, archived_at: '2030-01-01T00:00:00.000Z' },
      error: null,
    });

    const response = await POST(request({ label: 'Producer' }), {
      params: Promise.resolve({ id: projectId }),
    });

    expect(response.status).toBe(409);
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
