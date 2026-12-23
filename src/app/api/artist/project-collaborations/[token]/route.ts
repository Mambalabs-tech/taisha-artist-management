import { NextResponse } from 'next/server';
import type { PostgrestError } from '@supabase/supabase-js';

import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account';
import { hashInviteToken } from '@/lib/auth/invitations';
import { PROJECT_SHARE_TOKEN_PATTERN } from '@/lib/artist-workspace/share-validation';
import {
  checkRateLimit,
  getClientIp,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/i18n/translate';

const t = getT('Projects.shares.api');
type RouteContext = { params: Promise<{ token: string }> };

function invalidTokenResponse() {
  return NextResponse.json({ ok: false, reason: 'not_found' }, { status: 404 });
}

export async function GET(request: Request, { params }: RouteContext) {
  const limit = checkRateLimit(
    `artistProjectShare:peek:${getClientIp(request)}`,
    RATE_LIMITS.invitationPeek
  );
  if (!limit.success) return rateLimitResponse(limit);

  const { token } = await params;
  if (!PROJECT_SHARE_TOKEN_PATTERN.test(token)) return invalidTokenResponse();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('peek_artist_project_share', {
    p_token_hash: hashInviteToken(token),
  });
  if (error) {
    console.error('[project share] peek failed:', error);
    return NextResponse.json(
      { ok: false, reason: 'server_error', error: t('unavailable') },
      { status: 503 }
    );
  }
  return NextResponse.json(data);
}

function acceptanceError(error: PostgrestError) {
  if (error.code === '42501') {
    return NextResponse.json({ error: t('signInRequired') }, { status: 401 });
  }
  if (error.code === '22023') {
    return NextResponse.json({ error: t('invalidOrExpired') }, { status: 400 });
  }
  if (error.code === '23505') {
    return NextResponse.json({ error: t('alreadyMember') }, { status: 409 });
  }
  console.error('[project share] accept failed:', error);
  return NextResponse.json({ error: t('unavailable') }, { status: 503 });
}

export async function POST(request: Request, { params }: RouteContext) {
  const limit = checkRateLimit(
    `artistProjectShare:accept:${getClientIp(request)}`,
    RATE_LIMITS.invitationRedeem
  );
  if (!limit.success) return rateLimitResponse(limit);

  try {
    const context = await getCurrentAccount();
    const { token } = await params;
    if (!PROJECT_SHARE_TOKEN_PATTERN.test(token)) {
      return invalidTokenResponse();
    }

    const { data, error } = await context.supabase.rpc(
      'accept_artist_project_share',
      { p_token_hash: hashInviteToken(token) }
    );
    if (error) return acceptanceError(error);
    if (typeof data !== 'string') {
      console.error('[project share] acceptance returned no project id');
      return NextResponse.json({ error: t('unavailable') }, { status: 503 });
    }

    return NextResponse.json({ ok: true, projectId: data });
  } catch (error) {
    return toErrorResponse(error);
  }
}
