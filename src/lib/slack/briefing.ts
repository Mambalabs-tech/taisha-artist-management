import type { SupabaseClient } from '@supabase/supabase-js';
import { startOfDay, addDays, format } from 'date-fns';
import {
  loadAccountSlackConnection,
  loadSlackChannelMappings,
} from './connections';
import { deliverSlackNotification } from './delivery';
import { slackEventKey } from './signature';
import { slackText } from './blocks';
import type { SlackNotificationEvent } from './types';

/**
 * Gather the workspace snapshot used to build a daily briefing for one
 * account. Read-only: never mutates tasks, recordings, or events.
 */
interface WorkspaceSnapshot {
  openTasks: Array<{
    id: string;
    title: string;
    status: string;
    priority: string | null;
    due_at: string | null;
    assignee_user_id: string | null;
  }>;
  dueToday: Array<{
    id: string;
    title: string;
    priority: string | null;
    assignee_user_id: string | null;
  }>;
  pendingRecordings: Array<{
    id: string;
    label: string;
    status: string;
  }>;
  todayEvents: Array<{
    id: string;
    title: string;
    event_type: string;
    starts_at: string | null;
  }>;
}

async function loadWorkspaceSnapshot(
  db: SupabaseClient,
  accountId: string,
  now: Date,
): Promise<WorkspaceSnapshot> {
  const todayStart = startOfDay(now);
  const tomorrowStart = addDays(todayStart, 1);

  const [tasks, recordings, events] = await Promise.all([
    db
      .from('artist_tasks')
      .select(
        'id, title, status, priority, due_at, assignee_user_id',
      )
      .eq('account_id', accountId)
      .in('status', ['backlog', 'todo', 'in_progress', 'under_review'])
      .is('archived_at', null),
    db
      .from('artist_recording_versions')
      .select('id, label, status')
      .eq('account_id', accountId)
      .in('status', ['submitted', 'changes_requested']),
    db
      .from('artist_calendar_events')
      .select('id, title, event_type, starts_at')
      .eq('account_id', accountId)
      .eq('status', 'scheduled')
      .gte('starts_at', todayStart.toISOString())
      .lt('starts_at', tomorrowStart.toISOString())
      .order('starts_at', { ascending: true }),
  ]);

  const openTasks = (tasks.data ?? []).map((t) => ({
    id: t.id,
    title: t.title,
    status: t.status,
    priority: t.priority ?? null,
    due_at: t.due_at ?? null,
    assignee_user_id: t.assignee_user_id ?? null,
  }));

  const dueToday = openTasks.filter(
    (t) =>
      t.due_at &&
      new Date(t.due_at) >= todayStart &&
      new Date(t.due_at) < tomorrowStart,
  );

  const pendingRecordings = (recordings.data ?? []).map((r) => ({
    id: r.id,
    label: r.label,
    status: r.status,
  }));

  const todayEvents = (events.data ?? []).map((e) => ({
    id: e.id,
    title: e.title,
    event_type: e.event_type,
    starts_at: e.starts_at ?? null,
  }));

  return { openTasks, dueToday, pendingRecordings, todayEvents };
}

