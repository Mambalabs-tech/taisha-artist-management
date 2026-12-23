import { NextResponse } from 'next/server';

import {
  ForbiddenError,
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import {
  canManageArtistTasks,
} from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import { parseCorrespondenceInput } from '@/lib/artist-workspace/outreach-validation';
import {
  outreachResourceFailure,
  validateOutreachReferences,
} from '@/lib/artist-workspace/outreach-resource';
import { getT } from '@/lib/i18n/translate';

const t = getT('Outreach.api');

export async function POST(request: Request) {
  try {
    const context = await getCurrentAccount();
    if (!canManageArtistTasks(await getCurrentArtistWorkspaceRole(context))) {
      throw new ForbiddenError();
    }
    const body = await request.json().catch(() => null);
    const parsed = parseCorrespondenceInput(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
    }
    const references = await validateOutreachReferences(
      context.supabase,
      context.accountId,
      {
        contactId: parsed.value.contact_id,
        conversationId: parsed.value.conversation_id,
        dealId: parsed.value.deal_id,
      }
    );
    if ('error' in references) {
      return outreachResourceFailure(
        references.error,
        'validate correspondence references failed',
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
      .from('artist_correspondence')
      .insert({
        ...parsed.value,
        account_id: context.accountId,
        created_by_user_id: context.userId,
      })
      .select('*')
      .single();
    if (error) {
      return outreachResourceFailure(
        error,
        'create correspondence failed',
        t('saveFailed')
      );
    }
    if (!data) {
      return outreachResourceFailure(
        new Error('Correspondence insert returned no row'),
        'create correspondence failed',
        t('saveFailed')
      );
    }
    return NextResponse.json({ correspondence: data }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
