export const MILESTONE_STATUSES = [
  'pending',
  'in_progress',
  'completed',
  'blocked',
] as const;

export const TASK_STATUSES = [
  'backlog',
  'todo',
  'in_progress',
  'under_review',
  'completed',
  'cancelled',
] as const;

export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;

export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export interface MilestoneInput {
  title?: string;
  description?: string | null;
  due_date?: string | null;
  status?: MilestoneStatus;
}

export interface TaskInput {
  title?: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  project_id?: string | null;
  milestone_id?: string | null;
  parent_task_id?: string | null;
  assignee_user_id?: string | null;
  start_at?: string | null;
  due_at?: string | null;
  estimate_minutes?: number | null;
}

export interface TaskCommentInput {
  body: string;
}

export const TASK_REVIEW_ACTIONS = ['submit', 'approve', 'request_revision'] as const;
export type TaskReviewAction = (typeof TASK_REVIEW_ACTIONS)[number];

export interface TaskReviewInput {
  action: TaskReviewAction;
  reviewer_user_id?: string | null;
  note?: string | null;
}

type ParseResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      error:
        | 'invalid_input'
        | 'title_required'
        | 'no_fields'
        | 'body_required';
    };

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

function parseTitle(
  input: Record<string, unknown>,
  required: boolean,
  maxLength: number
): ParseResult<{ title?: string }> {
  if (!('title' in input)) {
    return required
      ? { ok: false, error: 'title_required' }
      : { ok: true, value: {} };
  }
  if (typeof input.title !== 'string') {
    return { ok: false, error: 'invalid_input' };
  }
  const title = input.title.trim();
  if (!title) return { ok: false, error: 'title_required' };
  if (title.length > maxLength) return { ok: false, error: 'invalid_input' };
  return { ok: true, value: { title } };
}

function parseDescription(
  input: Record<string, unknown>
): ParseResult<{ description?: string | null }> {
  if (!('description' in input)) return { ok: true, value: {} };
  const description = input.description;
  if (
    description !== null &&
    (typeof description !== 'string' || description.length > 5000)
  ) {
    return { ok: false, error: 'invalid_input' };
  }
  return {
    ok: true,
    value: {
      description:
        typeof description === 'string' ? description.trim() || null : null,
    },
  };
}

export function parseMilestoneInput(
  value: unknown,
  requireTitle = false
): ParseResult<MilestoneInput> {
  if (!isRecord(value)) return { ok: false, error: 'invalid_input' };
  const allowed = new Set(['title', 'description', 'due_date', 'status']);
  if (Object.keys(value).some((key) => !allowed.has(key))) {
    return { ok: false, error: 'invalid_input' };
  }

  const title = parseTitle(value, requireTitle, 160);
  if (!title.ok) return title;
  const description = parseDescription(value);
  if (!description.ok) return description;

  const result: MilestoneInput = { ...title.value, ...description.value };
  if ('due_date' in value) {
    const dueDate = value.due_date;
    if (dueDate !== null && !isDate(dueDate)) {
      return { ok: false, error: 'invalid_input' };
    }
    result.due_date = dueDate;
  }
  if ('status' in value) {
    const status = MILESTONE_STATUSES.find(
      (candidate) => candidate === value.status
    );
    if (!status) return { ok: false, error: 'invalid_input' };
    result.status = status;
  }
  if (Object.keys(result).length === 0) {
    return { ok: false, error: 'no_fields' };
  }
  return { ok: true, value: result };
}

