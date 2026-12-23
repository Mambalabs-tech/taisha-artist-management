import type { SupabaseClient } from '@supabase/supabase-js';
import { checkRateLimit } from '@/lib/rate-limit';
import { buildNotificationMessage } from './blocks';
import { SlackClient } from './client';
import { channelsForEvent, loadAccountSlackConnection, loadSlackChannelMappings } from './connections';
import { slackEventKey } from './signature';
import type { SlackConnection, SlackNotificationEvent } from './types';

export const SLACK_MAX_DELIVERY_ATTEMPTS = 5;
export const SLACK_RETRY_BASE_MS = 30_000;

export interface SlackDeliveryOptions {
  clientFactory?: (connection: SlackConnection) => SlackClient;
  appBaseUrl?: string;
  now?: () => Date;
}

type DeliveryRow = {
  id: string;
  account_id: string;
  event_key: string;
  event_type: string;
  channel_id: string | null;
  status: string;
  attempts: number;
  last_error: string | null;
  slack_ts: string | null;
  next_retry_at: string | null;
  sent_at: string | null;
};

function defaultClientFactory(connection: SlackConnection): SlackClient {
  return new SlackClient({
    token: connection.bot_token,
    teamKey: connection.team_id,
    rateLimitCheck: checkRateLimit,
  });
}

function nextRetryDelay(attempts: number, retryAfterMs?: number): number {
  const backoff = Math.min(15 * 60_000, SLACK_RETRY_BASE_MS * Math.pow(2, Math.max(0, attempts - 1)));
  return Math.max(backoff, retryAfterMs ?? 0);
}

export interface SlackDeliveryResult {
  status: 'sent' | 'failed' | 'skipped' | 'redirect';
  channels: string[];
  error?: string;
}

/**
 * Idempotently deliver a workspace notification to all channels mapped
 * to the event type. The `(account_id, event_key)` unique index prevents
 * duplicate sends for the same underlying domain event.
 *
 * Never throws: Slack failures are recorded on the delivery row for
 * bounded retries instead of bubbling into the caller's transaction.
 */
