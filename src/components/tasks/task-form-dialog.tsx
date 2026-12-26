'use client';

import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskPriority,
  type TaskStatus,
} from '@/lib/artist-workspace/work-item-validation';
import type {
  ArtistTask,
  TaskMember,
  TaskProjectOption,
} from '@/lib/artist-workspace/task-types';
import {
  isoToLocalInput,
  localInputToIso,
  readApiError,
  SELECT_CLASS,
} from './task-ui';

interface TaskFormState {
  title: string;
  description: string;
  project_id: string;
  assignee_user_id: string;
  priority: TaskPriority;
  status: TaskStatus;
  start_at: string;
  due_at: string;
  estimate_minutes: string;
}

function buildInitialState(
  task: ArtistTask | null,
  defaultProjectId?: string
): TaskFormState {
  return {
    title: task?.title ?? '',
    description: task?.description ?? '',
    project_id: task?.project_id ?? defaultProjectId ?? '',
    assignee_user_id: task?.assignee_user_id ?? '',
    priority: task?.priority ?? 'medium',
    status: task?.status ?? 'todo',
    start_at: isoToLocalInput(task?.start_at),
    due_at: isoToLocalInput(task?.due_at),
    estimate_minutes: task?.estimate_minutes
      ? String(task.estimate_minutes)
      : '',
  };
}

export function TaskFormDialog({
  task,
  projects,
  members,
  currentUserId,
  defaultProjectId,
  onClose,
  onSaved,
}: {
  task: ArtistTask | null;
  projects: TaskProjectOption[];
  members: TaskMember[];
  currentUserId: string;
  defaultProjectId?: string;
  onClose: () => void;
  onSaved: (task: ArtistTask) => void;
}) {
  const t = useTranslations('Tasks');
  const [form, setForm] = useState<TaskFormState>(() =>
    buildInitialState(task, defaultProjectId)
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeProjects = projects.filter((project) => !project.archived_at);
  const creatorId = task?.created_by_user_id ?? currentUserId;
  const creator = members.find((member) => member.user_id === creatorId);
  const creatorLabel =
    creator?.full_name || creator?.email || t('unassignedMember');

  const update = <K extends keyof TaskFormState>(
    key: K,
    value: TaskFormState[K]
  ) => setForm((current) => ({ ...current, [key]: value }));

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.project_id) {
      setError(t('form.projectRequired'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload = {
        title: form.title,
        description: form.description.trim() || null,
        project_id: form.project_id,
        assignee_user_id: form.assignee_user_id || null,
        priority: form.priority,
        status: form.status,
        start_at: localInputToIso(form.start_at),
        due_at: localInputToIso(form.due_at),
        estimate_minutes: form.estimate_minutes.trim()
          ? Number(form.estimate_minutes)
          : null,
      };
      const response = await fetch(
        task ? `/api/artist/tasks/${task.id}` : '/api/artist/tasks',
        {
          method: task ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      if (!response.ok) {
        throw new Error(
          await readApiError(
            response,
            task ? t('api.updateFailed') : t('api.saveFailed')
          )
        );
      }
      const result = (await response.json()) as { task: ArtistTask };
      onSaved(result.task);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : task
            ? t('api.updateFailed')
            : t('api.saveFailed')
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {task ? t('form.editTitle') : t('form.createTitle')}
          </DialogTitle>
          <DialogDescription>{t('form.description')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <p
              role="alert"
              className="border-destructive/40 text-destructive rounded-md border p-2.5 text-sm"
            >
              {error}
            </p>
          )}

          <label className="block space-y-1.5 text-sm">
            <span>{t('form.title')}</span>
            <Input
              autoFocus
              required
              maxLength={200}
              value={form.title}
              onChange={(event) => update('title', event.target.value)}
            />
          </label>

          <label className="block space-y-1.5 text-sm">
            <span>{t('form.taskDescription')}</span>
            <Textarea
              rows={4}
              maxLength={5000}
              value={form.description}
              onChange={(event) => update('description', event.target.value)}
            />
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5 text-sm">
              <span>{t('form.project')}</span>
              <select
                required
                className={SELECT_CLASS}
                value={form.project_id}
                onChange={(event) => update('project_id', event.target.value)}
              >
                <option value="">{t('form.chooseProject')}</option>
                {activeProjects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5 text-sm">
              <span>{t('form.assignee')}</span>
              <select
                className={SELECT_CLASS}
                value={form.assignee_user_id}
                onChange={(event) =>
                  update('assignee_user_id', event.target.value)
                }
              >
                <option value="">{t('form.unassigned')}</option>
                {members.map((member) => (
                  <option key={member.user_id} value={member.user_id}>
                    {member.full_name || member.email || member.user_id}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5 text-sm">
              <span>{t('form.creator')}</span>
              <Input value={creatorLabel} readOnly disabled />
            </label>
            <label className="block space-y-1.5 text-sm">
              <span>{t('form.status')}</span>
              <select
                className={SELECT_CLASS}
                value={form.status}
                onChange={(event) =>
                  update('status', event.target.value as TaskStatus)
                }
              >
                {TASK_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {t(`status.${status}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5 text-sm">
              <span>{t('form.priority')}</span>
              <select
                className={SELECT_CLASS}
                value={form.priority}
                onChange={(event) =>
                  update('priority', event.target.value as TaskPriority)
                }
              >
                {TASK_PRIORITIES.map((priority) => (
                  <option key={priority} value={priority}>
                    {t(`priority.${priority}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5 text-sm">
              <span>{t('form.estimate')}</span>
              <Input
                type="number"
                min={1}
                step={1}
                placeholder={t('form.estimatePlaceholder')}
                value={form.estimate_minutes}
                onChange={(event) =>
                  update('estimate_minutes', event.target.value)
                }
              />
            </label>
            <label className="block space-y-1.5 text-sm">
              <span>{t('form.startDate')}</span>
              <Input
                type="datetime-local"
                value={form.start_at}
                onChange={(event) => update('start_at', event.target.value)}
              />
            </label>
            <label className="block space-y-1.5 text-sm">
              <span>{t('form.dueDate')}</span>
              <Input
                type="datetime-local"
                value={form.due_at}
                onChange={(event) => update('due_at', event.target.value)}
              />
            </label>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={saving}
            >
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && (
                <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden />
              )}
              {saving
                ? t('saving')
                : task
                  ? t('form.saveChanges')
                  : t('form.createTask')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
