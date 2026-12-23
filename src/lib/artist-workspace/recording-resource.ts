import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';

import { getT } from '@/lib/i18n/translate';
import { isPostgrestTableMissing } from './database-errors';

const t = getT('Recordings.api');

function errorCode(error: unknown): string | null {
  return typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
    ? error.code
    : null;
}

export function recordingResourceFailure(
  error: unknown,
  context: string,
  fallback: string
) {
  console.error(`[artist recordings] ${context}:`, error);
  const missingSchema =
    isPostgrestTableMissing(error) || errorCode(error) === 'PGRST202';
  return NextResponse.json(
    { error: missingSchema ? t('schemaUnavailable') : fallback },
    { status: missingSchema ? 503 : 500 }
  );
}

export function recordingTransitionFailure(error: unknown) {
  const code = errorCode(error);
  if (code === 'P0002') {
    return NextResponse.json({ error: t('notFound') }, { status: 404 });
  }
  if (code === '42501') {
    return NextResponse.json({ error: t('forbidden') }, { status: 403 });
  }
  if (code === '22023' || code === '23514') {
    return NextResponse.json(
      { error: t('invalidTransition') },
      { status: 409 }
    );
  }
  return recordingResourceFailure(
    error,
    'transition version failed',
    t('reviewFailed')
  );
}

type RecordingReferences = {
  projectId?: string | null;
  songId?: string | null;
  sessionId?: string | null;
};

type ReferenceResult =
  { valid: true } | { valid: false; error: unknown } | { valid: false };

export async function validateRecordingReferences(
  supabase: SupabaseClient,
  accountId: string,
  references: RecordingReferences
): Promise<ReferenceResult> {
  if (references.projectId) {
    const { data, error } = await supabase
      .from('artist_projects')
      .select('id')
      .eq('account_id', accountId)
      .eq('id', references.projectId)
      .is('archived_at', null)
      .maybeSingle();
    if (error) return { valid: false, error };
    if (!data) return { valid: false };
  }

  if (references.songId) {
    const { data, error } = await supabase
      .from('artist_recording_songs')
      .select('id')
      .eq('account_id', accountId)
      .eq('id', references.songId)
      .maybeSingle();
    if (error) return { valid: false, error };
    if (!data) return { valid: false };
  }

  if (references.sessionId) {
    const { data, error } = await supabase
      .from('artist_recording_sessions')
      .select('id')
      .eq('account_id', accountId)
      .eq('song_id', references.songId ?? '')
      .eq('id', references.sessionId)
      .maybeSingle();
    if (error) return { valid: false, error };
    if (!data) return { valid: false };
  }

  return { valid: true };
}