function buildBriefingBlocks(
  snapshot: WorkspaceSnapshot,
  now: Date,
): { text: string; blocks: unknown[] } {
  const blocks: unknown[] = [];
  const sections: string[] = [];

  const dateStr = format(now, 'EEEE, MMM d');

  blocks.push({
    type: 'header',
    text: { type: 'plain_text', text: `Taisha daily briefing — ${dateStr}` },
  });

  if (snapshot.dueToday.length > 0) {
    const lines = snapshot.dueToday.map(
      (t) =>
        `• *${slackText(t.title, 120)}*${
          t.priority ? ` (\`${t.priority}\`)` : ''
        }${t.assignee_user_id ? ` · <@${t.assignee_user_id}>` : ''}`,
    );
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*Tasks due today (${snapshot.dueToday.length})*\n${lines.join('\n')}`,
      },
    });
    sections.push(`${snapshot.dueToday.length} task(s) due today`);
  }

  if (snapshot.pendingRecordings.length > 0) {
    const lines = snapshot.pendingRecordings.map(
      (r) =>
        `• *${slackText(r.label, 120)}* — \`${slackText(r.status, 30)}\``,
    );
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*Recordings awaiting review (${snapshot.pendingRecordings.length})*\n${lines.join('\n')}`,
      },
    });
    sections.push(`${snapshot.pendingRecordings.length} recording(s) awaiting review`);
  }

  if (snapshot.todayEvents.length > 0) {
    const lines = snapshot.todayEvents.map(
      (e) =>
        `• *${slackText(e.title, 120)}* — ${slackText(e.event_type, 20)}${
          e.starts_at ? ` · ${format(new Date(e.starts_at), 'h:mm a')}` : ''
        }`,
    );
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*Calendar events today (${snapshot.todayEvents.length})*\n${lines.join('\n')}`,
      },
    });
    sections.push(`${snapshot.todayEvents.length} event(s) today`);
  }

  if (snapshot.openTasks.length > 0) {
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*Open tasks (${snapshot.openTasks.length})*\n${snapshot.openTasks
          .slice(0, 8)
          .map(
            (t) =>
              `• ${slackText(t.title, 100)} (\`${slackText(t.status, 20)}\`)${
                t.due_at ? ` · due ${format(new Date(t.due_at), 'MMM d')}` : ''
              }`,
          )
          .join('\n')}${
          snapshot.openTasks.length > 8
            ? `\n_…and ${snapshot.openTasks.length - 8} more_`
            : ''
        }`,
      },
    });
    sections.push(`${snapshot.openTasks.length} open task(s)`);
  }

  if (sections.length === 0) {
    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: "Your workspace is quiet today — no open tasks, pending recordings, or scheduled events.",
      },
    });
    sections.push('nothing due');
  }

  blocks.push({
    type: 'context',
    elements: [
      {
        type: 'mrkdwn',
        text: slackText(
          `Taisha · ${sections.join(' · ')} · ${format(now, "h:mm a")}`,
          2000,
        ),
      },
    ],
  });

  return {
    text: `Taisha daily briefing — ${dateStr}: ${sections.join(', ')}.`,
    blocks,
  };
}

/**
 * Send the daily briefing to every account that has Slack connected with
 * notifications enabled. Idempotent per (account, calendar day) via the
 * delivery event key — re-running the cron on the same day is a no-op.
 *
 * Returns a per-account summary for observability.
 */
export async function sendDailyBriefings(
  db: SupabaseClient,
  options: { now?: Date } = {},
): Promise<{
  processed: number;
  sent: number;
  skipped: number;
  accounts: Array<{ account_id: string; teamId: string; status: string }>;
}> {
  const now = options.now ?? new Date();

  const { data: rows, error } = await db
    .from('slack_connections')
    .select('account_id, team_id')
    .eq('notifications_enabled', true)
    .eq('status', 'connected');

  if (error || !rows?.length) {
    return { processed: 0, sent: 0, skipped: 0, accounts: [] };
  }

  let sent = 0;
  let skipped = 0;
  const accounts: Array<{ account_id: string; teamId: string; status: string }> = [];

  for (const row of rows as Array<{ account_id: string; team_id: string }>) {
    const accountId = row.account_id;
    const teamId = row.team_id;

    // loadAccountSlackConnection decrypts bot_token server-side.
    const connection = await loadAccountSlackConnection(db, accountId);
    if (!connection) {
      skipped += 1;
      accounts.push({ account_id: accountId, teamId, status: 'skipped_no_connection' });
      continue;
    }

    const snapshot = await loadWorkspaceSnapshot(db, accountId, now);
    const mappings = await loadSlackChannelMappings(db, accountId);

    const defaultChannel = mappings.find((m) => m.is_default);
    const targetChannel =
      defaultChannel ??
      mappings.find((m) => m.event_types.includes('artist_daily_briefing'));

    if (!targetChannel) {
      skipped += 1;
      accounts.push({ account_id: accountId, teamId, status: 'skipped_no_channel' });
      continue;
    }

    const eventKey = slackEventKey({
      accountId,
      eventType: 'artist_daily_briefing',
      discriminator: format(now, 'yyyy-MM-dd'),
    });

    const message = buildBriefingBlocks(snapshot, now);

    const event: SlackNotificationEvent = {
      idempotencyKey: eventKey,
      eventType: 'artist_daily_briefing',
      title: `Daily briefing — ${format(now, 'EEE, MMM d')}`,
      body: message.text,
      fields: [
        { label: 'Open tasks', value: String(snapshot.openTasks.length) },
        { label: 'Due today', value: String(snapshot.dueToday.length) },
        { label: 'Recordings awaiting review', value: String(snapshot.pendingRecordings.length) },
        { label: 'Events today', value: String(snapshot.todayEvents.length) },
      ],
      resourceId: undefined,
      occurredAt: now.toISOString(),
    };

    const result = await deliverSlackNotification(
      db,
      connection,
      event,
      { appBaseUrl: process.env.NEXT_PUBLIC_SITE_URL },
    );

    if (result.status === 'sent') {
      sent += 1;
      accounts.push({ account_id: accountId, teamId, status: 'sent' });
    } else {
      skipped += 1;
      accounts.push({ account_id: accountId, teamId, status: `skipped_${result.error ?? 'unknown'}` });
    }
  }

  return {
    processed: rows.length,
    sent,
    skipped,
    accounts,
  };
}
