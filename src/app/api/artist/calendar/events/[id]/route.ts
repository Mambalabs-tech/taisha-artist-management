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
import { parseCalendarEventStatus } from '@/lib/artist-workspace/calendar-validation';
import { calendarResourceFailure } from '@/lib/artist-workspace/calendar-resource';
import { UUID_PATTERN } from '@/lib/artist-workspace/work-item-validation';
import { getT } from '@/lib/i18n/translate';

const t = getT('Calendar.api');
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
    const parsed = parseCalendarEventStatus(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
    }

    const cancelledAt =
      parsed.value.status === 'cancelled' ? new Date().toISOString() : null;
    const { data, error } = await context.supabase
      .from('artist_calendar_events')
      .update({
        status: parsed.value.status,
        cancelled_at: cancelledAt,
      })
      .eq('account_id', context.accountId)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) {
      return calendarResourceFailure(
        error,
        'update event status failed',
        t('updateFailed')
      );
    }
    if (!data) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    return NextResponse.json({ event: data });
  } catch (error) {
    return toErrorResponse(error);
  }
}
