import { UUID_PATTERN } from './work-item-validation';

export const CALENDAR_EVENT_TYPES = [
  'meeting',
  'rehearsal',
  'recording',
  'interview',
  'performance',
  'release',
  'travel',
  'deadline',
  'other',
] as const;

export const CALENDAR_REMINDER_OPTIONS = [5, 15, 30, 60, 1440] as const;

export type CalendarEventType = (typeof CALENDAR_EVENT_TYPES)[number];
export type CalendarReminderMinutes =
  | (typeof CALENDAR_REMINDER_OPTIONS)[number]
  | null;
export type CalendarEventStatus = 'scheduled' | 'cancelled';

export interface CalendarEventInput {
  title: string;
  description: string | null;
  event_type: CalendarEventType;
  starts_at: string;
  ends_at: string;
  location: string | null;
  contact_id: string | null;
  project_id: string | null;
  deal_id: string | null;
  reminder_minutes: CalendarReminderMinutes;
}

type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: 'invalid_input' | 'title_required' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseTimestamp(value: unknown): string | null {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(
      value
    )
  ) {
    return null;
  }
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null;
}

function parseOptionalUuid(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === '') return null;
  return typeof value === 'string' && UUID_PATTERN.test(value)
    ? value
    : undefined;
}

function parseOptionalText(value: unknown, maxLength: number) {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (typeof value !== 'string' || value.length > maxLength) {
    return { ok: false, value: null };
  }
  return { ok: true, value: value.trim() || null };
}

export function parseCalendarEventInput(
  input: unknown
): ParseResult<CalendarEventInput & { confirm_conflicts: boolean }> {
  if (!isRecord(input)) return { ok: false, error: 'invalid_input' };
  const allowed = new Set([
    'title',
    'description',
    'event_type',
    'starts_at',
    'ends_at',
    'location',
    'contact_id',
    'project_id',
    'deal_id',
    'reminder_minutes',
    'confirm_conflicts',
  ]);
  if (Object.keys(input).some((key) => !allowed.has(key))) {
    return { ok: false, error: 'invalid_input' };
  }

  if (typeof input.title !== 'string' || !input.title.trim()) {
    return { ok: false, error: 'title_required' };
  }
  const title = input.title.trim();
  const description = parseOptionalText(input.description, 5000);
  const location = parseOptionalText(input.location, 200);
  const eventType = CALENDAR_EVENT_TYPES.find(
    (candidate) => candidate === input.event_type
  );
  const startsAt = parseTimestamp(input.starts_at);
  const endsAt = parseTimestamp(input.ends_at);
  const contactId = parseOptionalUuid(input.contact_id);
  const projectId = parseOptionalUuid(input.project_id);
  const dealId = parseOptionalUuid(input.deal_id);
  const reminderMinutes: CalendarReminderMinutes | undefined =
    input.reminder_minutes === undefined || input.reminder_minutes === null
      ? null
      : CALENDAR_REMINDER_OPTIONS.find(
          (candidate) => candidate === input.reminder_minutes
        );

  if (
    title.length > 160 ||
    !description.ok ||
    !location.ok ||
    !eventType ||
    !startsAt ||
    !endsAt ||
    new Date(endsAt) <= new Date(startsAt) ||
    contactId === undefined ||
    projectId === undefined ||
    dealId === undefined ||
    reminderMinutes === undefined ||
    (input.confirm_conflicts !== undefined &&
      typeof input.confirm_conflicts !== 'boolean')
  ) {
    return { ok: false, error: 'invalid_input' };
  }

  return {
    ok: true,
    value: {
      title,
      description: description.value,
      event_type: eventType,
      starts_at: startsAt,
      ends_at: endsAt,
      location: location.value,
      contact_id: contactId,
      project_id: projectId,
      deal_id: dealId,
      reminder_minutes: reminderMinutes,
      confirm_conflicts: input.confirm_conflicts === true,
    },
  };
}

export function parseCalendarEventStatus(
  input: unknown
): ParseResult<{ status: CalendarEventStatus }> {
  if (!isRecord(input) || Object.keys(input).length !== 1) {
    return { ok: false, error: 'invalid_input' };
  }
  return input.status === 'scheduled' || input.status === 'cancelled'
    ? { ok: true, value: { status: input.status } }
    : { ok: false, error: 'invalid_input' };
}
