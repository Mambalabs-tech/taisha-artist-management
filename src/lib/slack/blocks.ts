import type { SlackNotificationEvent } from './types';

const MAX_TEXT = 2900;

export function slackText(value: string, max = MAX_TEXT): string {
  const trimmed = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed;
}

function section(text: string) {
  return { type: 'section', text: { type: 'mrkdwn', text: slackText(text) } };
}

function context(text: string) {
  return { type: 'context', elements: [{ type: 'mrkdwn', text: slackText(text, 2000) }] };
}

function actions(elements: unknown[]) {
  return { type: 'actions', elements };
}

function button(text: string, actionId: string, value: string, style?: 'primary' | 'danger') {
  return {
    type: 'button',
    text: { type: 'plain_text', text: slackText(text, 75) },
    action_id: actionId,
    value: slackText(value, 2000),
    ...(style ? { style } : {}),
  };
}

/** Build the Slack message payload for an outbound notification. */
export function buildNotificationMessage(
  event: SlackNotificationEvent,
  appBaseUrl?: string,
): { text: string; blocks: unknown[] } {
  const title = slackText(event.title, 300);
  const lines = [`*${title}*`];
  if (event.body) lines.push(slackText(event.body, 1500));
  const blocks: unknown[] = [section(lines.join('\n'))];

  if (event.fields?.length) {
    const fields = event.fields.slice(0, 10).map((f) => ({
      type: 'mrkdwn',
      text: `*${slackText(f.label, 60)}:* ${slackText(f.value, 200)}`,
    }));
    blocks.push({ type: 'section', fields });
  }

  if (event.href && appBaseUrl) {
    const safeBase = appBaseUrl.replace(/\/$/, '');
    const safePath = event.href.startsWith('/') ? event.href : `/${event.href}`;
    const link = `${safeBase}${safePath}`;
    const elements: unknown[] = [
      {
        type: 'button',
        text: { type: 'plain_text', text: 'Open in Taisha' },
        url: link,
      },
    ];

    if (event.eventType === 'task_created' || event.eventType === 'task_due') {
      elements.push(button('Mark done', 'slack_task_complete', event.resourceId ?? '', 'primary'));
    }
    if (event.eventType === 'recording_submitted' && event.resourceId) {
      elements.push(button('Approve', 'slack_recording_approve', event.resourceId, 'primary'));
      elements.push(button('Request changes', 'slack_recording_changes', event.resourceId));
    }

    blocks.push(actions(elements));
  }

  blocks.push(
    context(
      `Taisha · ${event.eventType.replace(/_/g, ' ')}${
        event.occurredAt ? ` · ${slackText(event.occurredAt, 40)}` : ''
      }`,
    ),
  );

  return { text: title, blocks };
}

export function buildTaskListMessage(
  tasks: Array<{ id: string; title: string; status: string; due_at?: string | null }>,
): { text: string; blocks: unknown[] } {
  if (!tasks.length) {
    return { text: 'No open tasks in this workspace.', blocks: [section('No open tasks in this workspace.')] };
  }
  const blocks: unknown[] = [section(`*Open tasks (${tasks.length})*`)];
  for (const task of tasks.slice(0, 10)) {
    blocks.push(
      section(
        `• *${slackText(task.title, 140)}* — \`${slackText(task.status, 30)}\`${
          task.due_at ? ` · due ${slackText(task.due_at.slice(0, 10), 20)}` : ''
        }`,
      ),
    );
    blocks.push(
      actions([button('Mark done', 'slack_task_complete', task.id, 'primary')]),
    );
  }
  return { text: `Open tasks (${tasks.length})`, blocks };
}

export function buildRecordingListMessage(
  versions: Array<{ id: string; label: string; status: string }>,
): { text: string; blocks: unknown[] } {
  if (!versions.length) {
    return {
      text: 'No recording versions awaiting review.',
      blocks: [section('No recording versions awaiting review.')],
    };
  }
  const blocks: unknown[] = [section(`*Recordings awaiting review (${versions.length})*`)];
  for (const version of versions.slice(0, 8)) {
    blocks.push(section(`• *${slackText(version.label, 140)}* — \`${slackText(version.status, 30)}\``));
    blocks.push(
      actions([
        button('Approve', 'slack_recording_approve', version.id, 'primary'),
        button('Request changes', 'slack_recording_changes', version.id),
      ]),
    );
  }
  return { text: `Recordings awaiting review (${versions.length})`, blocks };
}
