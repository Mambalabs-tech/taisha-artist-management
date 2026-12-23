import { NextResponse } from 'next/server';

import {
  ForbiddenError,
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import { canManageArtistTasks } from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import {
  parseTaskInput,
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
        'load task project failed',
        t('loadFailed')
      );
    }
    if (!project) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const { data, error } = await context.supabase
      .from('artist_tasks')
      .select('*')
      .eq('project_id', id)
      .is('archived_at', null)
      .order('due_at', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true });
    if (error) {
      return projectResourceFailure(
        error,
        'load tasks failed',
        t('loadFailed')
      );
    }
    return NextResponse.json({ tasks: data ?? [] });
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
    const parsed = parseTaskInput(body, true);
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
        'load task project failed',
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
    if (parsed.value.milestone_id) {
      const { data: milestone, error } = await context.supabase
        .from('artist_milestones')
        .select('id')
        .eq('account_id', context.accountId)
        .eq('project_id', id)
        .eq('id', parsed.value.milestone_id)
        .maybeSingle();
      if (error) {
        return projectResourceFailure(
          error,
          'validate task milestone failed',
          t('saveFailed')
        );
      }
      if (!milestone) {
        return NextResponse.json(
          { error: t('invalid_input') },
          { status: 400 }
        );
      }
    }

    const { data, error } = await context.supabase
      .from('artist_tasks')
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
        'create task failed',
        t('saveFailed')
      );
    }
    return NextResponse.json({ task: data }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
