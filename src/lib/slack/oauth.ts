import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { checkRateLimit, RATE_LIMITS } from '@/lib/rate-limit';
import { SlackClient } from './client';
import { SLACK_API_BASE, SLACK_BOT_SCOPES } from './types';

export const SLACK_OAUTH_AUTHORIZE_URL = 'https://slack.com/oauth/v2/authorize';
export const SLACK_OAUTH_TOKEN_URL = `${SLACK_API_BASE}/oauth.v2.access`;
export const SLACK_OAUTH_STATE_TTL_MS = 10 * 60_000;

export class SlackOAuthError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'SlackOAuthError';
    this.status = status;
  }
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new SlackOAuthError(`${name} is not configured`, 503);
  return value;
}

export function slackRedirectUri(): string {
  const base = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (base) return `${base.replace(/\/$/, '')}/api/slack/oauth/callback`;
  return requireEnv('SLACK_REDIRECT_URI');
}

export function slackOAuthConfigured(): boolean {
  return Boolean(
    process.env.SLACK_CLIENT_ID?.trim() &&
      process.env.SLACK_CLIENT_SECRET?.trim() &&
      process.env.SLACK_SIGNING_SECRET?.trim(),
  );
}

/** Create a single-use OAuth state bound to the initiating account/user. */
export async function createSlackOAuthState(
  db: SupabaseClient,
  args: { accountId: string; userId: string; redirectTo?: string },
): Promise<string> {
  const state = crypto.randomBytes(32).toString('hex');
  const { error } = await db.from('slack_oauth_states').insert({
    state,
    account_id: args.accountId,
    user_id: args.userId,
    redirect_to: args.redirectTo ?? null,
    expires_at: new Date(Date.now() + SLACK_OAUTH_STATE_TTL_MS).toISOString(),
  });
  if (error) throw new SlackOAuthError('Could not start Slack authorization', 500);
  return state;
}

/**
 * Atomically consume an OAuth state. Returns the bound account/user or
 * null if the state is unknown, expired, or already used.
 */
export async function consumeSlackOAuthState(
  db: SupabaseClient,
  state: string,
): Promise<{ account_id: string; user_id: string; redirect_to: string | null } | null> {
  if (!/^[0-9a-f]{64}$/.test(state)) return null;
  const { data, error } = await db
    .from('slack_oauth_states')
    .delete()
    .eq('state', state)
    .gt('expires_at', new Date().toISOString())
    .select('account_id, user_id, redirect_to')
    .maybeSingle();
  if (error) throw new SlackOAuthError('Could not validate Slack authorization state', 500);
  return (data as { account_id: string; user_id: string; redirect_to: string | null } | null) ?? null;
}

export function buildSlackAuthorizeUrl(state: string): string {
  const clientId = requireEnv('SLACK_CLIENT_ID');
  const url = new URL(SLACK_OAUTH_AUTHORIZE_URL);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('scope', SLACK_BOT_SCOPES.join(','));
  url.searchParams.set('redirect_uri', slackRedirectUri());
  url.searchParams.set('state', state);
  return url.toString();
}

export interface SlackOAuthTokenResult {
  accessToken: string;
  teamId: string;
  teamName: string | null;
  botUserId: string | null;
  appId: string | null;
  scopes: string[];
}

/** Exchange a one-time OAuth code for a workspace bot token. */
export async function exchangeSlackCode(
  code: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SlackOAuthTokenResult> {
  const clientId = requireEnv('SLACK_CLIENT_ID');
  const clientSecret = requireEnv('SLACK_CLIENT_SECRET');

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    redirect_uri: slackRedirectUri(),
  });

  const res = await fetchImpl(SLACK_OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!res.ok) {
    throw new SlackOAuthError('Slack token exchange failed', 502);
  }
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    access_token?: string;
    token?: { access_token?: string; scopes?: string };
    scope?: string;
    bot_user_id?: string;
    app_id?: string;
    team?: { id?: string; name?: string };
  };

  const accessToken = payload.access_token ?? payload.token?.access_token;
  const teamId = payload.team?.id;
  if (!payload.ok || !accessToken || !teamId) {
    throw new SlackOAuthError(payload.error ?? 'Slack token exchange was rejected', 502);
  }

  const scopes = (payload.scope ?? payload.token?.scopes ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    accessToken,
    teamId,
    teamName: payload.team?.name ?? null,
    botUserId: payload.bot_user_id ?? null,
    appId: payload.app_id ?? null,
    scopes,
  };
}

/** Verify a bot token with Slack `auth.test` before persisting it. */
export async function verifySlackBotToken(
  accessToken: string,
  fetchImpl?: typeof fetch,
): Promise<{ teamId: string; teamName: string | null; botUserId: string | null }> {
  const client = new SlackClient({ token: accessToken, fetchImpl });
  const result = await client.authTest();
  if (!result.ok || !result.data?.team_id) {
    throw new SlackOAuthError('Slack bot token verification failed', 502);
  }
  return {
    teamId: result.data.team_id,
    teamName: result.data.team ?? null,
    botUserId: result.data.user_id ?? null,
  };
}

/** Revoke a bot token on Slack during disconnect. Best-effort. */
export async function revokeSlackBotToken(
  accessToken: string,
  fetchImpl?: typeof fetch,
): Promise<boolean> {
  const client = new SlackClient({ token: accessToken, fetchImpl });
  const result = await client.revokeToken();
  return result.ok;
}

/** Rate limiter key helper for OAuth initiation (per user). */
export function slackAdminRateLimit(userId: string) {
  return checkRateLimit(`slack-oauth:${userId}`, RATE_LIMITS.adminAction);
}
