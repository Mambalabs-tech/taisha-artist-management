import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpcMock = vi.fn();

vi.mock('@/lib/automations/admin-client', () => ({
  supabaseAdmin: vi.fn(() => ({
    rpc: rpcMock,
  })),
}));

import { GET } from './route';

const SECRET = 'test-cron-secret-123';

function request(secret?: string, method = 'GET') {
  return new Request('http://localhost/api/artist/tasks/reminders/cron', {
    method,
    headers: {
      ...(secret !== undefined ? { 'x-cron-secret': secret } : {}),
    },
  });
}

beforeEach(() => {
  rpcMock.mockReset();
  process.env.AUTOMATION_CRON_SECRET = SECRET;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key';
});

afterEach(() => {
  delete process.env.AUTOMATION_CRON_SECRET;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
});

describe('task reminders cron', () => {
  it('returns 503 when AUTOMATION_CRON_SECRET is not configured', async () => {
    delete process.env.AUTOMATION_CRON_SECRET;

    const response = await GET(request(SECRET));

    expect(response.status).toBe(503);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it('returns 401 when the cron secret header is missing', async () => {
    const response = await GET(request(undefined));

    expect(response.status).toBe(401);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it('returns 401 when the cron secret is wrong', async () => {
    const response = await GET(request('wrong-secret'));

    expect(response.status).toBe(401);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it('returns 503 when SUPABASE_SERVICE_ROLE_KEY is missing', async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    const response = await GET(request(SECRET));

    expect(response.status).toBe(503);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it('calls process_artist_task_reminders and returns the notification count', async () => {
    rpcMock.mockResolvedValue({ data: 3, error: null });

    const response = await GET(request(SECRET));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ notificationsCreated: 3 });
    expect(rpcMock).toHaveBeenCalledWith('process_artist_task_reminders');
  });

  it('returns 500 when the RPC returns an error', async () => {
    rpcMock.mockResolvedValue({ data: null, error: { message: 'db error' } });

    const response = await GET(request(SECRET));

    expect(response.status).toBe(500);
  });
});
