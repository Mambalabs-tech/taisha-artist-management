/**
 * Cloudflare Cron Trigger schedule for the Taisha Slack jobs.
 *
 * The Worker has no external scheduler, so its `scheduled` handler calls
 * the protected cron routes over the WORKER_SELF_REFERENCE service binding.
 * Keep these cron strings in sync with `triggers.crons` in wrangler.jsonc.
 */

export interface ScheduledCronJob {
  name: string;
  path: string;
}

export interface ScheduledCronEnv {
  WORKER_SELF_REFERENCE?: {
    fetch(request: Request): Promise<Response>;
  };
  AUTOMATION_CRON_SECRET?: string;
  NEXT_PUBLIC_SITE_URL?: string;
}

export interface ScheduledCronResult {
  name: string;
  ok: boolean;
  status?: number;
}

export const DEFAULT_SITE_URL =
  'https://taisha-artist-management.graphicmastersltd.workers.dev';

export const SCHEDULED_CRON_JOBS: Record<string, readonly ScheduledCronJob[]> =
  {
    // Every 30 minutes: remind assignees about tasks due in the next 24h.
    '*/30 * * * *': [
      {
        name: 'task-due-reminders',
        path: '/api/artist/tasks/due-reminders/cron',
      },
    ],
    // Hourly: remind reviewers about recording versions awaiting review.
    '0 * * * *': [
      {
        name: 'recording-review-reminders',
        path: '/api/artist/recordings/review-reminders/cron',
      },
    ],
    // Daily at 06:00 UTC (09:00 EAT): post the workspace briefing.
    '0 6 * * *': [
      {
        name: 'slack-daily-briefing',
        path: '/api/slack/briefing/cron',
      },
    ],
  };

export async function runScheduledCron(
  cron: string,
  env: ScheduledCronEnv
): Promise<ScheduledCronResult[]> {
  const jobs = SCHEDULED_CRON_JOBS[cron];
  if (!jobs?.length) {
    console.warn(`[scheduled] no jobs configured for cron "${cron}"`);
    return [];
  }

  const secret = env.AUTOMATION_CRON_SECRET?.trim();
  if (!secret) {
    console.error('[scheduled] AUTOMATION_CRON_SECRET is not configured');
    return jobs.map((job) => ({ name: job.name, ok: false }));
  }

  const baseUrl = (
    env.NEXT_PUBLIC_SITE_URL?.trim() || DEFAULT_SITE_URL
  ).replace(/\/$/, '');

  return Promise.all(
    jobs.map(async (job): Promise<ScheduledCronResult> => {
      const request = new Request(`${baseUrl}${job.path}`, {
        method: 'GET',
        headers: { 'x-cron-secret': secret },
      });

      try {
        const response = env.WORKER_SELF_REFERENCE
          ? await env.WORKER_SELF_REFERENCE.fetch(request)
          : await fetch(request);

        if (!response.ok) {
          const body = await response.text().catch(() => '');
          console.error(
            `[scheduled] ${job.name} failed: HTTP ${response.status} ${body.slice(0, 500)}`
          );
          return { name: job.name, ok: false, status: response.status };
        }

        console.log(`[scheduled] ${job.name} ok: HTTP ${response.status}`);
        return { name: job.name, ok: true, status: response.status };
      } catch (err) {
        console.error(`[scheduled] ${job.name} threw:`, err);
        return { name: job.name, ok: false };
      }
    })
  );
}
