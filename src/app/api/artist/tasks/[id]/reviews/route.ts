import { NextResponse } from 'next/server';

import {
  ForbiddenError,
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import { canManageArtistTasks } from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import {
  parseTaskReviewInput,
  UUID_PATTERN,
} from '@/lib/artist-workspace/work-item-validation';
import {
  loadTaskInAccount,
  logTaskActivities,
  taskResourceFailure,
} from '@/lib/artist-workspace/task-resource';
import { getT } from '@/lib/i18n/translate';

const t = getT('Tasks.api');

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const context = await getCurrentAccount();
    const { id } = await params;
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    const { data, error } = await context.supabase
      .from('artist_task_reviews')
      .select(
        'id, task_id, requested_by_user_id, reviewer_user_id, status, note, decision_note, decided_by_user_id, decided_at, created_at, updated_at'
      )
      .eq('account_id', context.accountId)
      .eq('task_id', id)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) {
      return taskResourceFailure(error, 'load reviews failed', t('loadFailed'));
    }
    return NextResponse.json({ reviews: data ?? [] });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const context = await getCurrentAccount();
    if (!canManageArtistTasks(await getCurrentArtistWorkspaceRole(context))) {
      throw new ForbiddenError();
    }
    const { id } = await params;
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    const taskResult = await loadTaskInAccount(
      context.supabase,
      context.accountId,
      id
    );
    if (taskResult.error) {
      return taskResourceFailure(
        taskResult.error,
        'load task for review failed',
        t('saveFailed')
      );
    }
    if (!taskResult.data) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    const task = taskResult.data as {
      id: string;
      status: string;
      archived_at: string | null;
    };
    if (task.archived_at) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const parsed = parseTaskReviewInput(
      await request.json().catch(() => null)
    );
    if (!parsed.ok) {
      return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
    }
    const { action, note } = parsed.value;

    if (parsed.value.reviewer_user_id) {
      const reviewer = await context.supabase
        .from('profiles')
        .select('user_id')
        .eq('account_id', context.accountId)
        .eq('user_id', parsed.value.reviewer_user_id)
        .maybeSingle();
      if (reviewer.error) {
        return taskResourceFailure(
          reviewer.error,
          'validate task reviewer failed',
          t('saveFailed')
        );
      }
      if (!reviewer.data) {
        return NextResponse.json({ error: t('invalid_input') }, { status: 400 });
      }
    }

    const reviewColumns =
      'id, task_id, requested_by_user_id, reviewer_user_id, status, note, decision_note, decided_by_user_id, decided_at, created_at, updated_at';
    let review: Record<string, unknown> | null = null;

    if (action === 'submit') {
      const { data, error } = await context.supabase
        .from('artist_task_reviews')
        .insert({
          account_id: context.accountId,
          task_id: id,
          requested_by_user_id: context.userId,
          reviewer_user_id: parsed.value.reviewer_user_id ?? null,
          status: 'pending',
          note: note ?? null,
        })
        .select(reviewColumns)
        .single();
      if (error || !data) {
        return taskResourceFailure(
          error ?? new Error('Review insert returned no row'),
          'submit task for review failed',
          t('saveFailed')
        );
      }
      review = data;

      const updated = await context.supabase
        .from('artist_tasks')
        .update({ status: 'under_review', completed_at: null })
        .eq('account_id', context.accountId)
        .eq('id', id)
        .select('*')
        .maybeSingle();
      if (updated.error || !updated.data) {
        return taskResourceFailure(
          updated.error ?? new Error('Task update returned no row'),
          'update task status after review submission failed',
          t('saveFailed')
        );
      }

      await logTaskActivities(context.supabase, {
        accountId: context.accountId,
        taskId: id,
        actorUserId: context.userId,
        entries: [
          {
            action: 'submitted_for_review',
            field: 'status',
            old_value: task.status,
            new_value: 'under_review',
            metadata: { review_id: data.id, reviewer_user_id: parsed.value.reviewer_user_id ?? null, note: note ?? null },
          },
        ],
      });
      return NextResponse.json({ task: updated.data, review });
    }

    const decidedStatus =
      action === 'approve' ? 'approved' : 'revision_requested';
    const taskStatus = action === 'approve' ? 'completed' : 'in_progress';
    const decidedAt = new Date().toISOString();

    const pending = await context.supabase
      .from('artist_task_reviews')
      .select('id')
      .eq('account_id', context.accountId)
      .eq('task_id', id)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (pending.error) {
      return taskResourceFailure(
        pending.error,
        'load pending task review failed',
        t('saveFailed')
      );
    }

    if (pending.data) {
      const updatedReview = await context.supabase
        .from('artist_task_reviews')
        .update({
          status: decidedStatus,
          decision_note: note ?? null,
          decided_by_user_id: context.userId,
          decided_at: decidedAt,
        })
        .eq('account_id', context.accountId)
        .eq('id', pending.data.id)
        .select(reviewColumns)
        .single();
      if (updatedReview.error || !updatedReview.data) {
        return taskResourceFailure(
          updatedReview.error ?? new Error('Review update returned no row'),
          'decide task review failed',
          t('saveFailed')
        );
      }
      review = updatedReview.data;
    } else {
      const insertedReview = await context.supabase
        .from('artist_task_reviews')
        .insert({
          account_id: context.accountId,
          task_id: id,
          requested_by_user_id: context.userId,
          reviewer_user_id: context.userId,
          status: decidedStatus,
          note: null,
          decision_note: note ?? null,
          decided_by_user_id: context.userId,
          decided_at: decidedAt,
        })
        .select(reviewColumns)
        .single();
      if (insertedReview.error || !insertedReview.data) {
        return taskResourceFailure(
          insertedReview.error ?? new Error('Review insert returned no row'),
          'record task review decision failed',
          t('saveFailed')
        );
      }
      review = insertedReview.data;
    }

    const updatedTask = await context.supabase
      .from('artist_tasks')
      .update({
        status: taskStatus,
        completed_at: action === 'approve' ? decidedAt : null,
      })
      .eq('account_id', context.accountId)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (updatedTask.error || !updatedTask.data) {
      return taskResourceFailure(
        updatedTask.error ?? new Error('Task update returned no row'),
        'update task status after review decision failed',
        t('saveFailed')
      );
    }

    await logTaskActivities(context.supabase, {
      accountId: context.accountId,
      taskId: id,
      actorUserId: context.userId,
      entries: [
        {
          action: action === 'approve' ? 'approved' : 'revision_requested',
          field: 'status',
          old_value: task.status,
          new_value: taskStatus,
          metadata: {
            review_id: review?.id ?? null,
            note: note ?? null,
          },
        },
      ],
    });

    return NextResponse.json({ task: updatedTask.data, review });
  } catch (error) {
    return toErrorResponse(error);
  }
}
