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
import {
  recordingResourceFailure,
  validateRecordingReferences,
} from '@/lib/artist-workspace/recording-resource';
import { parseRecordingSessionInput } from '@/lib/artist-workspace/recording-validation';
import { getT } from '@/lib/i18n/translate';

const t = getT('Recordings.api');

export async function POST(request: Request) {
  try {
    const context = await getCurrentAccount();
    if (!canManageArtistRecordings(await getCurrentArtistWorkspaceRole(context))) {
      throw new ForbiddenError();
    }
    const parsed = parseRecordingSessionInput(
      await request.json().catch(() => null)
    );
    if (!parsed.ok) {
      return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
    }

    const references = await validateRecordingReferences(
      context.supabase,
      context.accountId,
      { songId: parsed.value.song_id }
    );
    if ('error' in references) {
      return recordingResourceFailure(
        references.error,
        'validate session song failed',
        t('saveFailed')
      );
    }
    if (!references.valid) {
      return NextResponse.json(
        { error: t('invalidReference') },
        { status: 400 }
      );
    }

    const { data, error } = await context.supabase
      .from('artist_recording_sessions')
      .insert({
        ...parsed.value,
        account_id: context.accountId,
        created_by_user_id: context.userId,
      })
      .select('*')
      .single();
    if (error) {
      return recordingResourceFailure(
        error,
        'create session failed',
        t('saveFailed')
      );
    }
    if (!data) {
      return recordingResourceFailure(
        new Error('Recording session insert returned no row'),
        'create session failed',
        t('saveFailed')
      );
    }
    return NextResponse.json({ session: data }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
