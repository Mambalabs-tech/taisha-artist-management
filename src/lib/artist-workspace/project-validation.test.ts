import { describe, expect, it } from 'vitest';
import { parseProjectInput } from './project-validation';

describe('parseProjectInput', () => {
  it('trims and validates a project title', () => {
    expect(parseProjectInput({ title: '  Album launch  ' }, true)).toEqual({
      ok: true,
      value: { title: 'Album launch' },
    });
  });

  it('rejects empty or oversized titles', () => {
    expect(parseProjectInput({ title: ' ' }, true)).toEqual({
      ok: false,
      error: 'title_required',
    });
    expect(parseProjectInput({ title: 'x'.repeat(161) }, true)).toEqual({
      ok: false,
      error: 'invalid_input',
    });
  });

  it('rejects unknown fields and malformed dates', () => {
    expect(
      parseProjectInput({ title: 'Project', account_id: 'other-account' }, true)
    ).toEqual({
      ok: false,
      error: 'invalid_input',
    });
    expect(parseProjectInput({ start_date: '2025-02-30' })).toEqual({
      ok: false,
      error: 'invalid_input',
    });
  });

  it('validates date order and normalizes currency', () => {
    expect(
      parseProjectInput({
        start_date: '2025-02-01',
        target_date: '2025-01-31',
      })
    ).toEqual({ ok: false, error: 'invalid_input' });
    expect(parseProjectInput({ budget_currency: 'kes' })).toEqual({
      ok: true,
      value: { budget_currency: 'KES' },
    });
  });

  it('requires at least one field for updates', () => {
    expect(parseProjectInput({})).toEqual({
      ok: false,
      error: 'no_fields',
    });
  });
});
