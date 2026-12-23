import { describe, expect, it } from 'vitest';

import {
  parseCorrespondenceInput,
  parseFollowUpInput,
  parseFollowUpStatus,
} from './outreach-validation';

const CONTACT_ID = 'a0000000-0000-4000-8000-000000000001';
const CONVERSATION_ID = 'b0000000-0000-4000-8000-000000000002';

describe('parseCorrespondenceInput', () => {
  it('normalizes a valid manually logged contact interaction', () => {
    expect(
      parseCorrespondenceInput({
        contact_id: CONTACT_ID,
        conversation_id: CONVERSATION_ID,
        channel: 'email',
        direction: 'outbound',
        subject: '  Follow-up  ',
        summary: '  Sent the agreed project outline.  ',
        occurred_at: '2026-12-21T18:00:00-05:00',
      })
    ).toEqual({
      ok: true,
      value: {
        contact_id: CONTACT_ID,
        conversation_id: CONVERSATION_ID,
        deal_id: undefined,
        channel: 'email',
        direction: 'outbound',
        subject: 'Follow-up',
        summary: 'Sent the agreed project outline.',
        occurred_at: '2026-12-21T23:00:00.000Z',
      },
    });
  });

  it('rejects invalid IDs, unknown fields, and empty summaries', () => {
    expect(
      parseCorrespondenceInput({
        contact_id: 'not-a-uuid',
        channel: 'email',
        direction: 'outbound',
        summary: 'Logged',
      })
    ).toEqual({ ok: false, error: 'invalid_input' });
    expect(
      parseCorrespondenceInput({
        contact_id: CONTACT_ID,
        channel: 'email',
        direction: 'outbound',
        summary: ' ',
      })
    ).toEqual({ ok: false, error: 'summary_required' });
  });
});

describe('follow-up validation', () => {
  it('requires a valid due time and contact while allowing linked deal/conversation IDs', () => {
    expect(
      parseFollowUpInput({
        contact_id: CONTACT_ID,
        conversation_id: CONVERSATION_ID,
        title: 'Confirm availability',
        priority: 'high',
        due_at: '2026-12-22T13:00:00Z',
      })
    ).toMatchObject({
      ok: true,
      value: {
        contact_id: CONTACT_ID,
        conversation_id: CONVERSATION_ID,
        title: 'Confirm availability',
        priority: 'high',
        due_at: '2026-12-22T13:00:00.000Z',
      },
    });
    expect(
      parseFollowUpInput({
        contact_id: CONTACT_ID,
        title: 'No due date',
        priority: 'medium',
      })
    ).toEqual({ ok: false, error: 'invalid_input' });
  });

  it('accepts only a single supported status on updates', () => {
    expect(parseFollowUpStatus({ status: 'completed' })).toEqual({
      ok: true,
      value: { status: 'completed' },
    });
    expect(
      parseFollowUpStatus({ status: 'completed', account_id: CONTACT_ID })
    ).toEqual({ ok: false, error: 'invalid_input' });
  });
});
