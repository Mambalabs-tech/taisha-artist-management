import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';

import { isPostgrestTableMissing } from './database-errors';
import { getT } from '@/lib/i18n/translate';

const t = getT('Projects.api');

export function projectResourceFailure(
  error: unknown,
  context: string,
  fallback: string
) {
  console.error(`[artist projects] ${context}:`, error);
  const missingTable = isPostgrestTableMissing(error);
  return NextResponse.json(
    { error: missingTable ? t('schemaUnavailable') : fallback },
    { status: missingTable ? 503 : 500 }
  );
}

export function getProjectInAccount(
  supabase: SupabaseClient,
  accountId: string,
  projectId: string
) {
  return supabase
    .from('artist_projects')
    .select('id, archived_at')
    .eq('account_id', accountId)
    .eq('id', projectId)
    .maybeSingle();
}

export function getProjectVisibleToCurrentUser(
  supabase: SupabaseClient,
  projectId: string
) {
  return supabase
    .from('artist_projects')
    .select('id, account_id, archived_at')
    .eq('id', projectId)
    .maybeSingle();
}
