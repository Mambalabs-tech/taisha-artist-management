/** Shared types and constants for the Taisha Slack integration. */

export const SLACK_API_BASE = 'https://slack.com/api';

/** Minimum bot scopes requested during OAuth install. */
export const SLACK_BOT_SCOPES = [
  'app_mentions:read',
  'channels:read',
  'chat:write',
  'chat:write.public',
  'commands',
  'groups:read',
  'im:history',
  'users:read',
] as const;

/** Notification categories that can be mapped to Slack channels. */
export const SLACK_EVENT_TYPES = [
  'task_created',
  'task_status_changed',
  'task_due',
  'task_commented',
  'project_created',
  'milestone_created',
  'recording_submitted',
  'recording_reviewed',
  'recording_review_reminder',
  'calendar_created',
  'calendar_reminder',
  'system_alert',
  'artist_daily_briefing',
] as const;

export type SlackEventType = (typeof SLACK_EVENT_TYPES)[number];

export function isSlackEventType(value: unknown): value is SlackEventType {
  return (
    typeof value === 'string' &&
    (SLACK_EVENT_TYPES as readonly string[]).includes(value)
  );
}

/**
 * Event categories a new channel mapping subscribes to by default.
 * Includes the event types used by the automatic cron jobs so a newly
 * added channel receives briefings and reminders without extra SQL.
 */
export const DEFAULT_SLACK_EVENT_TYPES: readonly SlackEventType[] = [
  'task_created',
  'task_due',
  'recording_submitted',
  'recording_reviewed',
  'calendar_reminder',
  'artist_daily_briefing',
];

export interface SlackConnection {
  id: string;
  account_id: string;
  team_id: string;
  team_name: string | null;
  app_id: string | null;
  bot_user_id: string | null;
  /** Decrypted bot token — server-only, never returned to clients. */
  bot_token: string;
  scopes: string[];
  ai_assistant_enabled: boolean;
  notifications_enabled: boolean;
  status: 'connected' | 'disconnected' | 'revoked' | 'error';
  installed_by_user_id: string | null;
  connected_at: string;
  last_sync_at: string | null;
  last_error: string | null;
}

export interface SlackChannelMapping {
  id: string;
  account_id: string;
  channel_id: string;
  channel_name: string | null;
  channel_type: 'channel' | 'group' | 'im' | 'mpim';
  event_types: SlackEventType[];
  is_default: boolean;
  is_active: boolean;
}

export interface SlackNotificationEvent {
  /** Stable identity for idempotency (hashed together with account id). */
  idempotencyKey: string;
  eventType: SlackEventType;
  title: string;
  body?: string;
  /** Optional deep link into the private workspace. */
  href?: string;
  /** Optional structured fields for the Slack Block Kit message. */
  fields?: Array<{ label: string; value: string }>;
  /** Optional interactive action context (e.g. task/recording id). */
  resourceId?: string;
  occurredAt?: string;
}

export interface SlackApiResult<T = Record<string, unknown>> {
  ok: boolean;
  data?: T;
  error?: string;
  status: number;
  retryAfterMs?: number;
}
