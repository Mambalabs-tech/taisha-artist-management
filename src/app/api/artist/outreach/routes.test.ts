import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getCurrentAccount: vi.fn(),
  validateOutreachReferences: vi.fn(),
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

vi.mock('@/lib/artist-workspace/outreach-resource', () => ({
  outreachResourceFailure: vi.fn(() =>
    Response.json({ error: 'save failed' }, { status: 500 })
  ),
  validateOutreachReferences: mocks.validateOutreachReferences,
}));

import { POST as createCorrespondence } from './correspondence/route';
import { GET as getOutreach } from './route';
import { POST as createFollowUp } from './follow-ups/route';
import { PATCH as updateFollowUp } from './follow-ups/[id]/route';

const context = {
  supabase: { from: mocks.from },
  accountId: 'account-a',
  userId: 'user-a',
  role: 'owner',
  account: { id: 'account-a', name: 'Account A' },
};

const correspondenceInput = {
  contact_id: 'a0000000-0000-4000-8000-000000000001',
  channel: 'email',
  direction: 'outbound',
  summary: 'Sent a project update.',
};

const followUpInput = {
  contact_id: 'a0000000-0000-4000-8000-000000000001',
  title: 'Confirm next steps',
  priority: 'medium',
  due_at: '2026-12-22T13:00:00Z',
};

function request(body: unknown, method = 'POST') {
  return new Request('http://localhost/api/artist/outreach', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  mocks.getCurrentAccount.mockReset().mockResolvedValue(context);
  mocks.validateOutreachReferences.mockReset().mockResolvedValue({
    valid: true,
  });
  mocks.from.mockReset();
});

describe('outreach API authorization and tenant scoping', () => {
  it('scopes every outreach list query to the authenticated account', async () => {
    const queries: Array<{
      eq: ReturnType<typeof vi.fn>;
    }> = [];
    mocks.from.mockImplementation(() => {
      const query = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        then: (
          resolve: (result: { data: unknown[]; error: null }) => unknown
        ) => Promise.resolve({ data: [], error: null }).then(resolve),
      };
      queries.push(query);
      return query;
    });

    const response = await getOutreach();

    expect(response.status).toBe(200);
    expect(mocks.from.mock.calls.map(([table]) => table)).toEqual([
      'contacts',
      'deals',
      'conversations',
      'artist_follow_ups',
      'artist_correspondence',
    ]);
    expect(queries).toHaveLength(5);
    for (const query of queries) {
      expect(query.eq).toHaveBeenCalledWith('account_id', 'account-a');
    }
  });

  it('rejects unauthenticated correspondence writes', async () => {
    const { UnauthorizedError } = await import('@/lib/auth/account');
    mocks.getCurrentAccount.mockRejectedValue(new UnauthorizedError());

    const response = await createCorrespondence(request(correspondenceInput));

    expect(response.status).toBe(401);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('rejects artist-role correspondence writes before touching the database', async () => {
    mocks.getCurrentAccount.mockResolvedValue({ ...context, role: 'viewer' });

    const response = await createCorrespondence(request(correspondenceInput));

    expect(response.status).toBe(403);
    expect(mocks.validateOutreachReferences).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('rejects references outside the account before inserting correspondence', async () => {
    mocks.validateOutreachReferences.mockResolvedValue({ valid: false });

    const response = await createCorrespondence(request(correspondenceInput));

    expect(response.status).toBe(400);
    expect(mocks.validateOutreachReferences).toHaveBeenCalledWith(
      context.supabase,
      'account-a',
      {
        contactId: correspondenceInput.contact_id,
        conversationId: undefined,
        dealId: undefined,
      }
    );
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('creates follow-ups using the authenticated account and user', async () => {
    const inserted = vi.fn().mockResolvedValue({
      data: { id: 'follow-up-a', ...followUpInput, account_id: 'account-a' },
      error: null,
    });
    const selected = vi.fn().mockReturnValue({ single: inserted });
    const insert = vi.fn().mockReturnValue({ select: selected });
    mocks.from.mockReturnValue({ insert });

    const response = await createFollowUp(request(followUpInput));

    expect(response.status).toBe(201);
    expect(mocks.from).toHaveBeenCalledWith('artist_follow_ups');
    expect(insert).toHaveBeenCalledWith({
      ...followUpInput,
      due_at: '2026-12-22T13:00:00.000Z',
      account_id: 'account-a',
      created_by_user_id: 'user-a',
      completed_at: null,
    });
  });

  it('updates follow-up status only within the authenticated account', async () => {
    const updated = vi.fn().mockResolvedValue({
      data: { id: 'follow-up-a', status: 'completed' },
      error: null,
    });
    const query = {
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      maybeSingle: updated,
    };
    mocks.from.mockReturnValue(query);

    const response = await updateFollowUp(
      request({ status: 'completed' }, 'PATCH'),
      {
        params: Promise.resolve({ id: 'b0000000-0000-4000-8000-000000000002' }),
      }
    );

    expect(response.status).toBe(200);
    expect(mocks.from).toHaveBeenCalledWith('artist_follow_ups');
    expect(query.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'completed' })
    );
    expect(query.eq.mock.calls).toEqual([
      ['account_id', 'account-a'],
      ['id', 'b0000000-0000-4000-8000-000000000002'],
    ]);
  });
});
