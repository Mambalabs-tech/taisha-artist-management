import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getCurrentAccount: vi.fn(),
  validateCalendarReferences: vi.fn(),
  findCalendarConflicts: vi.fn(),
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

vi.mock('@/lib/artist-workspace/calendar-resource', () => ({
  calendarResourceFailure: vi.fn(() =>
    Response.json({ error: 'calendar request failed' }, { status: 500 })
  ),
  validateCalendarReferences: mocks.validateCalendarReferences,
  findCalendarConflicts: mocks.findCalendarConflicts,
}));

import { GET, POST } from './route';

const context = {
  supabase: { from: mocks.from },
  accountId: 'account-a',
  userId: 'user-a',
  role: 'owner',
  account: { id: 'account-a', name: 'Account A' },
};

const eventInput = {
  title: 'Release planning',
  event_type: 'meeting',
  starts_at: '2026-12-22T13:00:00Z',
  ends_at: '2026-12-22T14:00:00Z',
  reminder_minutes: 30,
};

function request(body: unknown, method = 'POST') {
  return new Request('http://localhost/api/artist/calendar/events', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  mocks.getCurrentAccount.mockReset().mockResolvedValue(context);
  mocks.validateCalendarReferences.mockReset().mockResolvedValue({
    valid: true,
  });
  mocks.findCalendarConflicts.mockReset().mockResolvedValue({
    data: [],
    error: null,
  });
  mocks.from.mockReset();
});

describe('calendar events API authorization and tenant scoping', () => {
  it('scopes every calendar list query to the authenticated account', async () => {
    const queries: Array<{ eq: ReturnType<typeof vi.fn> }> = [];
    mocks.from.mockImplementation(() => {
      const query = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        lt: vi.fn().mockReturnThis(),
        gt: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        is: vi.fn().mockReturnThis(),
        then: (
          resolve: (result: { data: unknown[]; error: null }) => unknown
        ) => Promise.resolve({ data: [], error: null }).then(resolve),
      };
      queries.push(query);
      return query;
    });

    const response = await GET(
      new Request(
        'http://localhost/api/artist/calendar/events?from=2026-12-01T00:00:00Z&to=2026-12-31T00:00:00Z'
      )
    );

    expect(response.status).toBe(200);
    expect(mocks.from.mock.calls.map(([table]) => table)).toEqual([
      'artist_calendar_events',
      'contacts',
      'deals',
      'artist_projects',
    ]);
    expect(queries).toHaveLength(4);
    for (const query of queries) {
      expect(query.eq).toHaveBeenCalledWith('account_id', 'account-a');
    }
  });

  it('rejects unauthenticated event writes', async () => {
    const { UnauthorizedError } = await import('@/lib/auth/account');
    mocks.getCurrentAccount.mockRejectedValue(new UnauthorizedError());

    const response = await POST(request(eventInput));

    expect(response.status).toBe(401);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('rejects artist-role writes before touching the database', async () => {
    mocks.getCurrentAccount.mockResolvedValue({ ...context, role: 'viewer' });

    const response = await POST(request(eventInput));

    expect(response.status).toBe(403);
    expect(mocks.validateCalendarReferences).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('rejects references outside the account before inserting an event', async () => {
    mocks.validateCalendarReferences.mockResolvedValue({ valid: false });

    const response = await POST(
      request({
        ...eventInput,
        project_id: 'b0000000-0000-4000-8000-000000000002',
      })
    );

    expect(response.status).toBe(400);
    expect(mocks.validateCalendarReferences).toHaveBeenCalledWith(
      context.supabase,
      'account-a',
      {
        contactId: null,
        projectId: 'b0000000-0000-4000-8000-000000000002',
        dealId: null,
      }
    );
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('requires explicit confirmation before saving overlapping events', async () => {
    mocks.findCalendarConflicts.mockResolvedValue({
      data: [
        {
          id: 'event-existing',
          title: 'Existing meeting',
          starts_at: eventInput.starts_at,
          ends_at: eventInput.ends_at,
        },
      ],
      error: null,
    });

    const response = await POST(request(eventInput));
    const result = await response.json();

    expect(response.status).toBe(409);
    expect(result).toMatchObject({
      code: 'calendar_conflicts',
      conflicts: [{ id: 'event-existing' }],
    });
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('creates events using the authenticated account and user', async () => {
    const inserted = vi.fn().mockResolvedValue({
      data: { id: 'event-a', ...eventInput, account_id: 'account-a' },
      error: null,
    });
    const selected = vi.fn().mockReturnValue({ single: inserted });
    const insert = vi.fn().mockReturnValue({ select: selected });
    mocks.from.mockReturnValue({ insert });

    const response = await POST(request(eventInput));

    expect(response.status).toBe(201);
    expect(mocks.from).toHaveBeenCalledWith('artist_calendar_events');
    expect(insert).toHaveBeenCalledWith({
      ...eventInput,
      description: null,
      starts_at: '2026-12-22T13:00:00.000Z',
      ends_at: '2026-12-22T14:00:00.000Z',
      location: null,
      contact_id: null,
      project_id: null,
      deal_id: null,
      account_id: 'account-a',
      created_by_user_id: 'user-a',
    });
  });
});
