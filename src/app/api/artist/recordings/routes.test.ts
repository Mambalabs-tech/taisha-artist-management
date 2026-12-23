import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getCurrentAccount: vi.fn(),
  validateRecordingReferences: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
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

vi.mock('@/lib/artist-workspace/recording-resource', () => ({
  recordingResourceFailure: vi.fn(() =>
    Response.json({ error: 'recording request failed' }, { status: 500 })
  ),
  recordingTransitionFailure: vi.fn(() =>
    Response.json({ error: 'review failed' }, { status: 500 })
  ),
  validateRecordingReferences: mocks.validateRecordingReferences,
}));

import { GET as getRecordings } from './route';
import { POST as createSong } from './songs/route';
import { PATCH as updateSong } from './songs/[id]/route';
import { POST as createSession } from './sessions/route';
import { PATCH as updateSession } from './sessions/[id]/route';
import { POST as createVersion } from './versions/route';
import { PATCH as transitionVersion } from './versions/[id]/route';

const context = {
  supabase: { from: mocks.from, rpc: mocks.rpc },
  accountId: 'account-a',
  userId: 'user-a',
  role: 'owner',
  account: { id: 'account-a', name: 'Account A' },
};

const songId = 'a0000000-0000-4000-8000-000000000001';
const sessionId = 'b0000000-0000-4000-8000-000000000002';
const versionId = 'c0000000-0000-4000-8000-000000000003';

