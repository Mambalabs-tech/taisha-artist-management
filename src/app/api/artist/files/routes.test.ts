import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getCurrentAccount: vi.fn(),
  validateDocumentReferences: vi.fn(),
  from: vi.fn(),
  storageFrom: vi.fn(),
}));

vi.mock('@/lib/auth/account', () => {
  class ForbiddenError extends Error {}

  return {
    ForbiddenError,
    getCurrentAccount: mocks.getCurrentAccount,
    toErrorResponse: vi.fn((error: unknown) =>
      Response.json(
        { error: error instanceof Error ? error.message : 'auth error' },
        { status: error instanceof ForbiddenError ? 403 : 500 }
      )
    ),
  };
});

vi.mock('@/lib/artist-workspace/role-resource', () => ({
  getCurrentArtistWorkspaceRole: vi.fn(
    async (context: { role: string; artistWorkspaceRole?: string }) =>
      context.artistWorkspaceRole ??
      (context.role === 'owner' || context.role === 'admin'
        ? 'manager'
        : context.role === 'agent'
          ? 'assistant'
          : 'artist')
  ),
}));

vi.mock('@/lib/artist-workspace/document-resource', () => ({
  documentResourceFailure: vi.fn(() =>
    Response.json({ error: 'document request failed' }, { status: 500 })
  ),
  validateDocumentReferences: mocks.validateDocumentReferences,
}));

import { DELETE as deleteDocument } from './[id]/route';
import { GET as downloadDocument } from './[id]/download/route';
import { GET as listDocuments, POST as uploadDocument } from './route';

const accountA = 'a0000000-0000-4000-8000-000000000001';
const accountB = 'b0000000-0000-4000-8000-000000000002';
const userA = 'c0000000-0000-4000-8000-000000000003';
const documentId = 'd0000000-0000-4000-8000-000000000004';
const contactId = 'e0000000-0000-4000-8000-000000000005';
const projectId = 'f0000000-0000-4000-8000-000000000006';

const context = {
  supabase: {
    from: mocks.from,
    storage: { from: mocks.storageFrom },
  },
  accountId: accountA,
  userId: userA,
  role: 'owner',
  account: { id: accountA, name: 'Account A' },
};

function routeContext(id = documentId) {
  return { params: Promise.resolve({ id }) };
}

function uploadRequest(
  file = new File(['private terms'], 'terms.pdf', {
    type: 'application/pdf',
  })
) {
  const form = new FormData();
  form.set('file', file);
  form.set('contact_id', contactId);
  form.set('project_id', projectId);
  return new Request('http://localhost/api/artist/files', {
    method: 'POST',
    body: form,
  });
}

beforeEach(() => {
  mocks.getCurrentAccount.mockReset().mockResolvedValue(context);
  mocks.validateDocumentReferences.mockReset().mockResolvedValue({
    valid: true,
  });
  mocks.from.mockReset();
  mocks.storageFrom.mockReset();
});

