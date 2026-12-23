import { NextResponse } from 'next/server';

import {
  ForbiddenError,
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import { canManageArtistTasks } from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import {
  parseMilestoneInput,
  UUID_PATTERN,
} from '@/lib/artist-workspace/work-item-validation';
import {
  getProjectVisibleToCurrentUser,
  getProjectInAccount,
  projectResourceFailure,
} from '@/lib/artist-workspace/project-resource';
import { getT } from '@/lib/i18n/translate';

const t = getT('Projects.api');
type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const context = await getCurrentAccount();
    const { id } = await params;
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    const { data: project, error: projectError } =
      await getProjectVisibleToCurrentUser(context.supabase, id);
    if (projectError) {
      return projectResourceFailure(
        projectError,
        'load milestone project failed',
        t('loadFailed')
      );
    }
    if (!project) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const { data, error } = await context.supabase
      .from('artist_milestones')
      .select('*')
      .eq('project_id', id)
      .order('due_date', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true });
    if (error) {
      return projectResourceFailure(
        error,
        'load milestones failed',
        t('loadFailed')
      );
    }
    return NextResponse.json({ milestones: data ?? [] });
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
    const body = await request.json().catch(() => null);
    const parsed = parseMilestoneInput(body, true);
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
        'load milestone project failed',
        t('saveFailed')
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

    const { data, error } = await context.supabase
      .from('artist_milestones')
      .insert({
        ...parsed.value,
        account_id: context.accountId,
        project_id: id,
        created_by_user_id: context.userId,
        completed_at:
          parsed.value.status === 'completed' ? new Date().toISOString() : null,
      })
      .select('*')
      .single();
    if (error || !data) {
      return projectResourceFailure(
        error,
        'create milestone failed',
        t('saveFailed')
      );
    }
    return NextResponse.json({ milestone: data }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
