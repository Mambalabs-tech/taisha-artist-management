import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SITE_URL,
  SCHEDULED_CRON_JOBS,
  runScheduledCron,
} from './cron-schedule';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('runScheduledCron', () => {
  it('maps cron expressions to the protected cron endpoints', () => {
    expect(SCHEDULED_CRON_JOBS['*/30 * * * *'].map((j) => j.path)).toEqual([
      '/api/artist/tasks/due-reminders/cron',
    ]);
    expect(SCHEDULED_CRON_JOBS['0 * * * *'].map((j) => j.path)).toEqual([
      '/api/artist/recordings/review-reminders/cron',
    ]);
    expect(SCHEDULED_CRON_JOBS['0 6 * * *'].map((j) => j.path)).toEqual([
      '/api/slack/briefing/cron',
    ]);
  });

  it('calls the cron endpoint over the self binding with the cron secret', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response('{"ok":true}', { status: 200 }));

    const results = await runScheduledCron('0 6 * * *', {
      WORKER_SELF_REFERENCE: { fetch },
      AUTOMATION_CRON_SECRET: 'cron-secret',
      NEXT_PUBLIC_SITE_URL: 'https://app.test/',
    });

    expect(results).toEqual([
      { name: 'slack-daily-briefing', ok: true, status: 200 },
    ]);
    expect(fetch).toHaveBeenCalledTimes(1);
    const request = fetch.mock.calls[0][0] as Request;
    expect(request.url).toBe('https://app.test/api/slack/briefing/cron');
    expect(request.headers.get('x-cron-secret')).toBe('cron-secret');
  });

  it('uses the production site URL when NEXT_PUBLIC_SITE_URL is unset', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response('ok', { status: 200 }));

    await runScheduledCron('*/30 * * * *', {
      WORKER_SELF_REFERENCE: { fetch },
      AUTOMATION_CRON_SECRET: 'cron-secret',
    });

    const request = fetch.mock.calls[0][0] as Request;
    expect(request.url).toBe(
      `${DEFAULT_SITE_URL}/api/artist/tasks/due-reminders/cron`
    );
  });

  it('skips dispatch when the cron secret is missing', async () => {
    const warn = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetch = vi.fn();

    const results = await runScheduledCron('0 * * * *', {
      WORKER_SELF_REFERENCE: { fetch },
      AUTOMATION_CRON_SECRET: '   ',
    });

    expect(fetch).not.toHaveBeenCalled();
    expect(results).toEqual([
      { name: 'recording-review-reminders', ok: false },
    ]);
    expect(warn).toHaveBeenCalled();
  });

  it('reports non-2xx responses and thrown errors as failures', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('nope', { status: 500 }))
      .mockRejectedValueOnce(new Error('network down'));

    const results = await runScheduledCron('*/30 * * * *', {
      WORKER_SELF_REFERENCE: { fetch },
      AUTOMATION_CRON_SECRET: 'cron-secret',
    });

    expect(results).toEqual([
      { name: 'task-due-reminders', ok: false, status: 500 },
    ]);

    const thrown = await runScheduledCron('0 6 * * *', {
      WORKER_SELF_REFERENCE: { fetch },
      AUTOMATION_CRON_SECRET: 'cron-secret',
    });
    expect(thrown).toEqual([{ name: 'slack-daily-briefing', ok: false }]);
    expect(error).toHaveBeenCalled();
  });

  it('warns and does nothing for an unknown cron expression', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetch = vi.fn();

    const results = await runScheduledCron('1 2 3 4 5', {
      WORKER_SELF_REFERENCE: { fetch },
      AUTOMATION_CRON_SECRET: 'cron-secret',
    });

    expect(results).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
  });
});
