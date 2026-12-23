export const MAX_PROJECT_SHARE_LABEL_LENGTH = 80;
export const PROJECT_SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export type ProjectShareInput = { label: string };

export type ProjectShareParseResult =
  | { ok: true; value: ProjectShareInput }
  | {
      ok: false;
      error: 'invalid_input' | 'label_required' | 'label_too_long';
    };

export function parseProjectShareInput(
  value: unknown
): ProjectShareParseResult {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, error: 'invalid_input' };
  }

  const body = value as Record<string, unknown>;
  if (typeof body.label !== 'string') {
    return { ok: false, error: 'label_required' };
  }
  const label = body.label.trim();
  if (label.length === 0) {
    return { ok: false, error: 'label_required' };
  }
  if (label.length > MAX_PROJECT_SHARE_LABEL_LENGTH) {
    return { ok: false, error: 'label_too_long' };
  }
  return { ok: true, value: { label } };
}
