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
import { parseFollowUpStatus } from '@/lib/artist-workspace/outreach-validation';
import { UUID_PATTERN } from '@/lib/artist-workspace/work-item-validation';
import { outreachResourceFailure } from '@/lib/artist-workspace/outreach-resource';
import { getT } from '@/lib/i18n/translate';

const t = getT('Outreach.api');
type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: RouteContext) {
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
    const parsed = parseFollowUpStatus(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
    }
    const { data, error } = await context.supabase
      .from('artist_follow_ups')
      .update({
        status: parsed.value.status,
        completed_at:
          parsed.value.status === 'completed' ? new Date().toISOString() : null,
      })
      .eq('account_id', context.accountId)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) {
      return outreachResourceFailure(
        error,
        'update follow-up failed',
        t('updateFailed')
      );
    }
    if (!data) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    return NextResponse.json({ followUp: data });
  } catch (error) {
    return toErrorResponse(error);
  }
}