function request(
  body: unknown,
  method = 'POST',
  url = 'http://localhost/api/artist/recordings'
) {
  return new Request(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function routeContext(id: string) {
  return { params: Promise.resolve({ id }) };
}

beforeEach(() => {
  mocks.getCurrentAccount.mockReset().mockResolvedValue(context);
  mocks.validateRecordingReferences.mockReset().mockResolvedValue({
    valid: true,
  });
  mocks.from.mockReset();
  mocks.rpc.mockReset();
});

describe('recordings API tenant scoping and role checks', () => {
  it('scopes every list query to the authenticated account', async () => {
    const queries: Array<{ eq: ReturnType<typeof vi.fn> }> = [];
    mocks.from.mockImplementation(() => {
      const query = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        is: vi.fn().mockReturnThis(),
        then: (
          resolve: (result: { data: unknown[]; error: null }) => unknown
        ) => Promise.resolve({ data: [], error: null }).then(resolve),
      };
      queries.push(query);
      return query;
    });

    const response = await getRecordings();

    expect(response.status).toBe(200);
    expect(mocks.from.mock.calls.map(([table]) => table)).toEqual([
      'artist_recording_songs',
      'artist_recording_sessions',
      'artist_recording_versions',
      'artist_recording_reviews',
      'artist_projects',
      'profiles',
    ]);
    expect(queries).toHaveLength(6);
    for (const query of queries) {
      expect(query.eq).toHaveBeenCalledWith('account_id', 'account-a');
    }
  });

  it('rejects artists from creating song records', async () => {
    mocks.getCurrentAccount.mockResolvedValue({ ...context, role: 'viewer' });

    const response = await createSong(
      request(
        { title: 'New song' },
        'POST',
        'http://localhost/api/artist/recordings/songs'
      )
    );

    expect(response.status).toBe(403);
    expect(mocks.validateRecordingReferences).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('rejects a project reference outside the account', async () => {
    mocks.validateRecordingReferences.mockResolvedValue({ valid: false });

    const response = await createSong(
      request(
        {
          title: 'New song',
          project_id: 'b0000000-0000-4000-8000-000000000002',
        },
        'POST',
        'http://localhost/api/artist/recordings/songs'
      )
    );

    expect(response.status).toBe(400);
    expect(mocks.validateRecordingReferences).toHaveBeenCalledWith(
      context.supabase,
      'account-a',
      { projectId: 'b0000000-0000-4000-8000-000000000002' }
    );
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('creates songs with the authenticated account and creator', async () => {
    const inserted = vi.fn().mockResolvedValue({
      data: { id: songId, title: 'New song', account_id: 'account-a' },
      error: null,
    });
    const selected = vi.fn().mockReturnValue({ single: inserted });
    const insert = vi.fn().mockReturnValue({ select: selected });
    mocks.from.mockReturnValue({ insert });

    const response = await createSong(
      request(
        { title: ' New song ' },
        'POST',
        'http://localhost/api/artist/recordings/songs'
      )
    );

    expect(response.status).toBe(201);
    expect(mocks.from).toHaveBeenCalledWith('artist_recording_songs');
    expect(insert).toHaveBeenCalledWith({
      title: 'New song',
      description: null,
      project_id: null,
      account_id: 'account-a',
      created_by_user_id: 'user-a',
    });
  });

  it('scopes song status updates to the account', async () => {
    const updated = vi.fn().mockResolvedValue({
      data: { id: songId, status: 'recording' },
      error: null,
    });
    const query = {
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      maybeSingle: updated,
    };
    mocks.from.mockReturnValue(query);

    const response = await updateSong(
      request({ status: 'recording' }, 'PATCH'),
      routeContext(songId)
    );

    expect(response.status).toBe(200);
    expect(query.eq.mock.calls).toEqual([
      ['account_id', 'account-a'],
      ['id', songId],
    ]);
  });

  it('creates sessions only after validating their song belongs to the account', async () => {
    mocks.getCurrentAccount.mockResolvedValue({ ...context, role: 'agent' });
    const inserted = vi.fn().mockResolvedValue({
      data: { id: sessionId, song_id: songId },
      error: null,
    });
    const selected = vi.fn().mockReturnValue({ single: inserted });
    const insert = vi.fn().mockReturnValue({ select: selected });
    mocks.from.mockReturnValue({ insert });

    const response = await createSession(
      request(
        {
          song_id: songId,
          title: 'Studio session',
          session_type: 'recording',
        },
        'POST',
        'http://localhost/api/artist/recordings/sessions'
      )
    );

    expect(response.status).toBe(201);
    expect(mocks.validateRecordingReferences).toHaveBeenCalledWith(
      context.supabase,
      'account-a',
      { songId }
    );
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        account_id: 'account-a',
        song_id: songId,
        created_by_user_id: 'user-a',
      })
    );
  });

  it('scopes session status updates to the account', async () => {
    const updated = vi.fn().mockResolvedValue({
      data: { id: sessionId, status: 'completed' },
      error: null,
    });
    const query = {
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      maybeSingle: updated,
    };
    mocks.from.mockReturnValue(query);

    const response = await updateSession(
      request({ status: 'completed' }, 'PATCH'),
      routeContext(sessionId)
    );

    expect(response.status).toBe(200);
    expect(query.eq.mock.calls).toEqual([
      ['account_id', 'account-a'],
      ['id', sessionId],
    ]);
  });

  it('creates version metadata without accepting audio file references', async () => {
    const inserted = vi.fn().mockResolvedValue({
      data: { id: versionId, song_id: songId, status: 'draft' },
      error: null,
    });
    const selected = vi.fn().mockReturnValue({ single: inserted });
    const insert = vi.fn().mockReturnValue({ select: selected });
    mocks.from.mockReturnValue({ insert });

    const response = await createVersion(
      request(
        { song_id: songId, label: 'Mix 1' },
        'POST',
        'http://localhost/api/artist/recordings/versions'
      )
    );

    expect(response.status).toBe(201);
    expect(insert).toHaveBeenCalledWith({
      song_id: songId,
      session_id: null,
      label: 'Mix 1',
      notes: null,
      account_id: 'account-a',
      created_by_user_id: 'user-a',
    });
  });

  it('allows the Artist role to approve but not submit a version', async () => {
    mocks.getCurrentAccount.mockResolvedValue({ ...context, role: 'viewer' });
    mocks.rpc.mockResolvedValue({
      data: [{ id: versionId, status: 'approved' }],
      error: null,
    });

    const response = await transitionVersion(
      request(
        { action: 'approve', notes: 'Looks good' },
        'PATCH',
        'http://localhost/api/artist/recordings/versions'
      ),
      routeContext(versionId)
    );

    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith(
      'transition_artist_recording_version',
      {
        p_version_id: versionId,
        p_action: 'approve',
        p_notes: 'Looks good',
      }
    );

    mocks.rpc.mockClear();
    const submitResponse = await transitionVersion(
      request(
        { action: 'submit' },
        'PATCH',
        'http://localhost/api/artist/recordings/versions'
      ),
      routeContext(versionId)
    );
    expect(submitResponse.status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('lets managers submit a version through the database transition function', async () => {
    mocks.rpc.mockResolvedValue({
      data: [{ id: versionId, status: 'submitted' }],
      error: null,
    });

    const response = await transitionVersion(
      request(
        { action: 'submit' },
        'PATCH',
        'http://localhost/api/artist/recordings/versions'
      ),
      routeContext(versionId)
    );

    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith(
      'transition_artist_recording_version',
      {
        p_version_id: versionId,
        p_action: 'submit',
        p_notes: null,
      }
    );
  });
});