describe('private artist document APIs', () => {
  it('denies private documents to recording specialists', async () => {
    mocks.getCurrentAccount.mockResolvedValue({
      ...context,
      artistWorkspaceRole: 'producer',
    });

    const response = await listDocuments();

    expect(response.status).toBe(403);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('scopes file, contact, and project listing queries to the current account', async () => {
    const queries: Array<{ eq: ReturnType<typeof vi.fn> }> = [];
    mocks.from.mockImplementation((table: string) => {
      const query = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        is: vi.fn().mockReturnThis(),
        then: (
          resolve: (result: { data: unknown[]; error: null }) => unknown
        ) =>
          Promise.resolve({
            data:
              table === 'artist_documents'
                ? [
                    {
                      id: documentId,
                      original_name: 'terms.pdf',
                      storage_path: 'private-storage-path',
                    },
                  ]
                : [],
            error: null,
          }).then(resolve),
      };
      queries.push(query);
      return query;
    });

    const response = await listDocuments();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mocks.from.mock.calls.map(([table]) => table)).toEqual([
      'artist_documents',
      'contacts',
      'artist_projects',
    ]);
    for (const query of queries) {
      expect(query.eq).toHaveBeenCalledWith('account_id', accountA);
    }
    expect(body.documents[0]).not.toHaveProperty('storage_path');
  });

  it('denies Artists uploads before touching Storage', async () => {
    mocks.getCurrentAccount.mockResolvedValue({ ...context, role: 'viewer' });

    const response = await uploadDocument(uploadRequest());

    expect(response.status).toBe(403);
    expect(mocks.storageFrom).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('rejects document links from another account before uploading', async () => {
    mocks.validateDocumentReferences.mockResolvedValue({ valid: false });

    const response = await uploadDocument(uploadRequest());

    expect(response.status).toBe(400);
    expect(mocks.validateDocumentReferences).toHaveBeenCalledWith(
      context.supabase,
      accountA,
      { contactId, projectId }
    );
    expect(mocks.storageFrom).not.toHaveBeenCalled();
  });

  it('uploads privately and stores metadata without exposing a storage path', async () => {
    mocks.getCurrentAccount.mockResolvedValue({ ...context, role: 'agent' });
    const upload = vi.fn().mockResolvedValue({ error: null });
    const selected = vi.fn().mockReturnValue({
      single: vi.fn().mockResolvedValue({
        data: {
          id: documentId,
          original_name: 'terms.pdf',
        },
        error: null,
      }),
    });
    const insert = vi.fn().mockReturnValue({ select: selected });
    mocks.from.mockReturnValue({ insert });
    mocks.storageFrom.mockReturnValue({ upload, remove: vi.fn() });

    const response = await uploadDocument(uploadRequest());
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(mocks.storageFrom).toHaveBeenCalledWith('artist-documents');
    expect(upload).toHaveBeenCalledWith(
      expect.stringMatching(
        new RegExp(`^account-${accountA}/[0-9a-f-]{36}/terms.pdf$`)
      ),
      expect.any(Buffer),
      expect.objectContaining({ contentType: 'application/pdf', upsert: false })
    );
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        account_id: accountA,
        contact_id: contactId,
        project_id: projectId,
        original_name: 'terms.pdf',
        content_type: 'application/pdf',
        created_by_user_id: userA,
      })
    );
    expect(body.document).not.toHaveProperty('storage_path');
  });

  it('removes a staged object if its metadata insert fails', async () => {
    const remove = vi.fn().mockResolvedValue({ error: null });
    mocks.from.mockReturnValue({
      insert: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({
            data: null,
            error: { code: 'PGRST205', message: 'table missing' },
          }),
        }),
      }),
    });
    mocks.storageFrom.mockReturnValue({
      upload: vi.fn().mockResolvedValue({ error: null }),
      remove,
    });

    const response = await uploadDocument(uploadRequest());

    expect(response.status).toBe(500);
    expect(remove).toHaveBeenCalledWith([
      expect.stringMatching(
        new RegExp(`^account-${accountA}/[0-9a-f-]{36}/terms.pdf$`)
      ),
    ]);
  });

  it('deletes only an account-owned file and its object', async () => {
    const maybeSingle = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          id: documentId,
          storage_path: `account-${accountA}/object-id/terms.pdf`,
        },
        error: null,
      })
      .mockResolvedValueOnce({ data: { id: documentId }, error: null });
    let queryCount = 0;
    const queries: Array<{ eq: ReturnType<typeof vi.fn> }> = [];
    mocks.from.mockImplementation(() => {
      queryCount += 1;
      const query =
        queryCount === 1
          ? {
              select: vi.fn().mockReturnThis(),
              eq: vi.fn().mockReturnThis(),
              maybeSingle,
            }
          : {
              delete: vi.fn().mockReturnThis(),
              eq: vi.fn().mockReturnThis(),
              select: vi.fn().mockReturnThis(),
              maybeSingle,
            };
      queries.push(query);
      return query;
    });
    const remove = vi.fn().mockResolvedValue({ error: null });
    mocks.storageFrom.mockReturnValue({ remove });

    const response = await deleteDocument(
      new Request('http://localhost/api/artist/files', { method: 'DELETE' }),
      routeContext()
    );

    expect(response.status).toBe(200);
    expect(mocks.from.mock.calls.map(([table]) => table)).toEqual([
      'artist_documents',
      'artist_documents',
    ]);
    expect(queries.map((query) => query.eq.mock.calls)).toEqual([
      [
        ['account_id', accountA],
        ['id', documentId],
      ],
      [
        ['account_id', accountA],
        ['id', documentId],
      ],
    ]);
    expect(remove).toHaveBeenCalledWith([
      `account-${accountA}/object-id/terms.pdf`,
    ]);
  });

  it('lets the Artist role download a short-lived URL for its own account', async () => {
    mocks.getCurrentAccount.mockResolvedValue({ ...context, role: 'viewer' });
    const maybeSingle = vi.fn().mockResolvedValue({
      data: {
        storage_path: `account-${accountA}/object-id/terms.pdf`,
        original_name: 'terms.pdf',
      },
      error: null,
    });
    const eq = vi.fn().mockReturnThis();
    mocks.from.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq,
      maybeSingle,
    });
    const createSignedUrl = vi.fn().mockResolvedValue({
      data: { signedUrl: 'https://storage.example/signed/terms.pdf' },
      error: null,
    });
    mocks.storageFrom.mockReturnValue({ createSignedUrl });

    const response = await downloadDocument(
      new Request('http://localhost/api/artist/files/download'),
      routeContext()
    );

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(
      'https://storage.example/signed/terms.pdf'
    );
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(mocks.from.mock.calls[0]).toEqual(['artist_documents']);
    expect(eq.mock.calls).toEqual([
      ['account_id', accountA],
      ['id', documentId],
    ]);
    expect(createSignedUrl).toHaveBeenCalledWith(
      `account-${accountA}/object-id/terms.pdf`,
      60,
      { download: 'terms.pdf' }
    );
  });

  it('does not sign a file belonging to a different account', async () => {
    mocks.getCurrentAccount.mockResolvedValue({
      ...context,
      accountId: accountB,
      account: { id: accountB, name: 'Account B' },
    });
    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    mocks.from.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle,
    });
    const createSignedUrl = vi.fn();
    mocks.storageFrom.mockReturnValue({ createSignedUrl });

    const response = await downloadDocument(
      new Request('http://localhost/api/artist/files/download'),
      routeContext()
    );

    expect(response.status).toBe(404);
    expect(createSignedUrl).not.toHaveBeenCalled();
  });

  it('does not delete a file belonging to a different account', async () => {
    mocks.getCurrentAccount.mockResolvedValue({
      ...context,
      accountId: accountB,
      account: { id: accountB, name: 'Account B' },
    });
    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    mocks.from.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle,
    });
    const remove = vi.fn();
    mocks.storageFrom.mockReturnValue({ remove });

    const response = await deleteDocument(
      new Request('http://localhost/api/artist/files', { method: 'DELETE' }),
      routeContext()
    );

    expect(response.status).toBe(404);
    expect(remove).not.toHaveBeenCalled();
  });
});
