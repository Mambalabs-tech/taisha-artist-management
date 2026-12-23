import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';

import { getT } from '@/lib/i18n/translate';
import { isPostgrestTableMissing } from './database-errors';

const t = getT('Files.api');

function errorCode(error: unknown): string | null {
  return typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
    ? error.code
    : null;
}

export function documentResourceFailure(
  error: unknown,
  context: string,
  fallback: string
) {
  console.error(`[artist documents] ${context}:`, error);
  const unavailable =
    isPostgrestTableMissing(error) ||
    errorCode(error) === 'PGRST202' ||
    errorCode(error) === 'BucketNotFound';
  return NextResponse.json(
    {
      error: unavailable ? t('schemaUnavailable') : fallback,
    },
    { status: unavailable ? 503 : 500 }
  );
}

type DocumentReferences = {
  contactId: string | null;
  projectId: string | null;
};

type ReferenceResult =
  { valid: true } | { valid: false; error: unknown } | { valid: false };

export async function validateDocumentReferences(
  supabase: SupabaseClient,
  accountId: string,
  references: DocumentReferences
): Promise<ReferenceResult> {
  if (references.contactId) {
    const { data, error } = await supabase
      .from('contacts')
      .select('id')
      .eq('account_id', accountId)
      .eq('id', references.contactId)
      .maybeSingle();
    if (error) return { valid: false, error };
    if (!data) return { valid: false };
  }

  if (references.projectId) {
    const { data, error } = await supabase
      .from('artist_projects')
      .select('id')
      .eq('account_id', accountId)
      .eq('id', references.projectId)
      .maybeSingle();
    if (error) return { valid: false, error };
    if (!data) return { valid: false };
  }

  return { valid: true };
}
