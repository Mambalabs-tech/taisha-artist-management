import type { SupabaseClient } from '@supabase/supabase-js';
import { startOfDay, addDays, format, isAfter, isBefore } from 'date-fns';
import {
  loadAccountSlackConnection,
  loadSlackChannelMappings,
  resolveSlackUserId,
  resolveSlackUserWorkspaceRole,
} from './connections';
import { deliverSlackNotification } from './delivery';
import { slackEventKey } from './signature';
import type { SlackNotificationEvent } from './types';
import { slackText } from './blocks';
import { canManageArtistTasks } from '@/lib/artist-workspace/roles';

interface TaskDueRow {
  id: string;
  account_id: string;
  assignee_user_id: string | null;
  title: string;
  status: string;
  due_at: string | null;
}

interface RecordingVersionRow {
  id: string;
  account_id: string;
  label: string;
  status: string;
  created_by_user_id: string | null;
}

/**
 * Send Slack reminders for tasks due within the next 24h to their
 * assignees. Idempotent per (account, task, day) via the delivery event
 * key — re-running the cron is a no-op for already-sent reminders.
 */
export async function sendTaskDueReminders(
  db: SupabaseClient,
  options: { now?: Date } = {},
): Promise<{
  processed: number;
  sent: number;
  skipped: number;
}> {
  const now = options.now ?? new Date();
  const tomorrowStart = addDays(startOfDay(now), 1);

  const { data: tasks, error } = await db
    .from('artist_tasks')
    .select('id, account_id, assignee_user_id, title, status, due_at')
    .in('status', ['backlog', 'todo', 'in_progress', 'under_review'])
    .is('archived_at', null)
    .not('due_at', 'is', null)
    .gte('due_at', now.toISOString())
    .lt('due_at', tomorrowStart.toISOString())
    .order('due_at', { ascending: true });

  if (error || !tasks?.length) {
    return { processed: 0, sent: 0, skipped: 0 };
  }

  let sent = 0;
  let skipped = 0;

  for (const task of tasks as Array<TaskDueRow>) {
    const accountId = task.account_id;
    const assigneeUserId = task.assignee_user_id;
    if (!assigneeUserId) {
      skipped += 1;
      continue;
    }

    const connection = await loadAccountSlackConnection(db, accountId);
    if (!connection || connection.status !== 'connected') {
      skipped += 1;
      continue;
    }

    // Only remind assignees who can manage tasks (manager/assistant) and
    // who are mapped to a Slack user in this account.
    const role = await resolveSlackUserWorkspaceRole(
      db,
      accountId,
      assigneeUserId,
    );
    if (!role || !canManageArtistTasks(role)) {
      skipped += 1;
      continue;
    }

    const slackUserId = await resolveSlackUserId(
      db,
      accountId,
      assigneeUserId,
    );
    if (!slackUserId) {
      skipped += 1;
      continue;
    }

    const mappings = await loadSlackChannelMappings(db, accountId);
    const targetChannel =
      mappings.find((m) => m.is_default) ??
      mappings.find((m) => m.event_types.includes('task_due'));

    if (!targetChannel) {
      skipped += 1;
      continue;
    }

    const eventKey = slackEventKey({
      accountId,
      eventType: 'task_due',
      resourceId: task.id,
      discriminator: format(now, 'yyyy-MM-dd'),
    });

    const dueAt = new Date(task.due_at!);
    const event: SlackNotificationEvent = {
      idempotencyKey: eventKey,
      eventType: 'task_due',
      title: `Task due soon`,
      body: `*${slackText(task.title, 140)}* is due ${format(dueAt, 'h:mm a')}${
        isAfter(dueAt, now) && isBefore(dueAt, addDays(now, 1))
          ? ' today'
          : ''
      }${slackUserId ? ` · assigned to <@${slackUserId}>` : ''}`,
      fields: [
        { label: 'Task', value: slackText(task.title, 100) },
        { label: 'Due', value: format(dueAt, 'MMM d, h:mm a') },
        { label: 'Status', value: slackText(task.status, 20) },
      ],
      resourceId: task.id,
      occurredAt: now.toISOString(),
    };

    const result = await deliverSlackNotification(
      db,
      connection,
      event,
      { appBaseUrl: process.env.NEXT_PUBLIC_SITE_URL },
    );

    if (result.status === 'sent') sent += 1;
    else skipped += 1;
  }

  return { processed: tasks.length, sent, skipped };
}

/**
 * Send Slack reminders for recording versions submitted for review but
 * not yet decided, to the account's default / recording-review channel.
 * Idempotent per (account, version) via the delivery event key.
 */
export async function sendRecordingReviewReminders(
  db: SupabaseClient,
  options: { now?: Date } = {},
): Promise<{
  processed: number;
  sent: number;
  skipped: number;
}> {
  const now = options.now ?? new Date();

  const { data: versions, error } = await db
    .from('artist_recording_versions')
    .select('id, account_id, label, status, created_by_user_id')
    .eq('status', 'submitted')
    .order('updated_at', { ascending: true });

  if (error || !versions?.length) {
    return { processed: 0, sent: 0, skipped: 0 };
  }

  let sent = 0;
  let skipped = 0;

  for (const version of versions as Array<RecordingVersionRow>) {
    const accountId = version.account_id;

    const connection = await loadAccountSlackConnection(db, accountId);
    if (!connection || connection.status !== 'connected') {
      skipped += 1;
      continue;
    }

    // Only send if someone in the account can review (manager/assistant/artist).
    const hasReviewer = await db
      .from('profiles')
      .select('user_id, account_role')
      .eq('account_id', accountId)
      .limit(1)
      .then((res) => {
        const rows = res.data ?? [];
        return rows.some(
          (p) =>
            p.account_role === 'owner' ||
            p.account_role === 'admin' ||
            p.account_role === 'agent',
        );
      });
    if (!hasReviewer) {
      skipped += 1;
      continue;
    }

    const mappings = await loadSlackChannelMappings(db, accountId);
    const targetChannel =
      mappings.find((m) => m.is_default) ??
      mappings.find((m) => m.event_types.includes('recording_reviewed'));

    if (!targetChannel) {
      skipped += 1;
      continue;
    }

    const eventKey = slackEventKey({
      accountId,
      eventType: 'recording_reviewed',
      resourceId: version.id,
    });

    const event: SlackNotificationEvent = {
      idempotencyKey: eventKey,
      eventType: 'recording_reviewed',
      title: `Recording awaiting review`,
      body: `*${slackText(version.label, 140)}* has been submitted and is awaiting your review.`,
      fields: [
        { label: 'Recording', value: slackText(version.label, 100) },
        { label: 'Status', value: 'submitted' },
        {
          label: 'Action',
          value: 'Approve or request changes from the Recordings workspace or via Slack buttons',
        },
      ],
      resourceId: version.id,
      occurredAt: now.toISOString(),
    };

    const result = await deliverSlackNotification(
      db,
      connection,
      event,
      { appBaseUrl: process.env.NEXT_PUBLIC_SITE_URL },
    );

    if (result.status === 'sent') sent += 1;
    else skipped += 1;
  }

  return { processed: versions.length, sent, skipped };
}
