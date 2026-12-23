import { NextResponse } from 'next/server';

import {
  ForbiddenError,
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import { canManageArtistProjects } from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import { parseProjectInput } from '@/lib/artist-workspace/project-validation';
import { getT } from '@/lib/i18n/translate';
import { projectResourceFailure } from '@/lib/artist-workspace/project-resource';
import { UUID_PATTERN } from '@/lib/artist-workspace/work-item-validation';

const t = getT('Projects.api');

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const context = await getCurrentAccount();
    const { id } = await params;
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const { data, error } = await context.supabase
      .from('artist_projects')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) {
      return projectResourceFailure(error, 'load failed', t('loadFailed'));
    }
    if (!data) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    return NextResponse.json({
      project: {
        ...data,
        shared_access: data.account_id !== context.accountId,
      },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const context = await getCurrentAccount();
    if (
      !canManageArtistProjects(await getCurrentArtistWorkspaceRole(context))
    ) {
      throw new ForbiddenError();
    }

    const { id } = await params;
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    if (
      typeof body === 'object' &&
      body !== null &&
      !Array.isArray(body) &&
      Object.keys(body).length === 1 &&
      'archive' in body &&
      typeof body.archive === 'boolean'
    ) {
      const { data, error } = await context.supabase
        .from('artist_projects')
        .update({ archived_at: body.archive ? new Date().toISOString() : null })
        .eq('account_id', context.accountId)
        .eq('id', id)
        .select('*')
        .maybeSingle();

      if (error) {
        return projectResourceFailure(
          error,
          'archive failed',
          t('updateFailed')
        );
      }
      if (!data) {
        return NextResponse.json({ error: t('notFound') }, { status: 404 });
      }
      return NextResponse.json({ project: data });
    }

    const parsed = parseProjectInput(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
    }

    const { data: current, error: loadError } = await context.supabase
      .from('artist_projects')
      .select('start_date, target_date')
      .eq('account_id', context.accountId)
      .eq('id', id)
      .maybeSingle();

    if (loadError) {
      return projectResourceFailure(
        loadError,
        'load before update failed',
        t('updateFailed')
      );
    }
    if (!current) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const startDate =
      parsed.value.start_date === undefined
        ? current.start_date
        : parsed.value.start_date;
    const targetDate =
      parsed.value.target_date === undefined
        ? current.target_date
        : parsed.value.target_date;
    if (startDate && targetDate && targetDate < startDate) {
      return NextResponse.json({ error: t('invalid_input') }, { status: 400 });
    }

    const { data, error } = await context.supabase
      .from('artist_projects')
      .update(parsed.value)
      .eq('account_id', context.accountId)
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error) {
      return projectResourceFailure(error, 'update failed', t('updateFailed'));
    }
    if (!data) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    return NextResponse.json({ project: data });
  } catch (error) {
    return toErrorResponse(error);
  }
}
