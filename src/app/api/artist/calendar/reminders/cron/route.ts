import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';

import { supabaseAdmin } from '@/lib/automations/admin-client';

export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET;
  if (!expected) {
    return NextResponse.json(
      { error: 'Calendar reminder job is not configured.' },
      { status: 503 }
    );
  }

  const supplied = request.headers.get('x-cron-secret') ?? '';
  const suppliedBuffer = Buffer.from(supplied);
  const expectedBuffer = Buffer.from(expected);
  if (
    suppliedBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(suppliedBuffer, expectedBuffer)
  ) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json(
      { error: 'Calendar reminder service is not configured.' },
      { status: 503 }
    );
  }

  try {
    const { data, error } = await supabaseAdmin().rpc(
      'process_artist_calendar_reminders'
    );
    if (error) {
      console.error('[artist calendar] process reminders failed:', error);
      return NextResponse.json(
        { error: 'Calendar reminders could not be processed.' },
        { status: 500 }
      );
    }
    if (typeof data !== 'number') {
      console.error(
        '[artist calendar] process reminders returned an invalid count:',
        data
      );
      return NextResponse.json(
        { error: 'Calendar reminder job returned an invalid result.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ notificationsCreated: data });
  } catch (error) {
    console.error('[artist calendar] process reminders failed:', error);
    return NextResponse.json(
      { error: 'Calendar reminders could not be processed.' },
      { status: 500 }
    );
  }
}
