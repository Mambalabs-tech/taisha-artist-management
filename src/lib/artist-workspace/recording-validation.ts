import { UUID_PATTERN } from './work-item-validation';

export const RECORDING_SONG_STATUSES = [
  'writing',
  'preproduction',
  'recording',
  'mixing',
  'mastering',
  'completed',
  'archived',
] as const;

export const RECORDING_SESSION_TYPES = [
  'writing',
  'rehearsal',
  'recording',
  'mixing',
  'mastering',
  'other',
] as const;

export const RECORDING_SESSION_STATUSES = [
  'planned',
  'in_progress',
  'completed',
  'cancelled',
] as const;

export const RECORDING_VERSION_STATUSES = [
  'draft',
  'submitted',
  'approved',
  'changes_requested',
] as const;

export type RecordingSongStatus = (typeof RECORDING_SONG_STATUSES)[number];
export type RecordingSessionType = (typeof RECORDING_SESSION_TYPES)[number];
export type RecordingSessionStatus =
  (typeof RECORDING_SESSION_STATUSES)[number];
export type RecordingVersionStatus =
  (typeof RECORDING_VERSION_STATUSES)[number];
export type RecordingVersionAction = 'submit' | 'approve' | 'changes_requested';

export interface RecordingSongInput {
  title: string;
  description: string | null;
  project_id: string | null;
}

export interface RecordingSessionInput {
  song_id: string;
  title: string;
  session_type: RecordingSessionType;
  starts_at: string | null;
  ends_at: string | null;
  location: string | null;
  notes: string | null;
}

export interface RecordingVersionInput {
  song_id: string;
  session_id: string | null;
  label: string;
  notes: string | null;
}

type ParseResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      error: 'invalid_input' | 'title_required' | 'label_required';
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseOptionalUuid(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === '') return null;
  return typeof value === 'string' && UUID_PATTERN.test(value)
    ? value
    : undefined;
}

function parseOptionalText(value: unknown, maxLength: number) {
  if (value === undefined || value === null) {
    return { ok: true as const, value: null };
  }
  if (typeof value !== 'string' || value.length > maxLength) {
    return { ok: false as const, value: null };
  }
  return { ok: true as const, value: value.trim() || null };
}

function parseOptionalTimestamp(
  value: unknown
): { ok: true; value: string | null } | { ok: false } {
  if (value === undefined || value === null || value === '') {
    return { ok: true, value: null };
  }
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(
      value
    )
  ) {
    return { ok: false };
  }
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime())
    ? { ok: true, value: parsed.toISOString() }
    : { ok: false };
}

function hasOnlyFields(value: Record<string, unknown>, fields: string[]) {
  const allowed = new Set(fields);
  return Object.keys(value).every((key) => allowed.has(key));
}

export function parseRecordingSongInput(
  input: unknown
): ParseResult<RecordingSongInput> {
  if (!isRecord(input)) return { ok: false, error: 'invalid_input' };
  if (!hasOnlyFields(input, ['title', 'description', 'project_id'])) {
    return { ok: false, error: 'invalid_input' };
  }

  if (typeof input.title !== 'string' || !input.title.trim()) {
    return { ok: false, error: 'title_required' };
  }
  const title = input.title.trim();
  const description = parseOptionalText(input.description, 5000);
  const projectId = parseOptionalUuid(input.project_id);
  if (title.length > 160 || !description.ok || projectId === undefined) {
    return { ok: false, error: 'invalid_input' };
  }
  return {
    ok: true,
    value: {
      title,
      description: description.value,
      project_id: projectId,
    },
  };
}

export function parseRecordingSongStatus(
  input: unknown
): ParseResult<{ status: RecordingSongStatus }> {
  if (!isRecord(input) || Object.keys(input).length !== 1) {
    return { ok: false, error: 'invalid_input' };
  }
  const status = RECORDING_SONG_STATUSES.find(
    (candidate) => candidate === input.status
  );
  return status
    ? { ok: true, value: { status } }
    : { ok: false, error: 'invalid_input' };
}

