export const PROJECT_TYPES = [
  'album',
  'ep',
  'single',
  'music_video',
  'tour',
  'campaign',
  'partnership',
  'other',
] as const;

export const PROJECT_STATUSES = [
  'planning',
  'active',
  'on_hold',
  'completed',
  'cancelled',
] as const;

export const PROJECT_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;

export type ProjectType = (typeof PROJECT_TYPES)[number];
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export type ProjectPriority = (typeof PROJECT_PRIORITIES)[number];

export interface ProjectInput {
  title?: string;
  description?: string | null;
  project_type?: ProjectType;
  status?: ProjectStatus;
  priority?: ProjectPriority;
  start_date?: string | null;
  target_date?: string | null;
  budget_amount?: number | null;
  budget_currency?: string | null;
}

type ProjectInputResult =
  | { ok: true; value: ProjectInput }
  | { ok: false; error: 'invalid_input' | 'title_required' | 'no_fields' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(parsed.valueOf()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

export function parseProjectInput(
  input: unknown,
  requireTitle = false
): ProjectInputResult {
  if (!isRecord(input)) return { ok: false, error: 'invalid_input' };

  const value: ProjectInput = {};
  const allowedFields = new Set([
    'title',
    'description',
    'project_type',
    'status',
    'priority',
    'start_date',
    'target_date',
    'budget_amount',
    'budget_currency',
  ]);
  if (Object.keys(input).some((key) => !allowedFields.has(key))) {
    return { ok: false, error: 'invalid_input' };
  }

  if ('title' in input) {
    if (typeof input.title !== 'string') {
      return { ok: false, error: 'invalid_input' };
    }
    const title = input.title.trim();
    if (title.length === 0) return { ok: false, error: 'title_required' };
    if (title.length > 160) return { ok: false, error: 'invalid_input' };
    value.title = title;
  } else if (requireTitle) {
    return { ok: false, error: 'title_required' };
  }

  if ('description' in input) {
    if (
      input.description !== null &&
      (typeof input.description !== 'string' || input.description.length > 5000)
    ) {
      return { ok: false, error: 'invalid_input' };
    }
    value.description =
      typeof input.description === 'string'
        ? input.description.trim() || null
        : null;
  }

  if ('project_type' in input) {
    const projectType = PROJECT_TYPES.find(
      (item) => item === input.project_type
    );
    if (!projectType) {
      return { ok: false, error: 'invalid_input' };
    }
    value.project_type = projectType;
  }

  if ('status' in input) {
    const status = PROJECT_STATUSES.find((item) => item === input.status);
    if (!status) {
      return { ok: false, error: 'invalid_input' };
    }
    value.status = status;
  }

  if ('priority' in input) {
    const priority = PROJECT_PRIORITIES.find((item) => item === input.priority);
    if (!priority) {
      return { ok: false, error: 'invalid_input' };
    }
    value.priority = priority;
  }

  for (const field of ['start_date', 'target_date'] as const) {
    if (!(field in input)) continue;
    const date = input[field];
    if (date !== null && !isDate(date)) {
      return { ok: false, error: 'invalid_input' };
    }
    value[field] = date;
  }

  if ('budget_amount' in input) {
    const amount = input.budget_amount;
    if (
      amount !== null &&
      (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0)
    ) {
      return { ok: false, error: 'invalid_input' };
    }
    value.budget_amount = amount;
  }

  if ('budget_currency' in input) {
    const currency = input.budget_currency;
    if (
      currency !== null &&
      (typeof currency !== 'string' || !/^[A-Za-z]{3}$/.test(currency))
    ) {
      return { ok: false, error: 'invalid_input' };
    }
    value.budget_currency =
      typeof currency === 'string' ? currency.toUpperCase() : null;
  }

  if (Object.keys(value).length === 0) {
    return { ok: false, error: 'no_fields' };
  }

  if (
    value.start_date &&
    value.target_date &&
    value.target_date < value.start_date
  ) {
    return { ok: false, error: 'invalid_input' };
  }

  return { ok: true, value };
}
