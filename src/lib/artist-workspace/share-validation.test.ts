import { describe, expect, it } from 'vitest';

import {
  MAX_PROJECT_SHARE_LABEL_LENGTH,
  PROJECT_SHARE_TOKEN_PATTERN,
  parseProjectShareInput,
} from './share-validation';

describe('parseProjectShareInput', () => {
  it('trims a valid label', () => {
    expect(parseProjectShareInput({ label: '  Studio producer  ' })).toEqual({
      ok: true,
      value: { label: 'Studio producer' },
    });
  });

  it('rejects empty and overlong labels', () => {
    expect(parseProjectShareInput({ label: '  ' })).toEqual({
      ok: false,
      error: 'label_required',
    });
    expect(
      parseProjectShareInput({
        label: 'x'.repeat(MAX_PROJECT_SHARE_LABEL_LENGTH + 1),
      })
    ).toEqual({ ok: false, error: 'label_too_long' });
  });

  it('accepts only URL-safe 32-byte tokens', () => {
    expect(PROJECT_SHARE_TOKEN_PATTERN.test('A'.repeat(43))).toBe(true);
    expect(PROJECT_SHARE_TOKEN_PATTERN.test('A'.repeat(42))).toBe(false);
    expect(PROJECT_SHARE_TOKEN_PATTERN.test(`${'A'.repeat(42)}=`)).toBe(false);
  });
});
