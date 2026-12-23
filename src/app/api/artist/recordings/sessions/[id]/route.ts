import { NextResponse } from 'next/server';

import {
  ForbiddenError,
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import {
  canManageArtistRecordings,
} from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import { recordingResourceFailure } from '@/lib/artist-workspace/recording-resource';
import { parseRecordingSessionStatus } from '@/lib/artist-workspace/recording-validation';
import { UUID_PATTERN } from '@/lib/artist-workspace/work-item-validation';
import { getT } from '@/lib/i18n/translate';

const t = getT('Recordings.api');
type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const context = await getCurrentAccount();
    if (!canManageArtistRecordings(await getCurrentArtistWorkspaceRole(context))) {
      throw new ForbiddenError();
    }
    const { id } = await params;
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    const parsed = parseRecordingSessionStatus(
      await request.json().catch(() => null)
    );
    if (!parsed.ok) {
      return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
    }

    const { data, error } = await context.supabase
      .from('artist_recording_sessions')
      .update(parsed.value)
      .eq('account_id', context.accountId)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) {
      return recordingResourceFailure(
        error,
        'update session status failed',
        t('updateFailed')
      );
    }
    if (!data) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }
    return NextResponse.json({ session: data });
  } catch (error) {
    return toErrorResponse(error);
  }
}
