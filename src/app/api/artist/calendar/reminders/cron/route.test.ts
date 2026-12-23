import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  supabaseAdmin: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('@/lib/automations/admin-client', () => ({
  supabaseAdmin: mocks.supabaseAdmin,
}));

import { GET } from './route';

function request(secret = 'cron-secret') {
  return new Request('http://localhost/api/artist/calendar/reminders/cron', {
    headers: { 'x-cron-secret': secret },
  });
}

beforeEach(() => {
  process.env.AUTOMATION_CRON_SECRET = 'cron-secret';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key';
  mocks.rpc.mockReset().mockResolvedValue({ data: 2, error: null });
  mocks.supabaseAdmin.mockReset().mockReturnValue({ rpc: mocks.rpc });
});

describe('GET /api/artist/calendar/reminders/cron', () => {
  it('rejects requests with an invalid cron secret', async () => {
    const response = await GET(request('wrong-secret'));

    expect(response.status).toBe(401);
    expect(mocks.supabaseAdmin).not.toHaveBeenCalled();
  });

  it('requires the service-role key after authenticating the cron request', async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    const response = await GET(request());

    expect(response.status).toBe(503);
    expect(mocks.supabaseAdmin).not.toHaveBeenCalled();
  });

  it('runs the reminder processor only through the server-side client', async () => {
    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ notificationsCreated: 2 });
    expect(mocks.supabaseAdmin).toHaveBeenCalledOnce();
    expect(mocks.rpc).toHaveBeenCalledWith('process_artist_calendar_reminders');
  });

  it('reports database failures rather than returning a success-shaped response', async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { message: 'processor unavailable' },
    });

    const response = await GET(request());

    expect(response.status).toBe(500);
  });
});
