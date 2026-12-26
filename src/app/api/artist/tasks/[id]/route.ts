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
  type TaskInput,
} from '@/lib/artist-workspace/work-item-validation';
import {
  buildTaskActivityEntries,
  loadTaskDetail,
  loadTaskInAccount,
  logTaskActivities,
  taskResourceFailure,
  validateTaskReferences,
} from '@/lib/artist-workspace/task-resource';
import { getT } from '@/lib/i18n/translate';

const t = getT('Tasks.api');

type RouteContext = { params: Promise<{ id: string }> };

function isArchiveBody(body: unknown): body is { archive: boolean } {
  return (
    typeof body === 'object' &&
    body !== null &&
    !Array.isArray(body) &&
    Object.keys(body).length === 1 &&
    'archive' in body &&
    typeof (body as { archive?: unknown }).archive === 'boolean'
  );
}

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const context = await getCurrentAccount();
    const { id } = await params;
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    const result = await loadTaskDetail(context.supabase, context.accountId, id);
    if (result.error) {
      return taskResourceFailure(
        result.error,
        'load task detail failed',
        t('loadFailed')
      );
    }
    if (!result.data) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    return NextResponse.json(result.data);
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const context = await getCurrentAccount();
    if (!canManageArtistTasks(await getCurrentArtistWorkspaceRole(context))) {
      throw new ForbiddenError();
    }
    const { id } = await params;
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    const loaded = await loadTaskInAccount(
      context.supabase,
      context.accountId,
      id
    );
    if (loaded.error) {
      return taskResourceFailure(
        loaded.error,
        'load task before update failed',
        t('updateFailed')
      );
    }
    if (!loaded.data) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    const current = loaded.data as Record<string, unknown> & {
      id: string;
      archived_at: string | null;
    };

    if (isArchiveBody(body)) {
      const { data, error } = await context.supabase
        .from('artist_tasks')
        .update({
          archived_at: body.archive ? new Date().toISOString() : null,
        })
        .eq('account_id', context.accountId)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      if (error) {
        return taskResourceFailure(
          error,
          'archive task failed',
          t('updateFailed')
        );
      }
      if (!data) {
        return NextResponse.json({ error: t('notFound') }, { status: 404 });
      }
      await logTaskActivities(context.supabase, {
        accountId: context.accountId,
        taskId: id,
        actorUserId: context.userId,
        entries: [
          {
            action: body.archive ? 'archived' : 'restored',
            field: 'archived_at',
            old_value: current.archived_at,
            new_value: data.archived_at,
          },
        ],
      });
      return NextResponse.json({ task: data });
    }

    if (current.archived_at) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const parsed = parseTaskInput(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
    }
    const input: TaskInput = parsed.value;

    if ('project_id' in input && input.project_id === null) {
      return NextResponse.json({ error: t('invalid_input') }, { status: 400 });
    }
    const projectChanged =
      typeof input.project_id === 'string' &&
      input.project_id !== current.project_id;
    const targetProjectId =
      typeof input.project_id === 'string'
        ? input.project_id
        : (current.project_id as string);

    if (projectChanged) {
      if (typeof current.parent_task_id === 'string' && current.parent_task_id) {
        return NextResponse.json(
          { error: t('invalid_input') },
          { status: 400 }
        );
      }
      if (input.parent_task_id) {
        return NextResponse.json(
          { error: t('invalid_input') },
          { status: 400 }
        );
      }
      const children = await context.supabase
        .from('artist_tasks')
        .select('id')
        .eq('account_id', context.accountId)
        .eq('parent_task_id', id)
        .limit(1);
      if (children.error) {
        return taskResourceFailure(
          children.error,
          'check task subtasks before moving failed',
          t('updateFailed')
        );
      }
      if ((children.data ?? []).length > 0) {
        return NextResponse.json(
          { error: t('invalid_input') },
          { status: 400 }
        );
      }
    }

    const updates: Record<string, unknown> = { ...(input as Record<string, unknown>) };
    if (projectChanged && updates.milestone_id === undefined) {
      updates.milestone_id = null;
    }

    const milestoneId =
      updates.milestone_id !== undefined
        ? (updates.milestone_id as string | null)
        : ((current.milestone_id as string | null) ?? null);
    const parentTaskId =
      updates.parent_task_id !== undefined
        ? (updates.parent_task_id as string | null)
        : ((current.parent_task_id as string | null) ?? null);
    const assigneeUserId =
      updates.assignee_user_id !== undefined
        ? (updates.assignee_user_id as string | null)
        : ((current.assignee_user_id as string | null) ?? null);

    const references = await validateTaskReferences(
      context.supabase,
      context.accountId,
      {
        projectId: targetProjectId,
        milestoneId: projectChanged ? (updates.milestone_id as string | null) : milestoneId,
        parentTaskId: projectChanged ? null : parentTaskId,
        assigneeUserId,
        taskId: id,
      }
    );
    if (!references.ok) {
      if (references.kind === 'db_error') {
        return taskResourceFailure(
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
      return NextResponse.json({ error: t('invalid_input') }, { status: 400 });
    }

    const startAt =
      updates.start_at !== undefined
        ? (updates.start_at as string | null)
        : ((current.start_at as string | null) ?? null);
    const dueAt =
      updates.due_at !== undefined
        ? (updates.due_at as string | null)
        : ((current.due_at as string | null) ?? null);
    if (startAt && dueAt && Date.parse(dueAt) < Date.parse(startAt)) {
      return NextResponse.json({ error: t('invalid_input') }, { status: 400 });
    }

    if (typeof updates.status === 'string') {
      updates.completed_at =
        updates.status === 'completed' ? new Date().toISOString() : null;
    }

    const entries = buildTaskActivityEntries(current, updates);
    if (entries.length === 0) {
      entries.push({ action: 'updated', field: null });
    }

    const { data, error } = await context.supabase
      .from('artist_tasks')
      .update(updates)
      .eq('account_id', context.accountId)
      .eq('id', id)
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
      return taskResourceFailure(error, 'update task failed', t('updateFailed'));
    }
    if (!data) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    await logTaskActivities(context.supabase, {
      accountId: context.accountId,
      taskId: id,
      actorUserId: context.userId,
      entries,
    });

    return NextResponse.json({ task: data });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  try {
    const context = await getCurrentAccount();
    if (!canManageArtistTasks(await getCurrentArtistWorkspaceRole(context))) {
      throw new ForbiddenError();
    }
    const { id } = await params;
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    const loaded = await loadTaskInAccount(
      context.supabase,
      context.accountId,
      id
    );
    if (loaded.error) {
      return taskResourceFailure(
        loaded.error,
        'load task for archive failed',
        t('updateFailed')
      );
    }
    if (!loaded.data) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    if (loaded.data.archived_at) {
      return NextResponse.json({ task: loaded.data, archived: true });
    }
    const { data, error } = await context.supabase
      .from('artist_tasks')
      .update({ archived_at: new Date().toISOString() })
      .eq('account_id', context.accountId)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) {
      return taskResourceFailure(error, 'archive task failed', t('updateFailed'));
    }
    if (!data) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    await logTaskActivities(context.supabase, {
      accountId: context.accountId,
      taskId: id,
      actorUserId: context.userId,
      entries: [{ action: 'archived', field: 'archived_at', new_value: data.archived_at }],
    });
    return NextResponse.json({ task: data, archived: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}
