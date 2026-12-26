import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';

import { isPostgrestTableMissing } from './database-errors';
import { getT } from '@/lib/i18n/translate';

const t = getT('Tasks.api');

export function taskResourceFailure(
  error: unknown,
  context: string,
  fallback: string
) {
  console.error(`[artist tasks] ${context}:`, error);
  const missingTable = isPostgrestTableMissing(error);
  return NextResponse.json(
    { error: missingTable ? t('schemaUnavailable') : fallback },
    { status: missingTable ? 503 : 500 }
  );
}

export interface TaskActivityEntry {
  action: string;
  field?: string | null;
  old_value?: unknown;
  new_value?: unknown;
  metadata?: Record<string, unknown>;
}

function activityValue(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') return value.slice(0, 1000);
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  try {
    return JSON.stringify(value).slice(0, 1000);
  } catch {
    return null;
  }
}

const FIELD_ACTIONS: Record<string, string> = {
  title: 'updated',
  description: 'updated',
  status: 'status_changed',
  priority: 'priority_changed',
  project_id: 'project_changed',
  milestone_id: 'updated',
  parent_task_id: 'updated',
  start_at: 'start_date_changed',
  due_at: 'due_date_changed',
  estimate_minutes: 'estimate_changed',
};

function valuesDiffer(field: string, before: unknown, after: unknown) {
  if (
    (field === 'start_at' || field === 'due_at') &&
    typeof before === 'string' &&
    typeof after === 'string'
  ) {
    return Date.parse(before) !== Date.parse(after);
  }
  return before !== after;
}

export function buildTaskActivityEntries(
  current: Record<string, unknown>,
  updates: Record<string, unknown>
): TaskActivityEntry[] {
  const entries: TaskActivityEntry[] = [];
  for (const [field, nextValue] of Object.entries(updates)) {
    if (field === 'completed_at') continue;
    const previousValue = current[field] ?? null;
    const normalizedNext = nextValue ?? null;
    if (!valuesDiffer(field, previousValue, normalizedNext)) continue;
    if (field === 'assignee_user_id') {
      entries.push({
        action:
          previousValue && normalizedNext
            ? 'reassigned'
            : normalizedNext
              ? 'assigned'
              : 'unassigned',
        field,
        old_value: previousValue,
        new_value: normalizedNext,
      });
      continue;
    }
    entries.push({
      action: FIELD_ACTIONS[field] ?? 'updated',
      field,
      old_value: previousValue,
      new_value: normalizedNext,
    });
  }
  return entries;
}

export async function logTaskActivities(
  supabase: SupabaseClient,
  params: {
    accountId: string;
    taskId: string;
    actorUserId: string | null;
    entries: TaskActivityEntry[];
  }
) {
  if (params.entries.length === 0) return;
  const rows = params.entries.map((entry) => ({
    account_id: params.accountId,
    task_id: params.taskId,
    actor_user_id: params.actorUserId,
    action: entry.action.slice(0, 80),
    field: entry.field ?? null,
    old_value: activityValue(entry.old_value),
    new_value: activityValue(entry.new_value),
    metadata: entry.metadata ?? {},
  }));
  const { error } = await supabase
    .from('artist_task_activities')
    .insert(rows);
  if (error) {
    console.error('[artist tasks] write activity failed:', error);
  }
}

export type TaskReferenceCheck =
  | { ok: true }
  | { ok: false; kind: 'db_error'; error: unknown; context: string }
  | {
      ok: false;
      kind: 'invalid';
      code:
        | 'project_not_found'
        | 'project_archived'
        | 'invalid_reference';
    };

