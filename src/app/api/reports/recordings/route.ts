import { NextResponse } from 'next/server';
import {
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import {
  canManageArtistProjects,
  canManageArtistTasks,
} from '@/lib/artist-workspace/roles';
import { isPostgrestTableMissing } from '@/lib/artist-workspace/database-errors';
import { getT } from '@/lib/i18n/translate';

const t = getT('Reports.api');

export const dynamic = 'force-dynamic';

/**
 * GET /api/reports/recordings
 *
 * Recording-version metrics for the caller's account. Returns per-version
 * details including status and submission date.
 */
export async function GET(_request: Request) {
  try {
    const context = await getCurrentAccount();
    const role = await getCurrentArtistWorkspaceRole(context);

    if (
      !canManageArtistProjects(role) &&
      !canManageArtistTasks(role)
    ) {
      throw new Error(t('forbidden'));
    }

    const { data, error } = await context.supabase
      .from('artist_recording_versions')
      .select(
        'id, label, status, song_id, created_by_user_id, created_at, updated_at',
      )
      .eq('account_id', context.accountId)
      .order('updated_at', { ascending: false });

    if (error) {
      console.error('[reports recordings] load failed:', error);
      return NextResponse.json(
        {
          error: isPostgrestTableMissing(error)
            ? t('schemaUnavailable')
            : t('loadFailed'),
        },
        { status: isPostgrestTableMissing(error) ? 503 : 500 },
      );
    }

    const recordings = (data ?? []).map((r) => ({
      id: r.id,
      label: r.label,
      status: r.status,
      songId: r.song_id,
      createdByUserId: r.created_by_user_id,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));

    return NextResponse.json({ recordings });
  } catch (error) {
    return toErrorResponse(error);
  }
}
