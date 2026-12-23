import { NextResponse } from 'next/server';

import {
  ForbiddenError,
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import { canManageArtistProjects } from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import { projectResourceFailure } from '@/lib/artist-workspace/project-resource';
import { UUID_PATTERN } from '@/lib/artist-workspace/work-item-validation';
import { getT } from '@/lib/i18n/translate';

const t = getT('Projects.shares.api');
type RouteContext = {
  params: Promise<{ id: string; shareId: string }>;
};

export async function DELETE(_request: Request, { params }: RouteContext) {
  try {
    const context = await getCurrentAccount();
    if (
      !canManageArtistProjects(await getCurrentArtistWorkspaceRole(context))
    ) {
      throw new ForbiddenError();
    }

    const { id, shareId } = await params;
    if (!UUID_PATTERN.test(id) || !UUID_PATTERN.test(shareId)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const { data, error } = await context.supabase
      .from('artist_project_shares')
      .update({ revoked_at: new Date().toISOString() })
      .eq('account_id', context.accountId)
      .eq('project_id', id)
      .eq('id', shareId)
      .is('revoked_at', null)
      .select('id')
      .maybeSingle();

    if (error) {
      return projectResourceFailure(
        error,
        'revoke project share failed',
        t('revokeFailed'),
      );
    }
    if (!data) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}
