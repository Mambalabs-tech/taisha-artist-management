import { NextResponse } from 'next/server';

import {
  ForbiddenError,
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import {
  canCreateArtistSongs,
} from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import {
  recordingResourceFailure,
  validateRecordingReferences,
} from '@/lib/artist-workspace/recording-resource';
import { parseRecordingSongInput } from '@/lib/artist-workspace/recording-validation';
import { getT } from '@/lib/i18n/translate';

const t = getT('Recordings.api');

export async function POST(request: Request) {
  try {
    const context = await getCurrentAccount();
    if (!canCreateArtistSongs(await getCurrentArtistWorkspaceRole(context))) {
      throw new ForbiddenError();
    }

    const parsed = parseRecordingSongInput(
      await request.json().catch(() => null)
    );
    if (!parsed.ok) {
      return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
    }

    const references = await validateRecordingReferences(
      context.supabase,
      context.accountId,
      { projectId: parsed.value.project_id }
    );
    if ('error' in references) {
      return recordingResourceFailure(
        references.error,
        'validate song project failed',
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
      .from('artist_recording_songs')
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
        'create song failed',
        t('saveFailed')
      );
    }
    if (!data) {
      return recordingResourceFailure(
        new Error('Song insert returned no row'),
        'create song failed',
        t('saveFailed')
      );
    }

    return NextResponse.json({ song: data }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
