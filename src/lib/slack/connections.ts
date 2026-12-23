import type { SupabaseClient } from '@supabase/supabase-js';
import { decrypt } from '@/lib/whatsapp/encryption';
import {
  defaultArtistWorkspaceRole,
  isArtistWorkspaceRole,
  type ArtistWorkspaceRole,
} from '@/lib/artist-workspace/roles';
import type { SlackChannelMapping, SlackConnection, SlackEventType } from './types';

const CONNECTION_COLUMNS =
  'id, account_id, team_id, team_name, app_id, bot_user_id, bot_token, scopes, ai_assistant_enabled, notifications_enabled, status, installed_by_user_id, connected_at, last_sync_at, last_error';

type ConnectionRow = Omit<SlackConnection, 'bot_token'> & { bot_token: string };

function hydrateConnection(row: ConnectionRow): SlackConnection {
  return {
    ...row,
    bot_token: decrypt(row.bot_token),
    scopes: Array.isArray(row.scopes) ? row.scopes : [],
  };
}

/** Load a decrypted Slack connection for an account, or null if absent. */
export async function loadAccountSlackConnection(
  db: SupabaseClient,
  accountId: string,
): Promise<SlackConnection | null> {
  const { data, error } = await db
    .from('slack_connections')
    .select(CONNECTION_COLUMNS)
    .eq('account_id', accountId)
    .maybeSingle();
  if (error || !data) return null;
  return hydrateConnection(data as ConnectionRow);
}

/** Resolve an inbound Slack team_id to its account and decrypted token. */
export async function loadSlackConnectionByTeam(
  db: SupabaseClient,
  teamId: string,
): Promise<SlackConnection | null> {
  const { data, error } = await db
    .from('slack_connections')
    .select(CONNECTION_COLUMNS)
    .eq('team_id', teamId)
    .eq('status', 'connected')
    .maybeSingle();
  if (error || !data) return null;
  return hydrateConnection(data as ConnectionRow);
}

/** Public (token-free) connection details for Settings UI. */
export function publicSlackConnection(connection: SlackConnection | null) {
  if (!connection) return null;
  const { id, account_id, team_id, team_name, app_id, bot_user_id, scopes, ai_assistant_enabled, notifications_enabled, status, installed_by_user_id, connected_at, last_sync_at, last_error } = connection;
  return { id, account_id, team_id, team_name, app_id, bot_user_id, scopes, ai_assistant_enabled, notifications_enabled, status, installed_by_user_id, connected_at, last_sync_at, last_error };
}

/** Load the channel mappings for an account. */
export async function loadSlackChannelMappings(
  db: SupabaseClient,
  accountId: string,
): Promise<SlackChannelMapping[]> {
  const { data, error } = await db
    .from('slack_channel_mappings')
    .select('id, account_id, channel_id, channel_name, channel_type, event_types, is_default, is_active')
    .eq('account_id', accountId)
    .eq('is_active', true);
  if (error) return [];
  return (data ?? []) as SlackChannelMapping[];
}

/** Resolve the channels subscribed to a specific notification category. */
export function channelsForEvent(
  mappings: SlackChannelMapping[],
  eventType: SlackEventType,
): SlackChannelMapping[] {
  return mappings.filter(
    (mapping) =>
      mapping.is_active &&
      (mapping.event_types.includes(eventType) || mapping.is_default),
  );
}

/** Resolve the workspace role of a Taisha user mapped to a Slack member. */
export async function resolveSlackUserWorkspaceRole(
  db: SupabaseClient,
  accountId: string,
  userId: string,
): Promise<ArtistWorkspaceRole | null> {
  const { data: profile, error: profileError } = await db
    .from('profiles')
    .select('account_id, account_role')
    .eq('user_id', userId)
    .eq('account_id', accountId)
    .maybeSingle();
  if (profileError || !profile) return null;

  const accountRole = profile.account_role as
    | 'owner'
    | 'admin'
    | 'agent'
    | 'viewer';
  if (accountRole === 'owner' || accountRole === 'admin') return 'manager';

  const { data: override } = await db
    .from('artist_workspace_roles')
    .select('role')
    .eq('account_id', accountId)
    .eq('user_id', userId)
    .maybeSingle();

  if (!override) return defaultArtistWorkspaceRole(accountRole);
  return isArtistWorkspaceRole(override.role) ? override.role : null;
}

/** Look up the Taisha user id for a Slack member in this account. */
export async function resolveMappedSlackUser(
  db: SupabaseClient,
  accountId: string,
  slackUserId: string,
): Promise<string | null> {
  const { data, error } = await db
    .from('slack_user_mappings')
    .select('user_id')
    .eq('account_id', accountId)
    .eq('slack_user_id', slackUserId)
    .maybeSingle();
  if (error || !data) return null;
  return data.user_id as string;
}

/** Look up the Slack member id for a Taisha user in this account. */
export async function resolveSlackUserId(
  db: SupabaseClient,
  accountId: string,
  userId: string,
): Promise<string | null> {
  const { data, error } = await db
    .from('slack_user_mappings')
    .select('slack_user_id')
    .eq('account_id', accountId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error || !data) return null;
  return data.slack_user_id as string;
}
