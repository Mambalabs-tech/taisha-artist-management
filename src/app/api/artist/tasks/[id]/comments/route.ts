import { NextResponse } from 'next/server';

import {
  ForbiddenError,
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import { canManageArtistTasks } from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import {
  parseTaskCommentInput,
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
      .from('artist_task_comments')
      .select('id, task_id, author_user_id, body, created_at, updated_at')
      .eq('account_id', context.accountId)
      .eq('task_id', id)
      .order('created_at', { ascending: true })
      .limit(200);
    if (error) {
      return taskResourceFailure(error, 'load comments failed', t('loadFailed'));
    }
    return NextResponse.json({ comments: data ?? [] });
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
    const task = await loadTaskInAccount(
      context.supabase,
      context.accountId,
      id
    );
    if (task.error) {
      return taskResourceFailure(task.error, 'load task for comment failed', t('saveFailed'));
    }
    if (!task.data) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    const parsed = parseTaskCommentInput(await request.json().catch(() => null));
    if (!parsed.ok) {
      return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
    }

    const { data, error } = await context.supabase
      .from('artist_task_comments')
      .insert({
        account_id: context.accountId,
        task_id: id,
        author_user_id: context.userId,
        body: parsed.value.body,
      })
      .select('id, task_id, author_user_id, body, created_at, updated_at')
      .single();
    if (error || !data) {
      return taskResourceFailure(
        error ?? new Error('Comment insert returned no row'),
        'create comment failed',
        t('saveFailed')
      );
    }

    await logTaskActivities(context.supabase, {
      accountId: context.accountId,
      taskId: id,
      actorUserId: context.userId,
      entries: [
        {
          action: 'commented',
          field: 'comment',
          new_value: parsed.value.body,
          metadata: { comment_id: data.id },
        },
      ],
    });

    return NextResponse.json({ comment: data }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
