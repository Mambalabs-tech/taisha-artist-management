import { NextResponse } from 'next/server';

import {
  ForbiddenError,
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import {
  canManageArtistRecordings,
  canReviewArtistRecordings,
} from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import { recordingTransitionFailure } from '@/lib/artist-workspace/recording-resource';
import { parseRecordingVersionAction } from '@/lib/artist-workspace/recording-validation';
import { UUID_PATTERN } from '@/lib/artist-workspace/work-item-validation';
import { getT } from '@/lib/i18n/translate';

const t = getT('Recordings.api');
type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const context = await getCurrentAccount();
    const role = await getCurrentArtistWorkspaceRole(context);
    const { id } = await params;
    if (!UUID_PATTERN.test(id)) {
      return NextResponse.json({ error: t('notFound') }, { status: 404 });
    }

    const parsed = parseRecordingVersionAction(
      await request.json().catch(() => null)
    );
    if (!parsed.ok) {
      return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
    }
    if (
      parsed.value.action === 'submit'
        ? !canManageArtistRecordings(role)
        : !canReviewArtistRecordings(role)
    ) {
      throw new ForbiddenError();
    }

    const { data, error } = await context.supabase.rpc(
      'transition_artist_recording_version',
      {
        p_version_id: id,
        p_action: parsed.value.action,
        p_notes: parsed.value.notes,
      }
    );
    if (error) return recordingTransitionFailure(error);
    const version = Array.isArray(data) ? data[0] : data;
    if (!version) {
      return NextResponse.json({ error: t('reviewFailed') }, { status: 500 });
    }
    return NextResponse.json({ version });
  } catch (error) {
    return toErrorResponse(error);
  }
}
