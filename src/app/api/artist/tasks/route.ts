import { NextResponse } from 'next/server';

import {
  ForbiddenError,
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import { canManageArtistTasks } from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import {
  parseTaskInput,
  UUID_PATTERN,
} from '@/lib/artist-workspace/work-item-validation';
import {
  logTaskActivities,
  taskResourceFailure,
  validateTaskReferences,
} from '@/lib/artist-workspace/task-resource';
import { getT } from '@/lib/i18n/translate';

const t = getT('Tasks.api');

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const context = await getCurrentAccount();
    const { searchParams } = new URL(request.url);
    const showArchived = searchParams.get('archived') === 'true';
    const projectFilter = searchParams.get('project_id');
    if (projectFilter !== null && !UUID_PATTERN.test(projectFilter)) {
      return NextResponse.json({ error: t('invalid_input') }, { status: 400 });
    }

    let taskQuery = context.supabase
      .from('artist_tasks')
      .select('*')
      .eq('account_id', context.accountId)
      .order('due_at', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false });
    taskQuery = showArchived
      ? taskQuery.not('archived_at', 'is', null)
      : taskQuery.is('archived_at', null);
    if (projectFilter) {
      taskQuery = taskQuery.eq('project_id', projectFilter);
    }

    const [tasks, projects, members] = await Promise.all([
      taskQuery,
      context.supabase
        .from('artist_projects')
        .select('id, title, status, target_date, manager_user_id, archived_at')
        .eq('account_id', context.accountId)
        .order('title', { ascending: true }),
      context.supabase
        .from('profiles')
        .select('user_id, full_name, email, account_role')
        .eq('account_id', context.accountId)
        .order('full_name', { ascending: true }),
    ]);

    for (const [result, contextLabel] of [
      [tasks, 'load tasks failed'],
      [projects, 'load task projects failed'],
      [members, 'load task members failed'],
    ] as const) {
      if (result.error) {
        return taskResourceFailure(result.error, contextLabel, t('loadFailed'));
      }
    }

    return NextResponse.json({
      tasks: tasks.data ?? [],
      projects: projects.data ?? [],
      members: members.data ?? [],
      currentUserId: context.userId,
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const context = await getCurrentAccount();
    if (!canManageArtistTasks(await getCurrentArtistWorkspaceRole(context))) {
      throw new ForbiddenError();
    }

    const body = await request.json().catch(() => null);
    const parsed = parseTaskInput(body, true);
    if (!parsed.ok) {
      return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
    }
    const projectId = parsed.value.project_id;
    if (!projectId) {
      return NextResponse.json({ error: t('invalid_input') }, { status: 400 });
    }

    const references = await validateTaskReferences(
      context.supabase,
      context.accountId,
      {
        projectId,
        milestoneId: parsed.value.milestone_id,
        parentTaskId: parsed.value.parent_task_id,
        assigneeUserId: parsed.value.assignee_user_id,
      }
    );
    if (!references.ok) {
      if (references.kind === 'db_error') {
        return taskResourceFailure(
          references.error,
          references.context,
          t('saveFailed')
        );
      }
      if (references.code === 'project_not_found') {
        return NextResponse.json({ error: t('notFound') }, { status: 404 });
      }
      if (references.code === 'project_archived') {
        return NextResponse.json(
          { error: t('projectArchived') },
          { status: 409 }
        );
      }
      return NextResponse.json({ error: t('invalid_input') }, { status: 400 });
    }

    const { data, error } = await context.supabase
      .from('artist_tasks')
      .insert({
        ...parsed.value,
        account_id: context.accountId,
        project_id: projectId,
        created_by_user_id: context.userId,
        completed_at:
          parsed.value.status === 'completed' ? new Date().toISOString() : null,
      })
      .select('*')
      .single();

    if (error || !data) {
      return taskResourceFailure(
        error ?? new Error('Task insert returned no row'),
        'create task failed',
        t('saveFailed')
      );
    }

    const entries = [
      { action: 'created', field: 'title', new_value: data.title },
    ];
    if (data.assignee_user_id) {
      entries.push({
        action: 'assigned',
        field: 'assignee_user_id',
        new_value: data.assignee_user_id,
      });
    }
    await logTaskActivities(context.supabase, {
      accountId: context.accountId,
      taskId: data.id,
      actorUserId: context.userId,
      entries,
    });

    return NextResponse.json({ task: data }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
