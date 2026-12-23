import { NextResponse } from 'next/server';

import {
  ForbiddenError,
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import { generateInviteToken, inviteExpiresAt } from '@/lib/auth/invitations';
import { canManageArtistProjects } from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import {
  getProjectInAccount,
  projectResourceFailure,
} from '@/lib/artist-workspace/project-resource';
import { parseProjectShareInput } from '@/lib/artist-workspace/share-validation';
import { UUID_PATTERN } from '@/lib/artist-workspace/work-item-validation';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { getT } from '@/lib/i18n/translate';

const t = getT('Projects.shares.api');
type RouteContext = { params: Promise<{ id: string }> };

async function getManagerContext() {
  const context = await getCurrentAccount();
  const role = await getCurrentArtistWorkspaceRole(context);
  if (!canManageArtistProjects(role)) throw new ForbiddenError();
  return context;
}

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const context = await getManagerContext();
    const { id } = await params;
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const { data: project, error: projectError } = await getProjectInAccount(
      context.supabase,
      context.accountId,
      id
    );
    if (projectError) {
      return projectResourceFailure(
        projectError,
        'load project for shares failed',
        t('loadFailed')
      );
    }
    if (!project) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const { data, error } = await context.supabase
      .from('artist_project_shares')
      .select('id, label, created_at, expires_at, accepted_at, revoked_at')
      .eq('account_id', context.accountId)
      .eq('project_id', id)
      .order('created_at', { ascending: false });
    if (error) {
      return projectResourceFailure(
        error,
        'load project shares failed',
        t('loadFailed')
      );
    }

    return NextResponse.json({ shares: data ?? [] });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request, { params }: RouteContext) {
  try {
    const context = await getManagerContext();
    const limit = checkRateLimit(
      `artist:projectShare:${context.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    const parsed = parseProjectShareInput(
      await request.json().catch(() => null)
    );
    if (!parsed.ok) {
      return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
    }

    const { data: project, error: projectError } = await getProjectInAccount(
      context.supabase,
      context.accountId,
      id
    );
    if (projectError) {
      return projectResourceFailure(
        projectError,
        'load project before sharing failed',
        t('createFailed')
      );
    }
    if (!project) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    if (project.archived_at) {
      return NextResponse.json(
        { error: t('projectArchived') },
        { status: 409 }
      );
    }

    const { token, hash } = generateInviteToken();
    const { data, error } = await context.supabase
      .from('artist_project_shares')
      .insert({
        account_id: context.accountId,
        project_id: id,
        token_hash: hash,
        label: parsed.value.label,
        created_by_user_id: context.userId,
        expires_at: inviteExpiresAt(7).toISOString(),
      })
      .select('id, label, expires_at, created_at')
      .single();

    if (error || !data) {
      return projectResourceFailure(
        error ?? new Error('Project share insert returned no row'),
        'create project share failed',
        t('createFailed')
      );
    }

    return NextResponse.json(
      { share: data, invitePath: `/collaborate/${token}` },
      { status: 201 }
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
