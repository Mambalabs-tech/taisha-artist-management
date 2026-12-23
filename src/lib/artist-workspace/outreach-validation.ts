import { UUID_PATTERN } from './work-item-validation';

export const CORRESPONDENCE_CHANNELS = [
  'email',
  'call',
  'meeting',
  'in_person',
  'note',
  'other',
] as const;

export const CORRESPONDENCE_DIRECTIONS = [
  'inbound',
  'outbound',
  'internal',
  'not_applicable',
] as const;

export const FOLLOW_UP_STATUSES = [
  'pending',
  'completed',
  'cancelled',
] as const;

export const OUTREACH_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;

export type CorrespondenceChannel = (typeof CORRESPONDENCE_CHANNELS)[number];
export type CorrespondenceDirection =
  (typeof CORRESPONDENCE_DIRECTIONS)[number];
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number];
export type OutreachPriority = (typeof OUTREACH_PRIORITIES)[number];

export interface CorrespondenceInput {
  contact_id: string;
  conversation_id?: string | null;
  deal_id?: string | null;
  channel: CorrespondenceChannel;
  direction: CorrespondenceDirection;
  subject?: string | null;
  summary: string;
  occurred_at?: string;
}

export interface FollowUpInput {
  contact_id: string;
  conversation_id?: string | null;
  deal_id?: string | null;
  title: string;
  notes?: string | null;
  priority: OutreachPriority;
  due_at: string;
}

type ParseResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      error: 'invalid_input' | 'title_required' | 'summary_required';
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseOptionalUuid(
  value: unknown
): { ok: true; value: string | null | undefined } | { ok: false } {
  if (value === undefined || value === null) return { ok: true, value };
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    return { ok: false };
  }
  return { ok: true, value };
}

function parseTimestamp(
  value: unknown
): { ok: true; value: string } | { ok: false } {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    return { ok: false };
  }
  return { ok: true, value: new Date(value).toISOString() };
}

function parseSubject(
  value: unknown
): { ok: true; value: string | null | undefined } | { ok: false } {
  if (value === undefined || value === null) return { ok: true, value };
  if (typeof value !== 'string' || value.length > 200) return { ok: false };
  return { ok: true, value: value.trim() || null };
}

function parseNotes(
  value: unknown
): { ok: true; value: string | null | undefined } | { ok: false } {
  if (value === undefined || value === null) return { ok: true, value };
  if (typeof value !== 'string' || value.length > 5000) return { ok: false };
  return { ok: true, value: value.trim() || null };
}

export function parseCorrespondenceInput(
  input: unknown
): ParseResult<CorrespondenceInput> {
  if (!isRecord(input)) return { ok: false, error: 'invalid_input' };
  const allowed = new Set([
    'contact_id',
    'conversation_id',
    'deal_id',
    'channel',
    'direction',
    'subject',
    'summary',
    'occurred_at',
  ]);
  if (Object.keys(input).some((key) => !allowed.has(key))) {
    return { ok: false, error: 'invalid_input' };
  }

  const { contact_id: contactId } = input;
  const conversation = parseOptionalUuid(input.conversation_id);
  const deal = parseOptionalUuid(input.deal_id);
  const subject = parseSubject(input.subject);
  const channel = CORRESPONDENCE_CHANNELS.find(
    (candidate) => candidate === input.channel
  );
  const direction = CORRESPONDENCE_DIRECTIONS.find(
    (candidate) => candidate === input.direction
  );
  if (
    typeof contactId !== 'string' ||
    !UUID_PATTERN.test(contactId) ||
    !conversation.ok ||
    !deal.ok ||
    !subject.ok ||
    !channel ||
    !direction
  ) {
    return { ok: false, error: 'invalid_input' };
  }
  if (typeof input.summary !== 'string') {
    return { ok: false, error: 'summary_required' };
  }
  const summary = input.summary.trim();
  if (!summary) return { ok: false, error: 'summary_required' };
  if (summary.length > 5000) return { ok: false, error: 'invalid_input' };

  const occurredAt =
    input.occurred_at === undefined
      ? undefined
      : parseTimestamp(input.occurred_at);
  if (occurredAt && !occurredAt.ok) {
    return { ok: false, error: 'invalid_input' };
  }

  return {
    ok: true,
    value: {
      contact_id: contactId,
      conversation_id: conversation.value,
      deal_id: deal.value,
      channel,
      direction,
      subject: subject.value,
      summary,
      ...(occurredAt?.ok ? { occurred_at: occurredAt.value } : {}),
    },
  };
}

export function parseFollowUpInput(input: unknown): ParseResult<FollowUpInput> {
  if (!isRecord(input)) return { ok: false, error: 'invalid_input' };
  const allowed = new Set([
    'contact_id',
    'conversation_id',
    'deal_id',
    'title',
    'notes',
    'priority',
    'due_at',
  ]);
  if (Object.keys(input).some((key) => !allowed.has(key))) {
    return { ok: false, error: 'invalid_input' };
  }

  const { contact_id: contactId } = input;
  const conversation = parseOptionalUuid(input.conversation_id);
  const deal = parseOptionalUuid(input.deal_id);
  const notes = parseNotes(input.notes);
  const priority = OUTREACH_PRIORITIES.find(
    (candidate) => candidate === input.priority
  );
  const dueAt = parseTimestamp(input.due_at);
  if (
    typeof contactId !== 'string' ||
    !UUID_PATTERN.test(contactId) ||
    !conversation.ok ||
    !deal.ok ||
    !notes.ok ||
    !priority ||
    !dueAt.ok
  ) {
    return { ok: false, error: 'invalid_input' };
  }
  if (typeof input.title !== 'string' || !input.title.trim()) {
    return { ok: false, error: 'title_required' };
  }
  const title = input.title.trim();
  if (title.length > 200) return { ok: false, error: 'invalid_input' };

  return {
    ok: true,
    value: {
      contact_id: contactId,
      conversation_id: conversation.value,
      deal_id: deal.value,
      title,
      notes: notes.value,
      priority,
      due_at: dueAt.value,
    },
  };
}

export function parseFollowUpStatus(
  input: unknown
): ParseResult<{ status: FollowUpStatus }> {
  if (!isRecord(input) || Object.keys(input).length !== 1) {
    return { ok: false, error: 'invalid_input' };
  }
  const status = FOLLOW_UP_STATUSES.find(
    (candidate) => candidate === input.status
  );
  return status
    ? { ok: true, value: { status } }
    : { ok: false, error: 'invalid_input' };
}