export function parseRecordingSessionInput(
  input: unknown
): ParseResult<RecordingSessionInput> {
  if (!isRecord(input)) return { ok: false, error: 'invalid_input' };
  if (
    !hasOnlyFields(input, [
      'song_id',
      'title',
      'session_type',
      'starts_at',
      'ends_at',
      'location',
      'notes',
    ])
  ) {
    return { ok: false, error: 'invalid_input' };
  }

  const songId = parseOptionalUuid(input.song_id);
  if (!songId) {
    return { ok: false, error: 'invalid_input' };
  }
  if (typeof input.title !== 'string' || !input.title.trim()) {
    return { ok: false, error: 'title_required' };
  }
  const title = input.title.trim();
  const sessionType = RECORDING_SESSION_TYPES.find(
    (candidate) => candidate === input.session_type
  );
  const startsAt = parseOptionalTimestamp(input.starts_at);
  const endsAt = parseOptionalTimestamp(input.ends_at);
  const location = parseOptionalText(input.location, 200);
  const notes = parseOptionalText(input.notes, 5000);
  if (
    title.length > 160 ||
    !sessionType ||
    !startsAt.ok ||
    !endsAt.ok ||
    (startsAt.value && endsAt.value && endsAt.value <= startsAt.value) ||
    !location.ok ||
    !notes.ok
  ) {
    return { ok: false, error: 'invalid_input' };
  }
  return {
    ok: true,
    value: {
      song_id: songId,
      title,
      session_type: sessionType,
      starts_at: startsAt.value,
      ends_at: endsAt.value,
      location: location.value,
      notes: notes.value,
    },
  };
}

export function parseRecordingSessionStatus(
  input: unknown
): ParseResult<{ status: RecordingSessionStatus }> {
  if (!isRecord(input) || Object.keys(input).length !== 1) {
    return { ok: false, error: 'invalid_input' };
  }
  const status = RECORDING_SESSION_STATUSES.find(
    (candidate) => candidate === input.status
  );
  return status
    ? { ok: true, value: { status } }
    : { ok: false, error: 'invalid_input' };
}

export function parseRecordingVersionInput(
  input: unknown
): ParseResult<RecordingVersionInput> {
  if (!isRecord(input)) return { ok: false, error: 'invalid_input' };
  if (!hasOnlyFields(input, ['song_id', 'session_id', 'label', 'notes'])) {
    return { ok: false, error: 'invalid_input' };
  }
  const songId = parseOptionalUuid(input.song_id);
  const sessionId = parseOptionalUuid(input.session_id);
  if (!songId || sessionId === undefined) {
    return { ok: false, error: 'invalid_input' };
  }
  if (typeof input.label !== 'string' || !input.label.trim()) {
    return { ok: false, error: 'label_required' };
  }
  const label = input.label.trim();
  const notes = parseOptionalText(input.notes, 5000);
  if (label.length > 120 || !notes.ok) {
    return { ok: false, error: 'invalid_input' };
  }
  return {
    ok: true,
    value: {
      song_id: songId,
      session_id: sessionId,
      label,
      notes: notes.value,
    },
  };
}

export function parseRecordingVersionAction(
  input: unknown
): ParseResult<{ action: RecordingVersionAction; notes: string | null }> {
  if (!isRecord(input)) return { ok: false, error: 'invalid_input' };
  if (!hasOnlyFields(input, ['action', 'notes'])) {
    return { ok: false, error: 'invalid_input' };
  }
  const action =
    input.action === 'submit' ||
    input.action === 'approve' ||
    input.action === 'changes_requested'
      ? input.action
      : null;
  const notes = parseOptionalText(input.notes, 3000);
  if (!action || !notes.ok) {
    return { ok: false, error: 'invalid_input' };
  }
  if (action === 'submit' && notes.value) {
    return { ok: false, error: 'invalid_input' };
  }
  return { ok: true, value: { action, notes: notes.value } };
}
