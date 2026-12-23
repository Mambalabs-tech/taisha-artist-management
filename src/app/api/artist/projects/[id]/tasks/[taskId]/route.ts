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
  getProjectInAccount,
  projectResourceFailure,
} from '@/lib/artist-workspace/project-resource';
import { getT } from '@/lib/i18n/translate';

const t = getT('Projects.api');
type RouteContext = { params: Promise<{ id: string; taskId: string }> };

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const context = await getCurrentAccount();
    if (!canManageArtistTasks(await getCurrentArtistWorkspaceRole(context))) {
      throw new ForbiddenError();
    }
    const { id, taskId } = await params;
    if (!UUID_PATTERN.test(id) || !UUID_PATTERN.test(taskId)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    const body = await request.json().catch(() => null);
    const parsed = parseTaskInput(body);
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
        t('updateFailed')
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
          t('updateFailed')
        );
      }
      if (!milestone) {
        return NextResponse.json(
          { error: t('invalid_input') },
          { status: 400 }
        );
      }
    }

    const updates = {
      ...parsed.value,
      ...('status' in parsed.value
        ? {
            completed_at:
              parsed.value.status === 'completed'
                ? new Date().toISOString()
                : null,
          }
        : {}),
    };
    const { data, error } = await context.supabase
      .from('artist_tasks')
      .update(updates)
      .eq('account_id', context.accountId)
      .eq('project_id', id)
      .eq('id', taskId)
      .is('archived_at', null)
      .select('*')
      .maybeSingle();
    if (error) {
      return projectResourceFailure(
        error,
        'update task failed',
        t('updateFailed')
      );
    }
    if (!data) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    return NextResponse.json({ task: data });
  } catch (error) {
    return toErrorResponse(error);
  }
}
