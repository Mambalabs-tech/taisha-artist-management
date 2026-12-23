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
 * GET /api/reports/notifications
 *
 * Notification metrics for the caller's account. Returns per-notification
 * details including read status.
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
      .from('notifications')
      .select(
        'id, type, title, read_at, created_at, user_id',
      )
      .eq('account_id', context.accountId)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      console.error('[reports notifications] load failed:', error);
      return NextResponse.json(
        {
          error: isPostgrestTableMissing(error)
            ? t('schemaUnavailable')
            : t('loadFailed'),
        },
        { status: isPostgrestTableMissing(error) ? 503 : 500 },
      );
    }

    const notifications = (data ?? []).map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      readAt: n.read_at,
      createdAt: n.created_at,
      userId: n.user_id,
      isRead: !!n.read_at,
    }));

    return NextResponse.json({ notifications });
  } catch (error) {
    return toErrorResponse(error);
  }
}
