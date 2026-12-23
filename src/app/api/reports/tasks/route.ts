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
 * GET /api/reports/tasks
 *
 * Task-level metrics for the caller's account. Returns per-task
 * details including overdue status.
 *
 * Query: ?archived=true|false (default false), ?assignee=<userId>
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
    const assignee = searchParams.get('assignee') ?? null;

    let query = context.supabase
      .from('artist_tasks')
      .select(
        'id, title, status, priority, due_at, project_id, assignee_user_id, updated_at',
      )
      .eq('account_id', context.accountId)
      .order('updated_at', { ascending: false });

    if (showArchived) {
      query = query.not('archived_at', 'is', null);
    } else {
      query = query.is('archived_at', null);
    }

    if (assignee) {
      query = query.eq('assignee_user_id', assignee);
    }

    const { data, error } = await query;

    if (error) {
      console.error('[reports tasks] load failed:', error);
      return NextResponse.json(
        {
          error: isPostgrestTableMissing(error)
            ? t('schemaUnavailable')
            : t('loadFailed'),
        },
        { status: isPostgrestTableMissing(error) ? 503 : 500 },
      );
    }

    const now = new Date();
    const tasks = (data ?? []).map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      priority: t.priority,
      projectId: t.project_id,
      assigneeUserId: t.assignee_user_id,
      dueAt: t.due_at,
      isOverdue:
        !!t.due_at &&
        new Date(t.due_at) < now &&
        t.status !== 'completed' &&
        t.status !== 'cancelled',
      updatedAt: t.updated_at,
    }));

    return NextResponse.json({ tasks });
  } catch (error) {
    return toErrorResponse(error);
  }
}
