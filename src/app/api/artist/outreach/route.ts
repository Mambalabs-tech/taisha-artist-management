import { NextResponse } from 'next/server';

import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account';
import { outreachResourceFailure } from '@/lib/artist-workspace/outreach-resource';
import { getT } from '@/lib/i18n/translate';

const t = getT('Outreach.api');

export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount();
    const [contacts, deals, conversations, followUps, correspondence] =
      await Promise.all([
        supabase
          .from('contacts')
          .select('id, name, phone, email')
          .eq('account_id', accountId)
          .order('name', { ascending: true }),
        supabase
          .from('deals')
          .select('id, title, status, contact_id, conversation_id')
          .eq('account_id', accountId)
          .order('updated_at', { ascending: false }),
        supabase
          .from('conversations')
          .select('id, contact_id, status, last_message_text, last_message_at')
          .eq('account_id', accountId)
          .order('last_message_at', { ascending: false, nullsFirst: false }),
        supabase
          .from('artist_follow_ups')
          .select('*')
          .eq('account_id', accountId)
          .order('due_at', { ascending: true }),
        supabase
          .from('artist_correspondence')
          .select('*')
          .eq('account_id', accountId)
          .order('occurred_at', { ascending: false }),
      ]);

    if (contacts.error) {
      return outreachResourceFailure(
        contacts.error,
        'load contacts failed',
        t('loadFailed')
      );
    }
    if (deals.error) {
      return outreachResourceFailure(
        deals.error,
        'load deals failed',
        t('loadFailed')
      );
    }
    if (conversations.error) {
      return outreachResourceFailure(
        conversations.error,
        'load conversations failed',
        t('loadFailed')
      );
    }
    if (followUps.error) {
      return outreachResourceFailure(
        followUps.error,
        'load follow-ups failed',
        t('loadFailed')
      );
    }
    if (correspondence.error) {
      return outreachResourceFailure(
        correspondence.error,
        'load correspondence failed',
        t('loadFailed')
      );
    }

    return NextResponse.json({
      contacts: contacts.data ?? [],
      deals: deals.data ?? [],
      conversations: conversations.data ?? [],
      followUps: followUps.data ?? [],
      correspondence: correspondence.data ?? [],
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
