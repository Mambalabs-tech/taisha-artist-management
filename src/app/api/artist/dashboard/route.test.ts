import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getCurrentAccount: vi.fn(),
  from: vi.fn(),
}));

vi.mock('@/lib/auth/account', () => {
  class UnauthorizedError extends Error {}

  return {
    UnauthorizedError,
    getCurrentAccount: mocks.getCurrentAccount,
    toErrorResponse: vi.fn((error: unknown) =>
      Response.json(
        { error: error instanceof Error ? error.message : 'auth error' },
        { status: 500 }
      )
    ),
  };
});

vi.mock('@/lib/artist-workspace/database-errors', () => ({
  isPostgrestTableMissing: vi.fn((error: unknown) => {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'PGRST205'
    );
  }),
}));

import { GET } from './route';

const context = {
  supabase: { from: mocks.from },
  accountId: 'account-a',
  userId: 'user-a',
  account: { id: 'account-a', name: 'Account A' },
};

function emptyQuery() {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    neq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    lt: vi.fn().mockReturnThis(),
    gt: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    then: (
      resolve: (result: { data: unknown[]; error: null }) => unknown
    ) => Promise.resolve({ data: [], error: null }).then(resolve),
  };
  return query;
}

beforeEach(() => {
  mocks.getCurrentAccount.mockReset().mockResolvedValue(context);
  mocks.from.mockReset();
  mocks.from.mockReturnValue(emptyQuery());
});

describe('operational dashboard API', () => {
  it('returns dashboard data scoped to the authenticated account', async () => {
    const tables: string[] = [];
    mocks.from.mockImplementation((table: string) => {
      tables.push(table);
      return emptyQuery();
    });

    const response = await GET(
      new Request(
        'http://localhost/api/artist/dashboard?from=2026-12-28T00:00:00Z&to=2026-12-29T00:00:00Z'
      )
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.stats).toMatchObject({
      activeProjects: 0,
      pendingTasks: 0,
      completedTasks: 0,
      overdueTasks: 0,
      upcomingSessions: 0,
      pendingCorrespondence: 0,
      outreachOpportunities: 0,
    });
    expect(tables).toContain('artist_projects');
    expect(tables).toContain('artist_tasks');
    expect(mocks.getCurrentAccount).toHaveBeenCalled();
  });

  it('rejects unauthenticated requests', async () => {
    const { UnauthorizedError } = await import('@/lib/auth/account');
    mocks.getCurrentAccount.mockRejectedValue(new UnauthorizedError());

    const response = await GET(
      new Request('http://localhost/api/artist/dashboard')
    );

    expect(response.status).toBe(500);
  });

  it('returns 400 for invalid date range', async () => {
    const response = await GET(
      new Request(
        'http://localhost/api/artist/dashboard?from=invalid&to=also-invalid'
      )
    );

    expect(response.status).toBe(400);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('returns 503 when a dashboard table is missing', async () => {
    const { isPostgrestTableMissing } = await import(
      '@/lib/artist-workspace/database-errors'
    );
    vi.mocked(isPostgrestTableMissing).mockReturnValue(true);

    mocks.from.mockImplementation(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      neq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      not: vi.fn().mockReturnThis(),
      lt: vi.fn().mockReturnThis(),
      gt: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      then: (resolve: (result: { data: null; error: { code: string } }) => void) =>
        Promise.resolve({ data: null, error: { code: 'PGRST205' } }).then(
          resolve
        ),
    }));

    const response = await GET(
      new Request('http://localhost/api/artist/dashboard')
    );

    expect(response.status).toBe(503);
  });
});
