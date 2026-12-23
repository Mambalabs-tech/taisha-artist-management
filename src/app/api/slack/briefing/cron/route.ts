import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { sendDailyBriefings } from '@/lib/slack/briefing';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _adminClient: any = null;
function supabaseAdmin() {
  if (!_adminClient) {
    _adminClient = createAdminClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );
  }
  return _adminClient;
}

/**
 * GET /api/slack/briefing/cron
 *
 * Sends a daily Slack briefing to every account that has Slack connected
 * with notifications enabled. Idempotent per (account, calendar day) —
 * re-running on the same day is a no-op.
 *
 * Protected by `x-cron-secret` matching `AUTOMATION_CRON_SECRET`.
 */
export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET;
  if (!expected) {
    return NextResponse.json(
      { error: 'Briefing job is not configured.' },
      { status: 503 },
    );
  }
  const supplied = request.headers.get('x-cron-secret') ?? '';
  const suppliedBuf = Buffer.from(supplied);
  const expectedBuf = Buffer.from(expected);
  if (
    suppliedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(suppliedBuf, expectedBuf)
  ) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json(
      { error: 'Briefing service is not configured.' },
      { status: 503 },
    );
  }

  try {
    const result = await sendDailyBriefings(supabaseAdmin());
    return NextResponse.json({
      processed: result.processed,
      sent: result.sent,
      skipped: result.skipped,
      accounts: result.accounts,
    });
  } catch (error) {
    console.error('[slack briefing cron] failed:', error);
    return NextResponse.json(
      { error: 'Daily briefing could not be processed.' },
      { status: 500 },
    );
  }
}
