import { SLACK_API_BASE, type SlackApiResult } from './types';

/** Slack's documented post-message rate limit is ~1 msg/sec/channel. */
export const SLACK_API_RATE_LIMIT = { limit: 50, windowMs: 60_000 } as const;
export const SLACK_MAX_ATTEMPTS = 3;
export const SLACK_REQUEST_TIMEOUT_MS = 8_000;

export interface SlackClientOptions {
  token: string;
  apiBase?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  rateLimitCheck?: (key: string, opts: { limit: number; windowMs: number }) => { success: boolean };
  teamKey?: string;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

function retryAfterMs(headers: Headers, attempt: number): number {
  const raw = headers.get('retry-after');
  const seconds = raw ? Number(raw) : NaN;
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(30_000, Math.max(0, Math.round(seconds * 1000)));
  }
  return Math.min(30_000, 500 * Math.pow(2, attempt - 1));
}

/**
 * Minimal server-side Slack Web API client.
 *
 * - Enforces a per-team in-process rate budget before calling Slack.
 * - Retries 429 and 5xx responses (and transient network errors) up to
 *   SLACK_MAX_ATTEMPTS, honouring `Retry-After` with bounded backoff.
 * - Never throws for Slack API-level errors; callers inspect `ok`.
 */
export class SlackClient {
  private readonly token: string;
  private readonly apiBase: string;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly rateLimitCheck?: SlackClientOptions['rateLimitCheck'];
  private readonly teamKey: string;

  constructor(options: SlackClientOptions) {
    this.token = options.token;
    this.apiBase = options.apiBase ?? SLACK_API_BASE;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleep = options.sleep ?? defaultSleep;
    this.rateLimitCheck = options.rateLimitCheck;
    this.teamKey = options.teamKey ?? 'default';
  }

  async call<T = Record<string, unknown>>(
    method: string,
    body: Record<string, unknown> = {},
  ): Promise<SlackApiResult<T>> {
    if (this.rateLimitCheck) {
      const budget = this.rateLimitCheck(`slack-api:${this.teamKey}`, SLACK_API_RATE_LIMIT);
      if (!budget.success) {
        return { ok: false, error: 'rate_limited', status: 429, retryAfterMs: 1000 };
      }
    }

    const url = `${this.apiBase}/${method}`;
    let lastError = 'network_error';
    let lastStatus = 0;
    let lastRetryAfter: number | undefined;

    for (let attempt = 1; attempt <= SLACK_MAX_ATTEMPTS; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), SLACK_REQUEST_TIMEOUT_MS);
      try {
        const res = await this.fetchImpl(url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.token}`,
            'Content-Type': 'application/json; charset=utf-8',
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        clearTimeout(timeout);

        lastStatus = res.status;
        const payload = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
        } & T;

        if (res.status === 429 || res.status >= 500) {
          lastError = payload.error ?? (res.status === 429 ? 'rate_limited' : 'server_error');
          lastRetryAfter = retryAfterMs(res.headers, attempt);
          if (attempt < SLACK_MAX_ATTEMPTS) {
            await this.sleep(lastRetryAfter);
            continue;
          }
          return { ok: false, error: lastError, status: res.status, retryAfterMs: lastRetryAfter };
        }

        if (!payload.ok) {
          return { ok: false, error: payload.error ?? 'slack_api_error', status: res.status };
        }

        return { ok: true, data: payload, status: res.status };
      } catch (err) {
        clearTimeout(timeout);
        lastError = err instanceof Error ? err.message : 'network_error';
        lastStatus = 0;
        if (attempt < SLACK_MAX_ATTEMPTS) {
          await this.sleep(retryAfterMs(new Headers(), attempt));
          continue;
        }
      }
    }

    return { ok: false, error: lastError, status: lastStatus, retryAfterMs: lastRetryAfter };
  }

  postMessage(args: {
    channel: string;
    text: string;
    blocks?: unknown[];
    thread_ts?: string;
    metadata?: Record<string, unknown>;
  }) {
    return this.call<{ ts?: string; channel?: string }>('chat.postMessage', args);
  }

  updateMessage(args: { channel: string; ts: string; text: string; blocks?: unknown[] }) {
    return this.call<{ ts?: string }>('chat.update', args);
  }

  authTest() {
    return this.call<{
      user_id?: string;
      team_id?: string;
      team?: string;
    }>('auth.test');
  }

  listConversations(args: { types?: string; limit?: number; cursor?: string } = {}) {
    return this.call<{
      channels?: Array<{
        id: string;
        name?: string;
        is_channel?: boolean;
        is_group?: boolean;
        is_im?: boolean;
        is_mpim?: boolean;
        is_member?: boolean;
      }>;
      response_metadata?: { next_cursor?: string };
    }>('conversations.list', {
      types: args.types ?? 'public_channel,private_channel',
      limit: args.limit ?? 200,
      exclude_archived: true,
      ...(args.cursor ? { cursor: args.cursor } : {}),
    });
  }

  getUser(args: { user: string }) {
    return this.call<{
      user?: {
        id: string;
        name?: string;
        real_name?: string;
        profile?: { email?: string; display_name?: string };
      };
    }>('users.info', args);
  }

  revokeToken() {
    return this.call<{ revoked?: boolean }>('auth.revoke');
  }
}
