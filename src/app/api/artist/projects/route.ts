import { NextResponse } from 'next/server';

import {
  ForbiddenError,
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import {
  canManageArtistProjects,
} from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import { parseProjectInput } from '@/lib/artist-workspace/project-validation';
import { isPostgrestTableMissing } from '@/lib/artist-workspace/database-errors';
import { projectResourceFailure } from '@/lib/artist-workspace/project-resource';
import { getT } from '@/lib/i18n/translate';

const t = getT('Projects.api');

export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await getCurrentAccount();
    const showArchived =
      new URL(request.url).searchParams.get('archived') === 'true';
    let query = supabase
      .from('artist_projects')
      .select('*')
      .order('updated_at', { ascending: false });
    query = showArchived
      ? query.not('archived_at', 'is', null)
      : query.is('archived_at', null);
    const { data, error } = await query;

    if (error) {
      console.error('[artist projects] load failed:', error);
      return NextResponse.json(
        {
          error: isPostgrestTableMissing(error)
            ? t('schemaUnavailable')
            : t('loadFailed'),
        },
        { status: isPostgrestTableMissing(error) ? 503 : 500 }
      );
    }

    return NextResponse.json({
      projects: (data ?? []).map((project) => ({
        ...project,
        shared_access: project.account_id !== accountId,
      })),
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const context = await getCurrentAccount();
    if (!canManageArtistProjects(await getCurrentArtistWorkspaceRole(context))) {
      throw new ForbiddenError();
    }

    const body = await request.json().catch(() => null);
    const parsed = parseProjectInput(body, true);
    if (!parsed.ok) {
      return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
    }

    const { data, error } = await context.supabase
      .from('artist_projects')
      .insert({
        ...parsed.value,
        account_id: context.accountId,
        created_by_user_id: context.userId,
      })
      .select('*')
      .single();

    if (error || !data) {
      return projectResourceFailure(error, 'create failed', t('saveFailed'));
    }

    return NextResponse.json({ project: data }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
