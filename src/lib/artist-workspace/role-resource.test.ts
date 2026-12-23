import { describe, expect, it, vi } from 'vitest';

import {
  ServiceUnavailableError,
  type AccountContext,
} from '@/lib/auth/account';
import { getCurrentArtistWorkspaceRole } from './role-resource';

function createContext(
  role: AccountContext['role'],
  result: { data: { role: string } | null; error: unknown | null }
) {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue(result),
  };
  const context = {
    role,
    accountId: 'account-a',
    userId: 'user-a',
    supabase: { from: vi.fn(() => query) },
  } as unknown as AccountContext;

  return { context, query };
}

describe('getCurrentArtistWorkspaceRole', () => {
  it('resolves an explicitly assigned specialist role', async () => {
    const { context, query } = createContext('agent', {
      data: { role: 'producer' },
      error: null,
    });

    await expect(getCurrentArtistWorkspaceRole(context)).resolves.toBe(
      'producer'
    );
    expect(query.eq).toHaveBeenNthCalledWith(1, 'account_id', 'account-a');
    expect(query.eq).toHaveBeenNthCalledWith(2, 'user_id', 'user-a');
  });

  it('uses the account-role mapping when the role table is not deployed', async () => {
    const { context } = createContext('viewer', {
      data: null,
      error: { code: 'PGRST205' },
    });

    await expect(getCurrentArtistWorkspaceRole(context)).resolves.toBe(
      'artist'
    );
  });

  it('fails closed for an invalid explicit role', async () => {
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { context } = createContext('agent', {
      data: { role: 'external_collaborator' },
      error: null,
    });

    await expect(getCurrentArtistWorkspaceRole(context)).rejects.toBeInstanceOf(
      ServiceUnavailableError
    );
    logError.mockRestore();
  });
});
