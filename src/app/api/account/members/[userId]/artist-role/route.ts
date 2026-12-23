import { NextResponse } from 'next/server';
import type { PostgrestError } from '@supabase/supabase-js';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { isAssignableArtistWorkspaceRole } from '@/lib/artist-workspace/roles';
import { UUID_PATTERN } from '@/lib/artist-workspace/work-item-validation';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { getT } from '@/lib/i18n/translate';

const t = getT('Api');

function rpcErrorToResponse(error: PostgrestError): NextResponse {
  if (error.code === '42501') {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }
  if (error.code === 'P0002') {
    return NextResponse.json(
      { error: t('account.members.loadFailed') },
      { status: 404 }
    );
  }
  if (error.code === '22023') {
    return NextResponse.json(
      { error: t('account.members.roleInvalid') },
      { status: 400 }
    );
  }
  console.error('[artist workspace roles] assignment failed:', error);
  return NextResponse.json(
    { error: t('account.members.updateRoleFailed') },
    { status: 500 }
  );
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ userId: string }> }
) {
  try {
    const context = await requireRole('admin');
    const limit = checkRateLimit(
      `admin:artistRole:${context.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);

    const { userId } = await params;
    if (!UUID_PATTERN.test(userId)) {
      return NextResponse.json(
        { error: t('account.members.loadFailed') },
        { status: 404 }
      );
    }

    const body = (await request.json().catch(() => null)) as {
      role?: unknown;
    } | null;
    const role = body?.role;
    if (role !== null && !isAssignableArtistWorkspaceRole(role)) {
      return NextResponse.json(
        { error: t('account.members.roleInvalid') },
        { status: 400 }
      );
    }

    const { error } = await context.supabase.rpc('set_artist_workspace_role', {
      p_account_id: context.accountId,
      p_user_id: userId,
      p_role: role,
    });
    if (error) return rpcErrorToResponse(error);

    return NextResponse.json({ ok: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}
