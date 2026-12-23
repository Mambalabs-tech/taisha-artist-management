import type { SupabaseClient } from '@supabase/supabase-js';
import { loadAiConfig } from '@/lib/ai/config';
import { generateReply } from '@/lib/ai/generate';
import { checkRateLimit, RATE_LIMITS } from '@/lib/rate-limit';
import { resolveMappedSlackUser, resolveSlackUserWorkspaceRole } from './connections';
import { slackText } from './blocks';
import type { SlackConnection } from './types';

export interface SlackAssistantReply {
  ok: boolean;
  text: string;
}

const MAX_CONTEXT_ROWS = 12;

async function loadAccountContext(
  db: SupabaseClient,
  accountId: string,
): Promise<string> {
  const sections: string[] = [];
  const [projects, tasks, events, versions] = await Promise.all([
    db.from('artist_projects').select('title, status').eq('account_id', accountId).limit(MAX_CONTEXT_ROWS),
    db.from('artist_tasks').select('title, status, due_at').eq('account_id', accountId).limit(MAX_CONTEXT_ROWS),
    db.from('artist_calendar_events').select('title, status, starts_at').eq('account_id', accountId).limit(MAX_CONTEXT_ROWS),
    db.from('artist_recording_versions').select('label, status').eq('account_id', accountId).limit(MAX_CONTEXT_ROWS),
  ]);

  const list = (label: string, result: { error: unknown; data: Array<Record<string, unknown>> | null }, format: (row: Record<string, unknown>) => string) => {
    if (result.error || !result.data?.length) return;
    sections.push(
      `${label}:\n${result.data.slice(0, MAX_CONTEXT_ROWS).map(format).join('\n')}`,
    );
  };

  list('Projects', projects as { error: unknown; data: Array<Record<string, unknown>> | null }, (r) => `- ${String(r.title)} (${String(r.status)})`);
  list('Tasks', tasks as { error: unknown; data: Array<Record<string, unknown>> | null }, (r) => `- ${String(r.title)} (${String(r.status)}${r.due_at ? `, due ${r.due_at}` : ''})`);
  list('Calendar events', events as { error: unknown; data: Array<Record<string, unknown>> | null }, (r) => `- ${String(r.title)} (${String(r.status)}, ${r.starts_at})`);
  list('Recording versions', versions as { error: unknown; data: Array<Record<string, unknown>> | null }, (r) => `- ${String(r.label)} (${String(r.status)})`);

  return sections.join('\n\n') || 'No workspace records are available.';
}

/**
 * Answer a Slack question using the account's own AI configuration and
 * account-scoped context. Read-only by design: the assistant never
 * mutates projects, tasks, recordings, or calendar events. Mutations
 * require explicit interactive actions from an authorized workspace member.
 */
export async function answerSlackQuestion(
  db: SupabaseClient,
  connection: SlackConnection,
  args: { slackUserId: string; text: string },
): Promise<SlackAssistantReply> {
  if (!connection.ai_assistant_enabled || connection.status !== 'connected') {
    return { ok: false, text: 'The Taisha Slack assistant is not enabled for this workspace.' };
  }

  const budget = checkRateLimit(
    `slack-ai:${connection.team_id}:${args.slackUserId}`,
    RATE_LIMITS.aiDraft,
  );
  if (!budget.success) {
    return { ok: false, text: 'The assistant is busy right now. Please try again in a minute.' };
  }

  const mappedUserId = await resolveMappedSlackUser(
    db,
    connection.account_id,
    args.slackUserId,
  );
  if (!mappedUserId) {
    return {
      ok: false,
      text: 'Link your Slack account to a Taisha workspace member in Settings → Integrations before using the assistant.',
    };
  }
  const role = await resolveSlackUserWorkspaceRole(db, connection.account_id, mappedUserId);
  if (!role) {
    return { ok: false, text: 'Your Taisha membership is not active in this workspace.' };
  }

  const aiConfig = await loadAiConfig(db, connection.account_id);
  if (!aiConfig) {
    return { ok: false, text: 'AI is not configured for this workspace. Ask an admin to configure an AI provider.' };
  }

  const context = await loadAccountContext(db, connection.account_id);
  const systemPrompt = [
    'You are the Taisha Adika artist-management assistant replying inside Slack.',
    'Answer only using the workspace context provided below. Never invent names, dates, or facts.',
    'You have read-only access: do not claim you created, edited, or sent anything.',
    'Keep replies concise and suitable for Slack.',
    '',
    `Workspace context:\n${context}`,
  ].join('\n');

  try {
    const result = await generateReply({
      config: aiConfig,
      systemPrompt,
      messages: [{ role: 'user', content: slackText(args.text, 2000) }],
    });
    const text = result.handoff
      ? `${slackText(result.text, 2500)}\n\n_A human teammate should follow up on this._`
      : slackText(result.text, 2500);
    return { ok: true, text: text || 'I could not generate a reply.' };
  } catch (err) {
    console.error('[slack assistant] generation failed:', err);
    return { ok: false, text: 'The assistant could not reply right now. Please try again shortly.' };
  }
}
