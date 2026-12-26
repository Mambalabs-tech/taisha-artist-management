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
  artistTaskAttachmentStoragePath,
  parseTaskAttachmentUpload,
} from '@/lib/artist-workspace/document-validation';
import {
  loadTaskInAccount,
  logTaskActivities,
  taskResourceFailure,
} from '@/lib/artist-workspace/task-resource';
import { getT } from '@/lib/i18n/translate';

const t = getT('Tasks.api');
const ATTACHMENT_BUCKET = 'task-attachments';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const context = await getCurrentAccount();
    const { id } = await params;
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    const { data, error } = await context.supabase
      .from('artist_task_attachments')
      .select(
        'id, task_id, original_name, content_type, file_size, uploaded_by_user_id, created_at'
      )
      .eq('account_id', context.accountId)
      .eq('task_id', id)
      .order('created_at', { ascending: true });
    if (error) {
      return taskResourceFailure(error, 'load attachments failed', t('loadFailed'));
    }
    return NextResponse.json({ attachments: data ?? [] });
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
      return taskResourceFailure(
        task.error,
        'load task for attachment failed',
        t('saveFailed')
      );
    }
    if (!task.data) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const form = await request.formData().catch(() => null);
    const candidate = form?.get('file');
    if (!(candidate instanceof File)) {
      return NextResponse.json({ error: t('fileRequired') }, { status: 400 });
    }
    const parsed = parseTaskAttachmentUpload({
      fileName: candidate.name,
      contentType: candidate.type,
      fileSize: candidate.size,
    });
    if (!parsed.ok) {
      return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
    }

    const storagePath = artistTaskAttachmentStoragePath(
      context.accountId,
      crypto.randomUUID(),
      parsed.value.original_name
    );
    const { error: uploadError } = await context.supabase.storage
      .from(ATTACHMENT_BUCKET)
      .upload(storagePath, Buffer.from(await candidate.arrayBuffer()), {
        cacheControl: '0',
        contentType: parsed.value.content_type,
        upsert: false,
      });
    if (uploadError) {
      return taskResourceFailure(
        uploadError,
        'upload task attachment object failed',
        t('saveFailed')
      );
    }

    const { data, error } = await context.supabase
      .from('artist_task_attachments')
      .insert({
        account_id: context.accountId,
        task_id: id,
        original_name: parsed.value.original_name,
        content_type: parsed.value.content_type,
        file_size: parsed.value.file_size,
        storage_path: storagePath,
        uploaded_by_user_id: context.userId,
      })
      .select(
        'id, task_id, original_name, content_type, file_size, uploaded_by_user_id, created_at'
      )
      .single();

    if (error || !data) {
      const { error: cleanupError } = await context.supabase.storage
        .from(ATTACHMENT_BUCKET)
        .remove([storagePath]);
      if (cleanupError) {
        console.error(
          '[artist tasks] failed to remove staged attachment after metadata insert failure:',
          cleanupError
        );
      }
      return taskResourceFailure(
        error ?? new Error('Attachment metadata insert returned no row'),
        'create attachment metadata failed',
        t('saveFailed')
      );
    }

    await logTaskActivities(context.supabase, {
      accountId: context.accountId,
      taskId: id,
      actorUserId: context.userId,
      entries: [
        {
          action: 'attachment_added',
          field: 'attachment',
          new_value: data.original_name,
          metadata: { attachment_id: data.id },
        },
      ],
    });

    return NextResponse.json({ attachment: data }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
