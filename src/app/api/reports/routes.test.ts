import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getCurrentAccount: vi.fn(),
  from: vi.fn(),
}));

vi.mock('@/lib/auth/account', () => {
  class ForbiddenError extends Error {
    readonly status = 403;
  }
  return {
    ForbiddenError,
    getCurrentAccount: mocks.getCurrentAccount,
    toErrorResponse: vi.fn((error: unknown) => {
      const err = error as Error & { status?: number };
      return Response.json(
        { error: err.message },
        { status: err.status ?? 500 },
      );
    }),
  };
});

vi.mock('@/lib/artist-workspace/role-resource', () => ({
  getCurrentArtistWorkspaceRole: vi.fn(async () => 'manager'),
}));

vi.mock('@/lib/artist-workspace/roles', () => ({
  canManageArtistProjects: vi.fn(() => true),
  canManageArtistTasks: vi.fn(() => true),
}));

import { GET } from './overview/route';

const context = {
  supabase: { from: mocks.from },
  accountId: 'account-a',
  userId: 'user-a',
  account: { id: 'account-a', name: 'Account A' },
};

beforeEach(() => {
  mocks.getCurrentAccount.mockReset().mockResolvedValue(context);
  mocks.from.mockReset();
});

function buildQueryMock(rows: unknown[]) {
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    then: (
      resolve: (result: { data: unknown[] | null; error: unknown }) => unknown,
    ) => Promise.resolve({ data: rows, error: null }).then(resolve),
  };
}

describe('reports overview API', () => {
  it('returns aggregate counts for the authenticated account', async () => {
    const projectRows = [
      { id: 'p1', status: 'active', archived_at: null, updated_at: null },
      { id: 'p2', status: 'completed', archived_at: null, updated_at: null },
    ];
    const taskRows = [
      {
        id: 't1',
        status: 'completed',
        priority: 'high',
        due_at: null,
        project_id: 'p1',
        assignee_user_id: 'u1',
      },
      {
        id: 't2',
        status: 'todo',
        priority: 'medium',
        due_at: null,
        project_id: 'p1',
        assignee_user_id: null,
      },
    ];
    const recordingRows = [
      {
        id: 'r1',
        status: 'submitted',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    ];

    const callSequence: unknown[] = [
      projectRows,
      taskRows,
      recordingRows,
      [],
      [],
    ];
    let callIdx = 0;

    mocks.from.mockImplementation(() =>
      buildQueryMock(callSequence[callIdx++] as unknown[]),
    );

    const res = await GET(
      new Request('http://localhost/api/reports/overview?range=30d'),
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.projects.total).toBe(2);
    expect(body.projects.active).toBe(1);
    expect(body.projects.completed).toBe(1);
    expect(body.tasks.total).toBe(2);
    expect(body.tasks.completed).toBe(1);
    expect(body.recordings.total).toBe(1);
    expect(body.recordings.submitted).toBe(1);
    expect(body.generatedAt).toBeDefined();
  });

  it('scopes queries to the authenticated account', async () => {
    const eqCols: string[] = [];
    mocks.from.mockImplementation(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockImplementation((col: string) => {
        eqCols.push(col);
        return buildQueryMock([]);
      }),
      is: vi.fn().mockReturnThis(),
      not: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      then: (
        resolve: (result: { data: unknown[] | null; error: unknown }) => unknown,
      ) =>
        Promise.resolve({ data: [], error: null }).then(resolve),
    }));

    await GET(new Request('http://localhost/api/reports/overview?range=30d'));

    expect(eqCols).toContain('account_id');
  });
});