export function parseTaskInput(
  value: unknown,
  requireTitle = false
): ParseResult<TaskInput> {
  if (!isRecord(value)) return { ok: false, error: 'invalid_input' };
  const allowed = new Set([
    'title',
    'description',
    'status',
    'priority',
    'project_id',
    'milestone_id',
    'parent_task_id',
    'assignee_user_id',
    'start_at',
    'due_at',
    'estimate_minutes',
  ]);
  if (Object.keys(value).some((key) => !allowed.has(key))) {
    return { ok: false, error: 'invalid_input' };
  }

  const title = parseTitle(value, requireTitle, 200);
  if (!title.ok) return title;
  const description = parseDescription(value);
  if (!description.ok) return description;

  const result: TaskInput = { ...title.value, ...description.value };
  if ('status' in value) {
    const status = TASK_STATUSES.find(
      (candidate) => candidate === value.status
    );
    if (!status) return { ok: false, error: 'invalid_input' };
    result.status = status;
  }
  if ('priority' in value) {
    const priority = TASK_PRIORITIES.find(
      (candidate) => candidate === value.priority
    );
    if (!priority) return { ok: false, error: 'invalid_input' };
    result.priority = priority;
  }
  for (const field of [
    'project_id',
    'milestone_id',
    'parent_task_id',
    'assignee_user_id',
  ] as const) {
    if (!(field in value)) continue;
    const candidate = value[field];
    if (
      candidate !== null &&
      (typeof candidate !== 'string' || !UUID_PATTERN.test(candidate))
    ) {
      return { ok: false, error: 'invalid_input' };
    }
    result[field] = candidate;
  }
  for (const field of ['start_at', 'due_at'] as const) {
    if (!(field in value)) continue;
    const candidate = value[field];
    if (
      candidate !== null &&
      (typeof candidate !== 'string' || !Number.isFinite(Date.parse(candidate)))
    ) {
      return { ok: false, error: 'invalid_input' };
    }
    result[field] = candidate;
  }
  if ('estimate_minutes' in value) {
    const estimate = value.estimate_minutes;
    if (
      estimate !== null &&
      (typeof estimate !== 'number' ||
        !Number.isSafeInteger(estimate) ||
        estimate <= 0)
    ) {
      return { ok: false, error: 'invalid_input' };
    }
    result.estimate_minutes = estimate;
  }
  if (
    result.start_at &&
    result.due_at &&
    Date.parse(result.due_at) < Date.parse(result.start_at)
  ) {
    return { ok: false, error: 'invalid_input' };
  }
  if (Object.keys(result).length === 0) {
    return { ok: false, error: 'no_fields' };
  }
  return { ok: true, value: result };
}

export function parseTaskCommentInput(
  value: unknown
): ParseResult<TaskCommentInput> {
  if (!isRecord(value)) return { ok: false, error: 'invalid_input' };
  const keys = Object.keys(value);
  if (keys.some((key) => key !== 'body')) {
    return { ok: false, error: 'invalid_input' };
  }
  if (typeof value.body !== 'string') {
    return { ok: false, error: 'body_required' };
  }
  const body = value.body.trim();
  if (!body) return { ok: false, error: 'body_required' };
  if (body.length > 5000) return { ok: false, error: 'invalid_input' };
  return { ok: true, value: { body } };
}

export function parseTaskReviewInput(
  value: unknown
): ParseResult<TaskReviewInput> {
  if (!isRecord(value)) return { ok: false, error: 'invalid_input' };
  const allowed = new Set(['action', 'reviewer_user_id', 'note']);
  if (Object.keys(value).some((key) => !allowed.has(key))) {
    return { ok: false, error: 'invalid_input' };
  }
  const action = TASK_REVIEW_ACTIONS.find(
    (candidate) => candidate === value.action
  );
  if (!action) return { ok: false, error: 'invalid_input' };

  const result: TaskReviewInput = { action };
  if ('reviewer_user_id' in value) {
    const reviewer = value.reviewer_user_id;
    if (
      reviewer !== null &&
      (typeof reviewer !== 'string' || !UUID_PATTERN.test(reviewer))
    ) {
      return { ok: false, error: 'invalid_input' };
    }
    result.reviewer_user_id = reviewer;
  }
  if ('note' in value) {
    const note = value.note;
    if (note !== null && (typeof note !== 'string' || note.length > 3000)) {
      return { ok: false, error: 'invalid_input' };
    }
    result.note = typeof note === 'string' ? note.trim() || null : null;
  }
  return { ok: true, value: result };
}
