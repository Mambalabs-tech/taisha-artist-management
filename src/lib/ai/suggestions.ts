import type { SupabaseClient } from '@supabase/supabase-js';
import { loadAiConfig } from './config';
import { generateReply } from './generate';
import { checkRateLimit, RATE_LIMITS } from '@/lib/rate-limit';
import { slackText } from '@/lib/slack/blocks';
import { startOfDay, addDays, format } from 'date-fns';

interface SuggestionContext {
  openTasks: Array<{ id: string; title: string; status: string; priority: string | null; due_at: string | null }>;
  pendingRecordings: Array<{ id: string; label: string; status: string }>;
  todayEvents: Array<{ id: string; title: string; starts_at: string | null }>;
}

async function loadSuggestionContext(
  db: SupabaseClient,
  accountId: string,
  now: Date,
): Promise<SuggestionContext> {
  const todayStart = startOfDay(now);
  const tomorrowStart = addDays(todayStart, 1);

  const [tasks, recordings, events] = await Promise.all([
    db
      .from('artist_tasks')
      .select('id, title, status, priority, due_at')
      .eq('account_id', accountId)
      .in('status', ['backlog', 'todo', 'in_progress', 'under_review'])
      .is('archived_at', null)
      .order('due_at', { ascending: true, nullsFirst: false })
      .limit(20),
    db
      .from('artist_recording_versions')
      .select('id, label, status')
      .eq('account_id', accountId)
      .in('status', ['submitted', 'changes_requested'])
      .order('updated_at', { ascending: true })
      .limit(10),
    db
      .from('artist_calendar_events')
      .select('id, title, starts_at')
      .eq('account_id', accountId)
      .eq('status', 'scheduled')
      .gte('starts_at', todayStart.toISOString())
      .lt('starts_at', tomorrowStart.toISOString())
      .order('starts_at', { ascending: true })
      .limit(10),
  ]);

  return {
    openTasks: (tasks.data ?? []).map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      priority: t.priority ?? null,
      due_at: t.due_at ?? null,
    })),
    pendingRecordings: (recordings.data ?? []).map((r) => ({
      id: r.id,
      label: r.label,
      status: r.status,
    })),
    todayEvents: (events.data ?? []).map((e) => ({
      id: e.id,
      title: e.title,
      starts_at: e.starts_at ?? null,
    })),
  };
}

function buildSuggestionPrompt(
  context: SuggestionContext,
  question: string,
): string {
  const lines: string[] = [];
  lines.push('You are the Taisha Adika artist-management assistant.');
  lines.push('Suggest the most important next actions for the user based ONLY on the workspace context below.');
  lines.push('Be concise, actionable, and suitable for Slack.');
  lines.push('Do not invent facts or claim you can perform actions you cannot.');
  lines.push('');
  lines.push('Workspace context:');

  if (context.openTasks.length > 0) {
    lines.push('Open tasks:');
    for (const t of context.openTasks.slice(0, 10)) {
      const due = t.due_at ? ` · due ${format(new Date(t.due_at), 'MMM d h:mm a')}` : '';
      lines.push(`- ${slackText(t.title, 100)} [${t.status}]${due}`);
    }
  } else {
    lines.push('Open tasks: none');
  }

  if (context.pendingRecordings.length > 0) {
    lines.push('Recordings awaiting review:');
    for (const r of context.pendingRecordings.slice(0, 5)) {
      lines.push(`- ${slackText(r.label, 100)} [${r.status}]`);
    }
  } else {
    lines.push('Recordings awaiting review: none');
  }

  if (context.todayEvents.length > 0) {
    lines.push("Events today:");
    for (const e of context.todayEvents) {
      const when = e.starts_at ? ` · ${format(new Date(e.starts_at), 'h:mm a')}` : '';
      lines.push(`- ${slackText(e.title, 100)}${when}`);
    }
  } else {
    lines.push("Events today: none");
  }

  lines.push('');
  lines.push(`User question: ${question}`);
  lines.push('');
  lines.push('Reply with 2-4 prioritized, one-line suggestions.');

  return lines.join('\n');
}

/**
 * Generate AI-powered next-action suggestions for a workspace. Read-only:
 * the assistant never mutates tasks, recordings, or events. Rate-limited
 * per (account, user).
 */
export async function suggestNextActions(
  db: SupabaseClient,
  accountId: string,
  userId: string,
  question: string,
  now?: Date,
): Promise<{ ok: boolean; text: string; suggestions?: string[] }> {
  const ref = now ?? new Date();
  const budget = checkRateLimit(
    `slack-ai-suggest:${accountId}:${userId}`,
    RATE_LIMITS.aiDraft,
  );
  if (!budget.success) {
    return {
      ok: false,
      text: 'The suggestion engine is busy right now. Please try again in a minute.',
    };
  }

  const aiConfig = await loadAiConfig(db, accountId);
  if (!aiConfig) {
    return {
      ok: false,
      text: 'AI is not configured for this workspace. Ask an admin to configure an AI provider in Settings → Agent setup.',
    };
  }

  const context = await loadSuggestionContext(db, accountId, ref);
  const prompt = buildSuggestionPrompt(context, slackText(question, 2000));

  try {
    const result = await generateReply({
      config: aiConfig,
      systemPrompt: prompt,
      messages: [{ role: 'user', content: slackText(question, 2000) }],
    });

    const suggestions: string[] = [];
    const raw = result.text || '';
    for (const line of raw.split('\n')) {
      const trimmed = line.replace(/^[-•*]\s*/, '').trim();
      if (trimmed.length > 0) suggestions.push(trimmed);
    }

    return {
      ok: true,
      text: slackText(raw, 2500) || 'I could not generate suggestions right now.',
      suggestions: suggestions.length > 0 ? suggestions : undefined,
    };
  } catch (err) {
    console.error('[ai suggestions] generation failed:', err);
    return {
      ok: false,
      text: 'The suggestion engine could not reply right now. Please try again shortly.',
    };
  }
}
