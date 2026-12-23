import { NextResponse } from 'next/server';
import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';

import { isPostgrestTableMissing } from './database-errors';
import { getT } from '@/lib/i18n/translate';

const t = getT('Outreach.api');

export function outreachResourceFailure(
  error: unknown,
  context: string,
  fallback: string
) {
  console.error(`[artist outreach] ${context}:`, error);
  const missingTable = isPostgrestTableMissing(error);
  return NextResponse.json(
    { error: missingTable ? t('schemaUnavailable') : fallback },
    { status: missingTable ? 503 : 500 }
  );
}

type OutreachReferences = {
  contactId: string;
  conversationId?: string | null;
  dealId?: string | null;
};

type ReferenceResult =
  | { valid: true }
  | { valid: false; error: PostgrestError }
  | { valid: false };

export async function validateOutreachReferences(
  supabase: SupabaseClient,
  accountId: string,
  references: OutreachReferences
): Promise<ReferenceResult> {
  const { data: contact, error: contactError } = await supabase
    .from('contacts')
    .select('id')
    .eq('account_id', accountId)
    .eq('id', references.contactId)
    .maybeSingle();
  if (contactError) return { valid: false, error: contactError };
  if (!contact) return { valid: false };

  if (references.conversationId) {
    const { data: conversation, error } = await supabase
      .from('conversations')
      .select('id')
      .eq('account_id', accountId)
      .eq('contact_id', references.contactId)
      .eq('id', references.conversationId)
      .maybeSingle();
    if (error) return { valid: false, error };
    if (!conversation) return { valid: false };
  }

  if (references.dealId) {
    const { data: deal, error } = await supabase
      .from('deals')
      .select('id')
      .eq('account_id', accountId)
      .eq('contact_id', references.contactId)
      .eq('id', references.dealId)
      .maybeSingle();
    if (error) return { valid: false, error };
    if (!deal) return { valid: false };
  }

  return { valid: true };
}
