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

  it('accepts full task management fields', () => {
    expect(
      parseTaskInput(
        {
          title: 'Mix vocals',
          project_id: 'a0000000-0000-4000-8000-000000000001',
          assignee_user_id: 'b0000000-0000-4000-8000-000000000001',
          parent_task_id: 'c0000000-0000-4000-8000-000000000001',
          start_at: '2026-05-01T09:00:00.000Z',
          due_at: '2026-05-02T09:00:00.000Z',
          estimate_minutes: 90,
        },
        true
      )
    ).toEqual({
      ok: true,
      value: {
        title: 'Mix vocals',
        project_id: 'a0000000-0000-4000-8000-000000000001',
        assignee_user_id: 'b0000000-0000-4000-8000-000000000001',
        parent_task_id: 'c0000000-0000-4000-8000-000000000001',
        start_at: '2026-05-01T09:00:00.000Z',
        due_at: '2026-05-02T09:00:00.000Z',
        estimate_minutes: 90,
      },
    });
  });

  it('rejects empty updates, malformed fields and unknown fields', () => {
    expect(parseTaskInput({})).toEqual({ ok: false, error: 'no_fields' });
    expect(
      parseTaskInput({ title: 'Task', project_id: 'other' }, true)
    ).toEqual({ ok: false, error: 'invalid_input' });
    expect(parseTaskInput({ estimate_minutes: 0 })).toEqual({
      ok: false,
      error: 'invalid_input',
    });
    expect(
      parseTaskInput(
        {
          title: 'Task',
          start_at: '2026-05-02T09:00:00.000Z',
          due_at: '2026-05-01T09:00:00.000Z',
        },
        true
      )
    ).toEqual({ ok: false, error: 'invalid_input' });
    expect(
      parseTaskInput({ title: 'Task', account_id: 'other' }, true)
    ).toEqual({ ok: false, error: 'invalid_input' });
  });
});