export async function validateTaskReferences(
  supabase: SupabaseClient,
  accountId: string,
  params: {
    projectId: string;
    milestoneId?: string | null;
    parentTaskId?: string | null;
    assigneeUserId?: string | null;
    taskId?: string;
  }
): Promise<TaskReferenceCheck> {
  const project = await supabase
    .from('artist_projects')
    .select('id, archived_at')
    .eq('account_id', accountId)
    .eq('id', params.projectId)
    .maybeSingle();
  if (project.error) {
    return {
      ok: false,
      kind: 'db_error',
      error: project.error,
      context: 'validate task project failed',
    };
  }
  if (!project.data) {
    return { ok: false, kind: 'invalid', code: 'project_not_found' };
  }
  if (project.data.archived_at) {
    return { ok: false, kind: 'invalid', code: 'project_archived' };
  }

  if (params.milestoneId) {
    const milestone = await supabase
      .from('artist_milestones')
      .select('id')
      .eq('account_id', accountId)
      .eq('project_id', params.projectId)
      .eq('id', params.milestoneId)
      .maybeSingle();
    if (milestone.error) {
      return {
        ok: false,
        kind: 'db_error',
        error: milestone.error,
        context: 'validate task milestone failed',
      };
    }
    if (!milestone.data) {
      return { ok: false, kind: 'invalid', code: 'invalid_reference' };
    }
  }

  if (params.parentTaskId) {
    if (params.parentTaskId === params.taskId) {
      return { ok: false, kind: 'invalid', code: 'invalid_reference' };
    }
    const parent = await supabase
      .from('artist_tasks')
      .select('id, project_id, archived_at')
      .eq('account_id', accountId)
      .eq('id', params.parentTaskId)
      .maybeSingle();
    if (parent.error) {
      return {
        ok: false,
        kind: 'db_error',
        error: parent.error,
        context: 'validate parent task failed',
      };
    }
    if (
      !parent.data ||
      parent.data.archived_at ||
      parent.data.project_id !== params.projectId
    ) {
      return { ok: false, kind: 'invalid', code: 'invalid_reference' };
    }
  }

  if (params.assigneeUserId) {
    const assignee = await supabase
      .from('profiles')
      .select('user_id')
      .eq('account_id', accountId)
      .eq('user_id', params.assigneeUserId)
      .maybeSingle();
    if (assignee.error) {
      return {
        ok: false,
        kind: 'db_error',
        error: assignee.error,
        context: 'validate task assignee failed',
      };
    }
    if (!assignee.data) {
      return { ok: false, kind: 'invalid', code: 'invalid_reference' };
    }
  }

  return { ok: true };
}

export async function loadTaskInAccount(
  supabase: SupabaseClient,
  accountId: string,
  taskId: string
) {
  return supabase
    .from('artist_tasks')
    .select('*')
    .eq('account_id', accountId)
    .eq('id', taskId)
    .maybeSingle();
}

export async function loadTaskDetail(
  supabase: SupabaseClient,
  accountId: string,
  taskId: string
) {
  const taskResult = await loadTaskInAccount(supabase, accountId, taskId);
  if (taskResult.error || !taskResult.data) return taskResult;

  const task = taskResult.data as Record<string, unknown>;
  const [project, comments, attachments, activities, reviews, subtasks] =
    await Promise.all([
      supabase
        .from('artist_projects')
        .select('id, title, status, target_date, manager_user_id, archived_at')
        .eq('account_id', accountId)
        .eq('id', task.project_id as string)
        .maybeSingle(),
      supabase
        .from('artist_task_comments')
        .select('id, task_id, author_user_id, body, created_at, updated_at')
        .eq('account_id', accountId)
        .eq('task_id', taskId)
        .order('created_at', { ascending: true })
        .limit(200),
      supabase
        .from('artist_task_attachments')
        .select(
          'id, task_id, original_name, content_type, file_size, uploaded_by_user_id, created_at'
        )
        .eq('account_id', accountId)
        .eq('task_id', taskId)
        .order('created_at', { ascending: true }),
      supabase
        .from('artist_task_activities')
        .select(
          'id, task_id, actor_user_id, action, field, old_value, new_value, metadata, created_at'
        )
        .eq('account_id', accountId)
        .eq('task_id', taskId)
        .order('created_at', { ascending: false })
        .limit(200),
      supabase
        .from('artist_task_reviews')
        .select(
          'id, task_id, requested_by_user_id, reviewer_user_id, status, note, decision_note, decided_by_user_id, decided_at, created_at, updated_at'
        )
        .eq('account_id', accountId)
        .eq('task_id', taskId)
        .order('created_at', { ascending: false })
        .limit(100),
      supabase
        .from('artist_tasks')
        .select('*')
        .eq('account_id', accountId)
        .eq('parent_task_id', taskId)
        .is('archived_at', null)
        .order('created_at', { ascending: true }),
    ]);

  const failed = [comments, attachments, activities, reviews, subtasks].find(
    (result) => result.error
  );
  if (failed?.error) {
    return { data: null, error: failed.error };
  }

  return {
    data: {
      task: taskResult.data,
      project: project.error ? null : project.data,
      comments: comments.data ?? [],
      attachments: attachments.data ?? [],
      activities: activities.data ?? [],
      reviews: reviews.data ?? [],
      subtasks: subtasks.data ?? [],
    },
    error: null,
  };
}
