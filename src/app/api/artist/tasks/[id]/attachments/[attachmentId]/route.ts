import { NextResponse } from 'next/server';

import {
  ForbiddenError,
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import { canManageArtistTasks } from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import { UUID_PATTERN } from '@/lib/artist-workspace/work-item-validation';
import {
  logTaskActivities,
  taskResourceFailure,
} from '@/lib/artist-workspace/task-resource';
import { getT } from '@/lib/i18n/translate';

const t = getT('Tasks.api');
const ATTACHMENT_BUCKET = 'task-attachments';

type RouteContext = {
  params: Promise<{ id: string; attachmentId: string }>;
};

export async function DELETE(_request: Request, { params }: RouteContext) {
  try {
    const context = await getCurrentAccount();
    if (!canManageArtistTasks(await getCurrentArtistWorkspaceRole(context))) {
      throw new ForbiddenError();
    }
    const { id, attachmentId } = await params;
    if (!UUID_PATTERN.test(id) || !UUID_PATTERN.test(attachmentId)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const { data: attachment, error: loadError } = await context.supabase
      .from('artist_task_attachments')
      .select('id, task_id, original_name, storage_path')
      .eq('account_id', context.accountId)
      .eq('task_id', id)
      .eq('id', attachmentId)
      .maybeSingle();
    if (loadError) {
      return taskResourceFailure(
        loadError,
        'load attachment for deletion failed',
        t('updateFailed')
      );
    }
    if (!attachment) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const { error: storageError } = await context.supabase.storage
      .from(ATTACHMENT_BUCKET)
      .remove([attachment.storage_path]);
    if (storageError) {
      return taskResourceFailure(
        storageError,
        'delete task attachment object failed',
        t('updateFailed')
      );
    }

    const { data, error } = await context.supabase
      .from('artist_task_attachments')
      .delete()
      .eq('account_id', context.accountId)
      .eq('task_id', id)
      .eq('id', attachmentId)
      .select('id')
      .maybeSingle();
    if (error) {
      return taskResourceFailure(
        error,
        'delete attachment metadata failed after removing object',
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
          action: 'attachment_removed',
          field: 'attachment',
          old_value: attachment.original_name,
        },
      ],
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}
