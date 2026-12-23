import { NextResponse } from 'next/server';

import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account';
import { recordingResourceFailure } from '@/lib/artist-workspace/recording-resource';
import { getT } from '@/lib/i18n/translate';

const t = getT('Recordings.api');

export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount();
    const [songs, sessions, versions, reviews, projects, profiles] =
      await Promise.all([
        supabase
          .from('artist_recording_songs')
          .select('*')
          .eq('account_id', accountId)
          .order('updated_at', { ascending: false }),
        supabase
          .from('artist_recording_sessions')
          .select('*')
          .eq('account_id', accountId)
          .order('starts_at', { ascending: false, nullsFirst: false })
          .order('created_at', { ascending: false }),
        supabase
          .from('artist_recording_versions')
          .select('*')
          .eq('account_id', accountId)
          .order('created_at', { ascending: false }),
        supabase
          .from('artist_recording_reviews')
          .select('*')
          .eq('account_id', accountId)
          .order('created_at', { ascending: false }),
        supabase
          .from('artist_projects')
          .select('id, title')
          .eq('account_id', accountId)
          .is('archived_at', null)
          .order('title', { ascending: true }),
        supabase
          .from('profiles')
          .select('user_id, full_name')
          .eq('account_id', accountId),
      ]);

    for (const [result, context] of [
      [songs, 'load songs failed'],
      [sessions, 'load sessions failed'],
      [versions, 'load versions failed'],
      [reviews, 'load reviews failed'],
      [projects, 'load projects failed'],
      [profiles, 'load workspace members failed'],
    ] as const) {
      if (result.error) {
        return recordingResourceFailure(result.error, context, t('loadFailed'));
      }
    }

    return NextResponse.json({
      songs: songs.data ?? [],
      sessions: sessions.data ?? [],
      versions: versions.data ?? [],
      reviews: reviews.data ?? [],
      projects: projects.data ?? [],
      members: profiles.data ?? [],
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
