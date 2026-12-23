import { NextResponse } from 'next/server';

import {
  ForbiddenError,
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import {
  canManageArtistTasks,
} from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import { documentResourceFailure } from '@/lib/artist-workspace/document-resource';
import { UUID_PATTERN } from '@/lib/artist-workspace/work-item-validation';
import { getT } from '@/lib/i18n/translate';

const t = getT('Files.api');
const DOCUMENT_BUCKET = 'artist-documents';
type RouteContext = { params: Promise<{ id: string }> };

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

    const { data: document, error: loadError } = await context.supabase
      .from('artist_documents')
      .select('id, storage_path')
      .eq('account_id', context.accountId)
      .eq('id', id)
      .maybeSingle();
    if (loadError) {
      return documentResourceFailure(
        loadError,
        'load document for deletion failed',
        t('deleteFailed')
      );
    }
    if (!document) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const { error: storageError } = await context.supabase.storage
      .from(DOCUMENT_BUCKET)
      .remove([document.storage_path]);
    if (storageError) {
      return documentResourceFailure(
        storageError,
        'delete document object failed',
        t('deleteFailed')
      );
    }

    const { data, error } = await context.supabase
      .from('artist_documents')
      .delete()
      .eq('account_id', context.accountId)
      .eq('id', id)
      .select('id')
      .maybeSingle();
    if (error) {
      return documentResourceFailure(
        error,
        'delete document metadata failed after removing object',
        t('deleteFailed')
      );
    }
    if (!data) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}
