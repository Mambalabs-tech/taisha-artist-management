// ============================================================
// GET /api/account/members
//
// Lists every member of the caller's account. Any member can call
// it (the Members tab is shown to admins+, but agents/viewers see
// a read-only roster too).
//
// Field visibility
//   Sensitive fields (email) are returned only when the caller is
//   admin+. Agents and viewers see name + avatar + role + joined
//   date only. This mirrors the design decision from the planning
//   phase: "agent/viewer sees names only".
// ============================================================

import { NextResponse } from 'next/server';

import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account';
import { canManageMembers, isAccountRole } from '@/lib/auth/roles';
import {
  defaultArtistWorkspaceRole,
  isArtistWorkspaceRole,
} from '@/lib/artist-workspace/roles';
import type { AccountMember } from '@/types';
import { getT } from '@/lib/i18n/translate';

const t = getT('Api');

interface ProfileRow {
  user_id: string;
  full_name: string | null;
  email: string | null;
  avatar_url: string | null;
  account_role: string;
  created_at: string;
}

export async function GET() {
  try {
    const ctx = await getCurrentAccount();

    // RLS on profiles allows reading any row whose account matches
    // the caller's, so this query is naturally account-scoped.
    const { data, error } = await ctx.supabase
      .from('profiles')
      .select('user_id, full_name, email, avatar_url, account_role, created_at')
      .eq('account_id', ctx.accountId)
      .order('created_at', { ascending: true });

    if (error) {
      console.error('[GET /api/account/members] fetch error:', error);
      return NextResponse.json(
        { error: t('account.members.loadFailed') },
        { status: 500 }
      );
    }

    const { data: roleRows, error: roleError } = await ctx.supabase
      .from('artist_workspace_roles')
      .select('user_id, role')
      .eq('account_id', ctx.accountId);

    const artistRolesAvailable = !(roleError && roleError.code === 'PGRST205');
    if (roleError && artistRolesAvailable) {
      console.error(
        '[GET /api/account/members] artist role fetch error:',
        roleError
      );
      return NextResponse.json(
        { error: t('account.members.workspaceRoleUnavailable') },
        { status: 503 }
      );
    }

    const artistRoles = new Map<string, string>(
      (roleRows ?? []).map((row) => [row.user_id, row.role])
    );
    const canSeeEmails = canManageMembers(ctx.role);

    const members: AccountMember[] = (data as ProfileRow[]).flatMap((row) => {
      // Defensive: the DB enum should never let an unknown role
      // through, but if a migration ever broadens the enum without
      // updating TS, skip the row rather than crash the page.
      if (!isAccountRole(row.account_role)) return [];
      const workspaceRole =
        artistRoles.get(row.user_id) ??
        defaultArtistWorkspaceRole(row.account_role);
      if (!isArtistWorkspaceRole(workspaceRole)) return [];
      return [
        {
          user_id: row.user_id,
          full_name: row.full_name ?? '',
          email: canSeeEmails ? row.email : null,
          avatar_url: row.avatar_url,
          role: row.account_role,
          artist_workspace_role: workspaceRole,
          joined_at: row.created_at,
        },
      ];
    });

    return NextResponse.json({
      members,
      artist_roles_available: artistRolesAvailable,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
