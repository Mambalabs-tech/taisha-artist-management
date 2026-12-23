import { describe, expect, it } from 'vitest';

import { parseMilestoneInput, parseTaskInput } from './work-item-validation';

describe('parseMilestoneInput', () => {
  it('requires a title for new milestones and validates calendar dates', () => {
    expect(parseMilestoneInput({ due_date: '2026-02-31' }, true)).toEqual({
      ok: false,
      error: 'title_required',
    });
    expect(
      parseMilestoneInput({ title: 'Release', due_date: '2026-02-31' }, true)
    ).toEqual({ ok: false, error: 'invalid_input' });
  });

  it('trims titles and rejects fields outside the milestone schema', () => {
    expect(parseMilestoneInput({ title: '  Mastering  ' }, true)).toEqual({
      ok: true,
      value: { title: 'Mastering' },
    });
    expect(
      parseMilestoneInput({ title: 'Release', account_id: 'other' }, true)
    ).toEqual({ ok: false, error: 'invalid_input' });
  });
});

describe('parseTaskInput', () => {
  it('accepts supported task values and rejects malformed milestone IDs', () => {
    expect(
      parseTaskInput(
        {
          title: 'Prepare notes',
          status: 'in_progress',
          priority: 'high',
          due_at: '2026-05-01T23:59:00.000Z',
        },
        true
      )
    ).toEqual({
      ok: true,
      value: {
        title: 'Prepare notes',
        status: 'in_progress',
        priority: 'high',
        due_at: '2026-05-01T23:59:00.000Z',
      },
    });
    expect(
      parseTaskInput(
        { title: 'Prepare notes', milestone_id: 'not-a-uuid' },
        true
      )
    ).toEqual({ ok: false, error: 'invalid_input' });
  });

  it('rejects empty updates and unknown fields', () => {
    expect(parseTaskInput({})).toEqual({ ok: false, error: 'no_fields' });
    expect(
      parseTaskInput({ title: 'Task', project_id: 'other' }, true)
    ).toEqual({ ok: false, error: 'invalid_input' });
  });
});
