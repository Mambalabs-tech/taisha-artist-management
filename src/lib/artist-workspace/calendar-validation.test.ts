import { describe, expect, it } from 'vitest';

import {
  parseCalendarEventInput,
  parseCalendarEventStatus,
} from './calendar-validation';

const CONTACT_ID = 'a0000000-0000-4000-8000-000000000001';

const validEvent = {
  title: 'Release planning',
  event_type: 'meeting',
  starts_at: '2026-12-22T13:00:00-05:00',
  ends_at: '2026-12-22T14:00:00-05:00',
  contact_id: CONTACT_ID,
  reminder_minutes: 30,
};

describe('parseCalendarEventInput', () => {
  it('normalizes dates and optional fields for a one-time event', () => {
    expect(parseCalendarEventInput(validEvent)).toEqual({
      ok: true,
      value: {
        title: 'Release planning',
        description: null,
        event_type: 'meeting',
        starts_at: '2026-12-22T18:00:00.000Z',
        ends_at: '2026-12-22T19:00:00.000Z',
        location: null,
        contact_id: CONTACT_ID,
        project_id: null,
        deal_id: null,
        reminder_minutes: 30,
        confirm_conflicts: false,
      },
    });
  });

  it('rejects invalid date order, unsupported reminders, and unknown fields', () => {
    expect(
      parseCalendarEventInput({
        ...validEvent,
        ends_at: validEvent.starts_at,
      })
    ).toEqual({ ok: false, error: 'invalid_input' });
    expect(
      parseCalendarEventInput({ ...validEvent, reminder_minutes: 10 })
    ).toEqual({ ok: false, error: 'invalid_input' });
    expect(
      parseCalendarEventInput({ ...validEvent, account_id: CONTACT_ID })
    ).toEqual({ ok: false, error: 'invalid_input' });
  });

  it('requires an event title', () => {
    expect(parseCalendarEventInput({ ...validEvent, title: '  ' })).toEqual({
      ok: false,
      error: 'title_required',
    });
  });
});

describe('parseCalendarEventStatus', () => {
  it('accepts cancellation and restoration only', () => {
    expect(parseCalendarEventStatus({ status: 'cancelled' })).toEqual({
      ok: true,
      value: { status: 'cancelled' },
    });
    expect(
      parseCalendarEventStatus({ status: 'completed', account_id: CONTACT_ID })
    ).toEqual({ ok: false, error: 'invalid_input' });
  });
});
