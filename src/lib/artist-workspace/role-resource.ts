import type { AccountContext } from '@/lib/auth/account';
import { ServiceUnavailableError } from '@/lib/auth/account';
import { getT } from '@/lib/i18n/translate';
import { isPostgrestTableMissing } from './database-errors';
import {
  defaultArtistWorkspaceRole,
  isArtistWorkspaceRole,
  type ArtistWorkspaceRole,
} from './roles';

const t = getT('LibErrors.auth');

export async function getCurrentArtistWorkspaceRole(
  context: AccountContext
): Promise<ArtistWorkspaceRole> {
  const { data, error } = await context.supabase
    .from('artist_workspace_roles')
    .select('role')
    .eq('account_id', context.accountId)
    .eq('user_id', context.userId)
    .maybeSingle();

  if (error) {
    if (isPostgrestTableMissing(error)) {
      return defaultArtistWorkspaceRole(context.role);
    }
    console.error('[artist workspace] role lookup failed:', error);
    throw new ServiceUnavailableError(t('workspaceRoleUnavailable'));
  }

  if (!data) return defaultArtistWorkspaceRole(context.role);
  if (
    !isArtistWorkspaceRole(data.role) ||
    data.role === 'external_collaborator'
  ) {
    console.error(
      '[artist workspace] unknown assigned workspace role:',
      data.role
    );
    throw new ServiceUnavailableError(t('workspaceRoleUnavailable'));
  }
  if (
    (context.role === 'owner' || context.role === 'admin') &&
    data.role !== 'manager'
  ) {
    console.error(
      '[artist workspace] manager has an invalid workspace override'
    );
    throw new ServiceUnavailableError(t('workspaceRoleUnavailable'));
  }

  return data.role;
}
