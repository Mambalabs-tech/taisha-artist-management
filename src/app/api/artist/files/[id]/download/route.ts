import { NextResponse } from 'next/server';

import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account';
import { canViewArtistDocuments } from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import { documentResourceFailure } from '@/lib/artist-workspace/document-resource';
import { UUID_PATTERN } from '@/lib/artist-workspace/work-item-validation';
import { getT } from '@/lib/i18n/translate';

const t = getT('Files.api');
const SIGNED_URL_TTL_SECONDS = 60;
type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const context = await getCurrentAccount();
    const { id } = await params;
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    if (!canViewArtistDocuments(await getCurrentArtistWorkspaceRole(context))) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const { data: document, error } = await context.supabase
      .from('artist_documents')
      .select('storage_path, original_name')
      .eq('account_id', context.accountId)
      .eq('id', id)
      .maybeSingle();
    if (error) {
      return documentResourceFailure(
        error,
        'load document for download failed',
        t('downloadFailed')
      );
    }
    if (!document) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const { data, error: signError } = await context.supabase.storage
      .from('artist-documents')
      .createSignedUrl(document.storage_path, SIGNED_URL_TTL_SECONDS, {
        download: document.original_name,
      });
    if (signError || !data?.signedUrl) {
      return documentResourceFailure(
        signError ?? new Error('Storage returned no signed document URL'),
        'sign document download failed',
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
