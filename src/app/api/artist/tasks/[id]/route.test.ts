import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getCurrentAccount: vi.fn(),
  validateTaskReferences: vi.fn(),
  parseTaskInput: vi.fn(),
  logTaskActivities: vi.fn(),
  loadTaskInAccount: vi.fn(),
  loadTaskDetail: vi.fn(),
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
  loadTaskInAccount: mocks.loadTaskInAccount,
  loadTaskDetail: mocks.loadTaskDetail,
  buildTaskActivityEntries: vi.fn().mockResolvedValue([]),
  taskResourceFailure: vi.fn(() =>
    Response.json({ error: 'task request failed' }, { status: 500 })
  ),
}));

vi.mock('@/lib/artist-workspace/work-item-validation', () => ({
  parseTaskInput: mocks.parseTaskInput,
  UUID_PATTERN: /^[0-9a-fA-F-]{36}$/,
}));

import { DELETE, GET, PATCH } from './route';

const context = {
  supabase: { from: mocks.from },
  accountId: 'account-a',
  userId: 'user-a',
  role: 'owner',
  account: { id: 'account-a', name: 'Account A' },
};

const existingTask = {
  id: 'a0000000-0000-4000-8000-000000000001',
  account_id: 'account-a',
  project_id: 'p0000000-0000-4000-8000-000000000001',
  title: 'Mix the album',
  status: 'todo',
  priority: 'high',
  assignee_user_id: 'u0000000-0000-4000-8000-0000-000000000002',
};

function routeWithId(id: string) {
  return {
    request: new Request(`http://localhost/api/artist/tasks/${id}`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
    }),
    params: Promise.resolve({ id }),
  };
}

function patchRequest(body: unknown) {
  return new Request(
    'http://localhost/api/artist/tasks/task-a',
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }
  );
}

function deleteRequest(id: string) {
  return {
    request: new Request(`http://localhost/api/artist/tasks/${id}`, {
      method: 'DELETE',
    }),
    params: Promise.resolve({ id }),
  };
}

beforeEach(() => {
  mocks.getCurrentAccount.mockReset().mockResolvedValue(context);
  mocks.validateTaskReferences.mockReset().mockResolvedValue({ ok: true });
  mocks.parseTaskInput.mockReset().mockReturnValue({ ok: true, value: existingTask });
  mocks.logTaskActivities.mockReset().mockResolvedValue(undefined);
  mocks.loadTaskInAccount.mockReset().mockResolvedValue({ data: existingTask, error: null });
  mocks.loadTaskDetail.mockReset().mockResolvedValue({
    data: { task: existingTask, comments: [], subtasks: [], attachments: [], reviews: [], activities: [], project: null },
    error: null,
  });
  mocks.from.mockReset();
});

describe('task detail API authorization and scoping', () => {
  it('loads a task detail scoped to the authenticated account', async () => {
    const { request, params } = routeWithId('a0000000-0000-4000-8000-000000000001');
    const response = await GET(request, { params });

    expect(response.status).toBe(200);
    expect(mocks.loadTaskDetail).toHaveBeenCalledWith(
      context.supabase,
      'account-a',
      'a0000000-0000-4000-8000-000000000001'
    );
  });

  it('rejects unauthenticated task reads', async () => {
    const { UnauthorizedError } = await import('@/lib/auth/account');
    mocks.getCurrentAccount.mockRejectedValue(new UnauthorizedError());

    const { request, params } = routeWithId('a0000000-0000-4000-8000-000000000001');
    const response = await GET(request, { params });

    expect(response.status).toBe(401);
    expect(mocks.loadTaskInAccount).not.toHaveBeenCalled();
  });

  it('rejects artist-role task updates', async () => {
    mocks.getCurrentAccount.mockResolvedValue({ ...context, role: 'viewer' });

    const response = await PATCH(patchRequest({ status: 'completed' }), {
      params: Promise.resolve({ id: 'a0000000-0000-4000-8000-000000000001' }),
    });

    expect(response.status).toBe(403);
    expect(mocks.validateTaskReferences).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('rejects invalid task update input', async () => {
    mocks.parseTaskInput.mockReturnValue({
      ok: false,
      error: 'title_required',
    });

    const response = await PATCH(patchRequest({ title: '' }), {
      params: Promise.resolve({ id: 'a0000000-0000-4000-8000-000000000001' }),
    });

    expect(response.status).toBe(400);
    expect(mocks.validateTaskReferences).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('updates a task using the authenticated account and user', async () => {
    mocks.parseTaskInput.mockReturnValue({ ok: true, value: { status: 'completed' } });
    const maybeSingle = vi.fn().mockResolvedValue({
      data: { ...existingTask, id: 'a0000000-0000-4000-8000-000000000001', status: 'completed' },
      error: null,
    });
    const select = vi.fn().mockReturnValue({ maybeSingle });
    const eq2 = vi.fn().mockReturnValue({ select });
    const eq1 = vi.fn().mockReturnValue({ eq: eq2 });
    const update = vi.fn().mockReturnValue({ eq: eq1 });
    mocks.from.mockReturnValue({ update });

    const response = await PATCH(patchRequest({ status: 'completed' }), {
      params: Promise.resolve({ id: 'a0000000-0000-4000-8000-000000000001' }),
    });

    expect(response.status).toBe(200);
    expect(mocks.from).toHaveBeenCalledWith('artist_tasks');
    expect(mocks.logTaskActivities).toHaveBeenCalled();
  });

  it('archives a task via DELETE', async () => {
    const maybeSingle = vi.fn().mockResolvedValue({
      data: { id: 'a0000000-0000-4000-8000-000000000001', archived_at: '2026-12-28T00:00:00.000Z' },
      error: null,
    });
    const select = vi.fn().mockReturnValue({ maybeSingle });
    const eq2 = vi.fn().mockReturnValue({ select });
    const eq1 = vi.fn().mockReturnValue({ eq: eq2 });
    const update = vi.fn().mockReturnValue({ eq: eq1 });
    mocks.from.mockReturnValue({ update });

    const { request, params } = deleteRequest('a0000000-0000-4000-8000-000000000001');
    const response = await DELETE(request, { params });

    expect(response.status).toBe(200);
    expect(mocks.from).toHaveBeenCalledWith('artist_tasks');
  });
});