export async function deliverSlackNotification(
  db: SupabaseClient,
  connection: SlackConnection,
  event: SlackNotificationEvent,
  options: SlackDeliveryOptions = {},
): Promise<SlackDeliveryResult> {
  const now = options.now?.() ?? new Date();
  const eventKey = event.idempotencyKey || slackEventKey({
    accountId: connection.account_id,
    eventType: event.eventType,
    resourceId: event.resourceId,
    discriminator: event.title,
  });

  if (!connection.notifications_enabled || connection.status !== 'connected') {
    return { status: 'skipped', channels: [], error: 'connection_inactive' };
  }

  const mappings = await loadSlackChannelMappings(db, connection.account_id);
  const targets = channelsForEvent(mappings, event.eventType);
  if (!targets.length) {
    return { status: 'skipped', channels: [], error: 'no_channel_mapping' };
  }

  const { data: existing, error: lookupError } = await db
    .from('slack_event_deliveries')
    .select('id, account_id, event_key, event_type, channel_id, status, attempts, last_error, slack_ts, next_retry_at, sent_at')
    .eq('account_id', connection.account_id)
    .eq('event_key', eventKey)
    .maybeSingle();

  if (lookupError) {
    return { status: 'failed', channels: [], error: 'delivery_lookup_failed' };
  }
  if (existing?.status === 'sent') {
    return { status: 'skipped', channels: [], error: 'duplicate_event' };
  }

  const attempts = (existing?.attempts ?? 0) + 1;
  if (existing && existing.status === 'failed' && attempts > SLACK_MAX_DELIVERY_ATTEMPTS) {
    return { status: 'failed', channels: [], error: 'max_attempts_exceeded' };
  }

  const payload = {
    title: event.title,
    body: event.body ?? null,
    href: event.href ?? null,
    fields: event.fields ?? [],
    resourceId: event.resourceId ?? null,
    occurredAt: event.occurredAt ?? now.toISOString(),
  };

  let row: DeliveryRow | null = existing as DeliveryRow | null;
  if (!row) {
    const { data: inserted, error: insertError } = await db
      .from('slack_event_deliveries')
      .insert({
        account_id: connection.account_id,
        event_key: eventKey,
        event_type: event.eventType,
        channel_id: targets[0].channel_id,
        payload,
        status: 'pending',
        attempts: 0,
      })
      .select('id, account_id, event_key, event_type, channel_id, status, attempts, last_error, slack_ts, next_retry_at, sent_at')
      .maybeSingle();
    if (insertError) {
      // Unique violation means a concurrent worker claimed this event.
      if (insertError.code === '23505') {
        return { status: 'skipped', channels: [], error: 'duplicate_event' };
      }
      return { status: 'failed', channels: [], error: 'delivery_insert_failed' };
    }
    row = inserted as DeliveryRow | null;
  }

  const client = (options.clientFactory ?? defaultClientFactory)(connection);
  const message = buildNotificationMessage(event, options.appBaseUrl);
  const sentChannels: string[] = [];
  let lastError: string | undefined;
  let retryAfterMs: number | undefined;
  let firstTs: string | null = null;

  for (const target of targets) {
    const result = await client.postMessage({
      channel: target.channel_id,
      text: message.text,
      blocks: message.blocks,
    });
    if (result.ok) {
      sentChannels.push(target.channel_id);
      firstTs ||= result.data?.ts ?? null;
    } else {
      lastError = result.error ?? 'slack_api_error';
      if (result.retryAfterMs) retryAfterMs = Math.max(retryAfterMs ?? 0, result.retryAfterMs);
    }
  }

  const allSent = sentChannels.length === targets.length;
  const status = allSent ? 'sent' : 'failed';
  const nextRetryAt = allSent
    ? null
    : new Date(now.getTime() + nextRetryDelay(attempts, retryAfterMs)).toISOString();

  await db
    .from('slack_event_deliveries')
    .update({
      status,
      attempts,
      last_error: allSent ? null : (lastError ?? 'slack_api_error').slice(0, 500),
      slack_ts: firstTs,
      next_retry_at: nextRetryAt,
      sent_at: allSent ? now.toISOString() : null,
      updated_at: now.toISOString(),
    })
    .eq('id', row!.id);

  return {
    status,
    channels: sentChannels,
    error: allSent ? undefined : (lastError ?? 'slack_api_error'),
  };
}

/**
 * Process due delivery retries. Bounded per run; safe for cron invocation.
 * Returns counts for observability.
 */
export async function retryPendingSlackDeliveries(
  db: SupabaseClient,
  options: SlackDeliveryOptions & { limit?: number } = {},
): Promise<{ processed: number; sent: number; failed: number }> {
  const now = options.now?.() ?? new Date();
  const { data: rows, error } = await db
    .from('slack_event_deliveries')
    .select('id, account_id, event_key, event_type, channel_id, status, attempts, last_error, slack_ts, next_retry_at, sent_at, payload')
    .in('status', ['pending', 'failed'])
    .or(`next_retry_at.is.null,next_retry_at.lte.${now.toISOString()}`)
    .limit(options.limit ?? 25);
  if (error || !rows?.length) return { processed: 0, sent: 0, failed: 0 };

  let sent = 0;
  let failed = 0;
  for (const row of rows as Array<DeliveryRow & { payload: Record<string, unknown> }>) {
    const connection = await loadAccountSlackConnection(db, row.account_id);
    if (!connection || connection.status !== 'connected') continue;

    const event: SlackNotificationEvent = {
      idempotencyKey: row.event_key,
      eventType: row.event_type as SlackNotificationEvent['eventType'],
      title: String(row.payload?.title ?? row.event_type),
      body: typeof row.payload?.body === 'string' ? row.payload.body : undefined,
      href: typeof row.payload?.href === 'string' ? row.payload.href : undefined,
      resourceId:
        typeof row.payload?.resourceId === 'string' ? row.payload.resourceId : undefined,
      occurredAt:
        typeof row.payload?.occurredAt === 'string' ? row.payload.occurredAt : undefined,
    };
    const result = await deliverSlackNotification(db, connection, event, options);
    if (result.status === 'sent') sent += 1;
    else if (result.status === 'failed') failed += 1;
  }

  return { processed: rows.length, sent, failed };
}
