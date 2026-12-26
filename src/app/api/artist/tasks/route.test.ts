import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getCurrentAccount: vi.fn(),
  validateTaskReferences: vi.fn(),
  parseTaskInput: vi.fn(),
  logTaskActivities: vi.fn(),
  from: vi.fn(),
}));

vi.mock('@/lib/auth/account', () => {
  class ForbiddenError extends Error {}
  class UnauthorizedError extends Error {}

  return {
    ForbiddenError,
    UnauthorizedError,
    getCurrentAccount: mocks.getCurrentAccount,
    toErrorResponse: vi.fn((error: unknown) =>
      Response.json(
        { error: error instanceof Error ? error.message : 'auth error' },
        {
          status:
            error instanceof UnauthorizedError
              ? 401
              : error instanceof ForbiddenError
                ? 403
                : 500,
        }
      )
    ),
  };
});

vi.mock('@/lib/artist-workspace/role-resource', () => ({
  getCurrentArtistWorkspaceRole: vi.fn(async (context: { role: string }) =>
    context.role === 'owner' || context.role === 'admin'
      ? 'manager'
      : context.role === 'agent'
        ? 'assistant'
        : 'artist'
  ),
}));

vi.mock('@/lib/artist-workspace/task-resource', () => ({
  validateTaskReferences: mocks.validateTaskReferences,
  parseTaskInput: mocks.parseTaskInput,
  logTaskActivities: mocks.logTaskActivities,
  buildTaskActivityEntries: vi.fn().mockResolvedValue([]),
  taskResourceFailure: vi.fn(() =>
    Response.json({ error: 'task request failed' }, { status: 500 })
  ),
}));

vi.mock('@/lib/artist-workspace/work-item-validation', () => ({
  parseTaskInput: mocks.parseTaskInput,
  UUID_PATTERN: /^[0-9a-fA-F-]{36}$/,
}));

import { GET, POST } from './route';

const context = {
  supabase: { from: mocks.from },
  accountId: 'account-a',
  userId: 'user-a',
  role: 'owner',
  account: { id: 'account-a', name: 'Account A' },
};

const taskInput = {
  title: 'Mix the album',
  description: 'Final mix of track 1',
  project_id: 'p0000000-0000-4000-8000-000000000001',
  assignee_user_id: 'u0000000-0000-4000-8000-000000000002',
  priority: 'high',
  status: 'todo',
  start_at: '2026-12-28T10:00:00.000Z',
  due_at: '2026-12-30T18:00:00.000Z',
  estimate_minutes: 120,
};

function request(body: unknown, method = 'POST') {
  return new Request('http://localhost/api/artist/tasks', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  mocks.getCurrentAccount.mockReset().mockResolvedValue(context);
  mocks.validateTaskReferences.mockReset().mockResolvedValue({ ok: true });
  mocks.parseTaskInput.mockReset().mockReturnValue({ ok: true, value: taskInput });
  mocks.logTaskActivities.mockReset().mockResolvedValue(undefined);
  mocks.from.mockReset();
});

describe('tasks API authorization and tenant scoping', () => {
  it('scopes every task list query to the authenticated account', async () => {
    const queries: Array<{ eq: ReturnType<typeof vi.fn> }> = [];
    mocks.from.mockImplementation(() => {
      const query = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        is: vi.fn().mockReturnThis(),
        not: vi.fn().mockReturnThis(),
        then: (
          resolve: (result: { data: unknown[]; error: null }) => unknown
        ) => Promise.resolve({ data: [], error: null }).then(resolve),
      };
      queries.push(query);
      return query;
    });

    const response = await GET(
      new Request('http://localhost/api/artist/tasks')
    );

    expect(response.status).toBe(200);
    expect(mocks.from.mock.calls.map(([table]) => table)).toContain(
      'artist_tasks'
    );
    for (const query of queries) {
      expect(query.eq).toHaveBeenCalledWith('account_id', 'account-a');
    }
  });

  it('rejects unauthenticated task writes', async () => {
    const { UnauthorizedError } = await import('@/lib/auth/account');
    mocks.getCurrentAccount.mockRejectedValue(new UnauthorizedError());

    const response = await POST(request(taskInput));

    expect(response.status).toBe(401);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('rejects artist-role writes before touching the database', async () => {
    mocks.getCurrentAccount.mockResolvedValue({ ...context, role: 'viewer' });

    const response = await POST(request(taskInput));

    expect(response.status).toBe(403);
    expect(mocks.validateTaskReferences).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('rejects invalid task input', async () => {
    mocks.parseTaskInput.mockReturnValue({
      ok: false,
      error: 'title_required',
    });

    const response = await POST(
      request({ ...taskInput, title: '' })
    );

    expect(response.status).toBe(400);
    expect(mocks.validateTaskReferences).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('rejects references outside the account before inserting a task', async () => {
    mocks.validateTaskReferences.mockResolvedValue({
      ok: false,
      kind: 'invalid',
      code: 'project_not_found',
    });

    const response = await POST(
      request({
        ...taskInput,
        project_id: 'b0000000-0000-4000-8000-000000000002',
      })
    );

    expect(response.status).toBe(404);
    expect(mocks.validateTaskReferences).toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('creates tasks using the authenticated account and user', async () => {
    const single = vi.fn().mockResolvedValue({
      data: { id: 'a0000000-0000-4000-8000-000000000001', ...taskInput, account_id: 'account-a' },
      error: null,
    });
    const select = vi.fn().mockReturnValue({ single });
    const insert = vi.fn().mockReturnValue({ select });
    mocks.from.mockImplementation((table: string) => {
      if (table === 'artist_tasks') return { insert };
      return { insert };
    });

    const response = await POST(request(taskInput));

    expect(response.status).toBe(201);
    expect(mocks.from).toHaveBeenCalledWith('artist_tasks');
    expect(mocks.logTaskActivities).toHaveBeenCalled();
  });
});
