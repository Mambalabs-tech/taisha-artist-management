import { NextResponse } from 'next/server';

import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account';
import { UUID_PATTERN } from '@/lib/artist-workspace/work-item-validation';
import { taskResourceFailure } from '@/lib/artist-workspace/task-resource';
import { getT } from '@/lib/i18n/translate';

const t = getT('Tasks.api');
const SIGNED_URL_TTL_SECONDS = 60;
const ATTACHMENT_BUCKET = 'task-attachments';

type RouteContext = {
  params: Promise<{ id: string; attachmentId: string }>;
};

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const context = await getCurrentAccount();
    const { id, attachmentId } = await params;
    if (!UUID_PATTERN.test(id) || !UUID_PATTERN.test(attachmentId)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const { data: attachment, error } = await context.supabase
      .from('artist_task_attachments')
      .select('storage_path, original_name')
      .eq('account_id', context.accountId)
      .eq('task_id', id)
      .eq('id', attachmentId)
      .maybeSingle();
    if (error) {
      return taskResourceFailure(
        error,
        'load attachment for download failed',
        t('downloadFailed')
      );
    }
    if (!attachment) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const { data, error: signError } = await context.supabase.storage
      .from(ATTACHMENT_BUCKET)
      .createSignedUrl(attachment.storage_path, SIGNED_URL_TTL_SECONDS, {
        download: attachment.original_name,
      });
    if (signError || !data?.signedUrl) {
      return taskResourceFailure(
        signError ?? new Error('Storage returned no signed attachment URL'),
        'sign task attachment download failed',
        t('downloadFailed')
      );
    }

    const response = NextResponse.redirect(data.signedUrl, 302);
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    return response;
  } catch (error) {
    return toErrorResponse(error);
  }
}
