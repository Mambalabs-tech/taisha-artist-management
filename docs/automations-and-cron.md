# Automation and scheduled jobs

The application does not run a scheduler inside the container. Cloudflare
deployments use native Cron Triggers from `wrangler.jsonc` via the `scheduled`
handler in `worker.mjs`; other deployments need an external scheduler. The
scheduler sends authenticated `GET` requests to the jobs that are enabled for
your deployment:

| Endpoint                              | Purpose                                                           |
| ------------------------------------- | ----------------------------------------------------------------- |
| `/api/automations/cron`               | Resume due automation executions and clean up stalled executions. |
| `/api/flows/cron`                     | Mark stale flow runs as timed out.                                |
| `/api/artist/calendar/reminders/cron` | Create in-app notifications for due calendar reminders.           |

### Cloudflare Cron Triggers

`wrangler.jsonc` schedules the Slack notification jobs below. `worker.mjs`
dispatches each cron expression to its protected endpoint over the
`WORKER_SELF_REFERENCE` service binding (or the public URL as a fallback):

| Endpoint                                       | Cron (UTC)     | Cadence                    |
| ---------------------------------------------- | -------------- | -------------------------- |
| `/api/artist/tasks/due-reminders/cron`         | `*/30 * * * *` | Every 30 minutes           |
| `/api/artist/recordings/review-reminders/cron` | `0 * * * *`    | Hourly                     |
| `/api/slack/briefing/cron`                     | `0 6 * * *`    | Daily at 06:00 (09:00 EAT) |

Send the shared `AUTOMATION_CRON_SECRET` in the `x-cron-secret` header. Keep it
in the scheduler's secret store; do not put it in a query string or a public
configuration value. The endpoints are independent and can be scheduled
separately. A five-minute interval is suitable for the existing automation and
flow jobs; use an interval appropriate to the reminder timeliness your team
needs.

The calendar reminder job additionally requires `SUPABASE_SERVICE_ROLE_KEY`
and the calendar migration to be applied. Migrations 071–073 are currently
deferred and must be applied in order before calendar reminders can create
notifications. The endpoint returns 503 when its cron secret or service-role
configuration is missing, 401 for a wrong secret, and 500 when processing
fails. It does not send email or external messages.

Example request:

```sh
curl --fail-with-body \
  -H "x-cron-secret: $AUTOMATION_CRON_SECRET" \
  "https://your-deployment.example/api/artist/calendar/reminders/cron"
```

Do not enable a schedule until the required database migrations and server
environment variables are configured.
