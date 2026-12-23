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
 * GET /api/reports/projects
 *
 * Project-level metrics for the caller's account. Returns per-project
 * task counts and completion percentages.
 *
 * Query: ?archived=true|false (default false)
 */
export async function GET(request: Request) {
  try {
    const context = await getCurrentAccount();
    const role = await getCurrentArtistWorkspaceRole(context);

    if (
      !canManageArtistProjects(role) &&
      !canManageArtistTasks(role)
    ) {
      throw new Error(t('forbidden'));
    }

    const { searchParams } = new URL(request.url);
    const showArchived = searchParams.get('archived') === 'true';

    let query = context.supabase
      .from('artist_projects')
      .select(
        'id, title, status, priority, updated_at, archived_at, artist_tasks(id, status)',
      )
      .eq('account_id', context.accountId)
      .order('updated_at', { ascending: false });

    if (showArchived) {
      query = query.not('archived_at', 'is', null);
    } else {
      query = query.is('archived_at', null);
    }

    const { data, error } = await query;

    if (error) {
      console.error('[reports projects] load failed:', error);
      return NextResponse.json(
        {
          error: isPostgrestTableMissing(error)
            ? t('schemaUnavailable')
            : t('loadFailed'),
        },
        { status: isPostgrestTableMissing(error) ? 503 : 500 },
      );
    }

    const projects = (data ?? []).map((p) => {
      const rawTasks =
        (p as { artist_tasks?: Array<{ status: string } | null> })
          ?.artist_tasks ?? [];
      const tasks = rawTasks.filter(
        (task): task is { status: string } => !!task,
      );
      const completed = tasks.filter((t) => t.status === 'completed').length;
      return {
        id: p.id,
        title: p.title ?? '',
        status: p.status,
        priority: p.priority,
        taskCount: tasks.length,
        taskCompleted: completed,
        completionPct: tasks.length
          ? Math.round((completed / tasks.length) * 100)
          : 0,
        updatedAt: p.updated_at,
      };
    });

    return NextResponse.json({ projects });
  } catch (error) {
    return toErrorResponse(error);
  }
}
