import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { sendRecordingReviewReminders } from '@/lib/slack/reminders';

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
 * GET /api/artist/recordings/review-reminders/cron
 *
 * Sends Slack reminders for recording versions submitted for review but
 * not yet decided, to the account's recording-review channel.
 * Idempotent per (account, version).
 *
 * Protected by `x-cron-secret` matching `AUTOMATION_CRON_SECRET`.
 */
export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET;
  if (!expected) {
    return NextResponse.json(
      { error: 'Recording review reminder job is not configured.' },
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
      { error: 'Recording review reminder service is not configured.' },
      { status: 503 },
    );
  }

  try {
    const result = await sendRecordingReviewReminders(supabaseAdmin());
    return NextResponse.json({
      processed: result.processed,
      sent: result.sent,
      skipped: result.skipped,
    });
  } catch (error) {
    console.error('[recording review reminders cron] failed:', error);
    return NextResponse.json(
      { error: 'Recording review reminders could not be processed.' },
      { status: 500 },
    );
  }
}
