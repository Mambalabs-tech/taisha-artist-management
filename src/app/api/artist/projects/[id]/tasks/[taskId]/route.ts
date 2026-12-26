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
  getProjectInAccount,
  projectResourceFailure,
} from '@/lib/artist-workspace/project-resource';
import {
  buildTaskActivityEntries,
  logTaskActivities,
  validateTaskReferences,
} from '@/lib/artist-workspace/task-resource';
import { getT } from '@/lib/i18n/translate';

const t = getT('Projects.api');
type RouteContext = { params: Promise<{ id: string; taskId: string }> };

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const context = await getCurrentAccount();
    if (!canManageArtistTasks(await getCurrentArtistWorkspaceRole(context))) {
      throw new ForbiddenError();
    }
    const { id, taskId } = await params;
    if (!UUID_PATTERN.test(id) || !UUID_PATTERN.test(taskId)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    const body = await request.json().catch(() => null);
    const parsed = parseTaskInput(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
    }

    const { data: project, error: projectError } = await getProjectInAccount(
      context.supabase,
      context.accountId,
      id
    );
    if (projectError) {
      return projectResourceFailure(
        projectError,
        'load task project failed',
        t('updateFailed')
      );
    }
    if (!project) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    if (project.archived_at) {
      return NextResponse.json(
        { error: t('projectArchived') },
        { status: 409 }
      );
    }
    delete parsed.value.project_id;

    const currentResult = await context.supabase
      .from('artist_tasks')
      .select('*')
      .eq('account_id', context.accountId)
      .eq('project_id', id)
      .eq('id', taskId)
      .is('archived_at', null)
      .maybeSingle();
    if (currentResult.error) {
      return projectResourceFailure(
        currentResult.error,
        'load task before update failed',
        t('updateFailed')
      );
    }
    if (!currentResult.data) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    const current = currentResult.data as Record<string, unknown>;

    const references = await validateTaskReferences(
      context.supabase,
      context.accountId,
      {
        projectId: id,
        milestoneId:
          parsed.value.milestone_id !== undefined
            ? parsed.value.milestone_id
            : ((current.milestone_id as string | null) ?? null),
        parentTaskId:
          parsed.value.parent_task_id !== undefined
            ? parsed.value.parent_task_id
            : ((current.parent_task_id as string | null) ?? null),
        assigneeUserId:
          parsed.value.assignee_user_id !== undefined
            ? parsed.value.assignee_user_id
            : ((current.assignee_user_id as string | null) ?? null),
        taskId,
      }
    );
    if (!references.ok) {
      if (references.kind === 'db_error') {
        return projectResourceFailure(
          references.error,
          references.context,
          t('updateFailed')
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
      return NextResponse.json(
        { error: t('invalid_input') },
        { status: 400 }
      );
    }

    const startAt =
      parsed.value.start_at !== undefined
        ? parsed.value.start_at
        : ((current.start_at as string | null) ?? null);
    const dueAt =
      parsed.value.due_at !== undefined
        ? parsed.value.due_at
        : ((current.due_at as string | null) ?? null);
    if (startAt && dueAt && Date.parse(dueAt) < Date.parse(startAt)) {
      return NextResponse.json({ error: t('invalid_input') }, { status: 400 });
    }

    const updates = {
      ...parsed.value,
      ...('status' in parsed.value
        ? {
            completed_at:
              parsed.value.status === 'completed'
                ? new Date().toISOString()
                : null,
          }
        : {}),
    };
    const entries = buildTaskActivityEntries(current, updates);
    if (entries.length === 0) entries.push({ action: 'updated', field: null });

    const { data, error } = await context.supabase
      .from('artist_tasks')
      .update(updates)
      .eq('account_id', context.accountId)
      .eq('project_id', id)
      .eq('id', taskId)
      .is('archived_at', null)
      .select('*')
      .maybeSingle();
    if (error) {
      const code = (error as { code?: string }).code;
      if (code === '23514' || code === '23503') {
        return NextResponse.json(
          { error: t('invalid_input') },
          { status: 400 }
        );
      }
      return projectResourceFailure(
        error,
        'update task failed',
        t('updateFailed')
      );
    }
    if (!data) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    await logTaskActivities(context.supabase, {
      accountId: context.accountId,
      taskId,
      actorUserId: context.userId,
      entries,
    });
    return NextResponse.json({ task: data });
  } catch (error) {
    return toErrorResponse(error);
  }
}
