import { NextResponse } from 'next/server';
import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';

import { getT } from '@/lib/i18n/translate';
import { isPostgrestTableMissing } from './database-errors';

const t = getT('Calendar.api');

export function calendarResourceFailure(
  error: unknown,
  context: string,
  fallback: string
) {
  console.error(`[artist calendar] ${context}:`, error);
  const missingTable = isPostgrestTableMissing(error);
  return NextResponse.json(
    { error: missingTable ? t('schemaUnavailable') : fallback },
    { status: missingTable ? 503 : 500 }
  );
}

export interface CalendarReferences {
  contactId: string | null;
  projectId: string | null;
  dealId: string | null;
}

type ReferenceResult =
  | { valid: true }
  | { valid: false; error: PostgrestError }
  | { valid: false };

export async function validateCalendarReferences(
  supabase: SupabaseClient,
  accountId: string,
  references: CalendarReferences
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

  if (references.dealId) {
    const { data, error } = await supabase
      .from('deals')
      .select('id, contact_id')
      .eq('account_id', accountId)
      .eq('id', references.dealId)
      .maybeSingle();
    if (error) return { valid: false, error };
    if (
      !data ||
      (references.contactId && data.contact_id !== references.contactId)
    ) {
      return { valid: false };
    }
  }

  return { valid: true };
}

export async function findCalendarConflicts(
  supabase: SupabaseClient,
  accountId: string,
  startsAt: string,
  endsAt: string
) {
  return supabase
    .from('artist_calendar_events')
    .select('id, title, starts_at, ends_at')
    .eq('account_id', accountId)
    .eq('status', 'scheduled')
    .lt('starts_at', endsAt)
    .gt('ends_at', startsAt)
    .order('starts_at', { ascending: true })
    .limit(10);
}
