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
 * GET /api/reports/calendar
 *
 * Calendar-event metrics for the caller's account. Returns per-event
 * details including upcoming/today events.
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

    const now = new Date();
    const todayStart = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    ).toISOString();

    const { data, error } = await context.supabase
      .from('artist_calendar_events')
      .select(
        'id, title, event_type, starts_at, ends_at, status, project_id',
      )
      .eq('account_id', context.accountId)
      .order('starts_at', { ascending: true });

    if (error) {
      console.error('[reports calendar] load failed:', error);
      return NextResponse.json(
        {
          error: isPostgrestTableMissing(error)
            ? t('schemaUnavailable')
            : t('loadFailed'),
        },
        { status: isPostgrestTableMissing(error) ? 503 : 500 },
      );
    }

    const events = (data ?? []).map((e) => ({
      id: e.id,
      title: e.title,
      eventType: e.event_type,
      startsAt: e.starts_at,
      endsAt: e.ends_at,
      status: e.status,
      projectId: e.project_id,
      isToday:
        !!e.starts_at &&
        new Date(e.starts_at) >= new Date(todayStart) &&
        new Date(e.starts_at) < new Date(Date.now() + 24 * 60 * 60 * 1000),
    }));

    return NextResponse.json({ events });
  } catch (error) {
    return toErrorResponse(error);
  }
}
