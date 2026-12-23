import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Records an inbound Slack event for idempotent processing. Returns
 * false when the (team_id, event_id) has already been seen, so callers
 * can skip redundant work.
 */
export async function upsertSlackInboundEvent(
  db: SupabaseClient,
  teamId: string,
  eventId: string,
  eventType: string,
  payload: Record<string, unknown>,
): Promise<boolean> {
  const { data, error } = await db
    .from('slack_inbound_events')
    .insert({
      team_id: teamId,
      event_id: eventId,
      event_type: eventType,
      payload,
      status: 'received',
    })
    .select('id')
    .maybeSingle()

  if (error) {
    // Unique violation on (team_id, event_id) means a duplicate event.
    if (error.code === '23505') return false
    throw error
  }

  return Boolean(data)
}
