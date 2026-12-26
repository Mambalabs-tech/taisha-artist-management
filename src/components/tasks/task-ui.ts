import type { TaskPriority, TaskStatus } from '@/lib/artist-workspace/work-item-validation';

export const TASK_STATUS_STYLES: Record<TaskStatus, string> = {
  backlog: 'bg-slate-500/10 text-slate-600 dark:text-slate-300',
  todo: 'bg-blue-500/10 text-blue-700 dark:text-blue-300',
  in_progress: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  under_review: 'bg-violet-500/10 text-violet-700 dark:text-violet-300',
  completed: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  cancelled: 'bg-muted text-muted-foreground',
};

export const TASK_PRIORITY_STYLES: Record<TaskPriority, string> = {
  low: 'bg-slate-500/10 text-slate-600 dark:text-slate-300',
  medium: 'bg-blue-500/10 text-blue-700 dark:text-blue-300',
  high: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  urgent: 'bg-red-500/10 text-red-700 dark:text-red-300',
};

export const TASK_REVIEW_STYLES: Record<string, string> = {
  pending: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  approved: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  revision_requested: 'bg-red-500/10 text-red-700 dark:text-red-300',
};

export const SELECT_CLASS =
  'border-input bg-background focus-visible:ring-ring h-8 w-full rounded-lg border px-2.5 text-sm outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50';

export function padNumber(value: number) {
  return String(value).padStart(2, '0');
}

export function isoToLocalInput(value: string | null | undefined) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return `${date.getFullYear()}-${padNumber(date.getMonth() + 1)}-${padNumber(
    date.getDate()
  )}T${padNumber(date.getHours())}:${padNumber(date.getMinutes())}`;
}

export function localInputToIso(value: string) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export function formatDateTime(value: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export function formatDate(value: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
  }).format(new Date(value));
}

export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDuration(minutes: number, locale: string) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (locale.startsWith('en')) {
    if (hours === 0) return `${remainder}m`;
    if (remainder === 0) return `${hours}h`;
    return `${hours}h ${remainder}m`;
  }
  if (hours === 0) return `${remainder} min`;
  if (remainder === 0) return `${hours} h`;
  return `${hours} h ${remainder} min`;
}

export async function readApiError(response: Response, fallback: string) {
  const body = (await response.json().catch(() => null)) as
    | { error?: string }
    | null;
  return body?.error || fallback;
}
