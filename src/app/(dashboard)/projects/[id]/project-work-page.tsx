'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowLeft, Loader2, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/hooks/use-auth';
import {
  canManageArtistProjects,
  canManageArtistTasks,
} from '@/lib/artist-workspace/roles';
import {
  type ProjectPriority,
  type ProjectStatus,
  type ProjectType,
} from '@/lib/artist-workspace/project-validation';
import {
  MILESTONE_STATUSES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type MilestoneInput,
  type MilestoneStatus,
  type TaskInput,
  type TaskPriority,
  type TaskStatus,
} from '@/lib/artist-workspace/work-item-validation';
import { ProjectShareManager } from './project-share-manager';

interface Project {
  id: string;
  title: string;
  description: string | null;
  project_type: ProjectType;
  status: ProjectStatus;
  priority: ProjectPriority;
  archived_at: string | null;
  shared_access: boolean;
}

interface Milestone extends MilestoneInput {
  id: string;
  title: string;
  due_date: string | null;
  status: MilestoneStatus;
}

interface Task extends TaskInput {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  milestone_id: string | null;
  due_at: string | null;
}

type ApiResult<T> = T & { error?: string };

async function readResponse<T>(
  response: Response,
  fallback: string
): Promise<ApiResult<T>> {
  const result = (await response
    .json()
    .catch(() => null)) as ApiResult<T> | null;
  if (!response.ok || !result) {
    throw new Error(result?.error || fallback);
  }
  return result;
}

function formatDate(value: string, locale: string) {
  const date = value.includes('T')
    ? new Date(value)
    : new Date(`${value}T00:00:00.000Z`);
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(date);
}

export default function ProjectWorkPage({ projectId }: { projectId: string }) {
  const t = useTranslations('Projects');
  const locale = useLocale();
  const { artistWorkspaceRole } = useAuth();
  const canManageTasks = artistWorkspaceRole
    ? canManageArtistTasks(artistWorkspaceRole)
    : false;
  const canManageProject = artistWorkspaceRole
    ? canManageArtistProjects(artistWorkspaceRole)
    : false;
  const [project, setProject] = useState<Project | null>(null);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [milestoneTitle, setMilestoneTitle] = useState('');
  const [milestoneDate, setMilestoneDate] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDate, setTaskDate] = useState('');
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('medium');
  const [taskMilestone, setTaskMilestone] = useState('');

  const loadProjectWork = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [projectResponse, milestonesResponse, tasksResponse] =
        await Promise.all([
          fetch(`/api/artist/projects/${projectId}`),
          fetch(`/api/artist/projects/${projectId}/milestones`),
          fetch(`/api/artist/projects/${projectId}/tasks`),
        ]);
      const [projectResult, milestonesResult, tasksResult] = await Promise.all([
        readResponse<{ project: Project }>(projectResponse, t('loadFailed')),
        readResponse<{ milestones: Milestone[] }>(
          milestonesResponse,
          t('loadFailed')
        ),
        readResponse<{ tasks: Task[] }>(tasksResponse, t('loadFailed')),
      ]);
      setProject(projectResult.project);
      setMilestones(milestonesResult.milestones);
      setTasks(tasksResult.tasks);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [projectId, t]);

  useEffect(() => {
    void loadProjectWork();
  }, [loadProjectWork]);

  const handleAction = async (
    event: FormEvent<HTMLFormElement>,
    endpoint: string,
    body: MilestoneInput | TaskInput,
    reset: () => void
  ) => {
    event.preventDefault();
    setSaving(true);
    setActionError(null);
    try {
      await readResponse(
        await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
        t('saveFailed')
      );
      reset();
      await loadProjectWork();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const updateMilestone = async (
    milestoneId: string,
    status: MilestoneStatus
  ) => {
    setActionError(null);
    try {
      await readResponse(
        await fetch(
          `/api/artist/projects/${projectId}/milestones/${milestoneId}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status }),
          }
        ),
        t('updateFailed')
      );
      await loadProjectWork();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : t('updateFailed')
      );
    }
  };

  const updateTask = async (taskId: string, status: TaskStatus) => {
    setActionError(null);
    try {
      await readResponse(
        await fetch(`/api/artist/projects/${projectId}/tasks/${taskId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
        }),
        t('updateFailed')
      );
      await loadProjectWork();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : t('updateFailed')
      );
    }
  };

  const archived = Boolean(project?.archived_at);
  const canEditTasks = canManageTasks && !project?.shared_access;

  return (
    <section className="space-y-6">
      <Link
        href="/projects"
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-2 text-sm"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t('backToProjects')}
      </Link>

      {loading ? (
        <div className="flex justify-center py-16" role="status">
          <Loader2
            className="text-muted-foreground size-5 animate-spin"
            aria-hidden
          />
        </div>
      ) : loadError ? (
        <div className="border-border rounded-xl border border-dashed px-6 py-12 text-center">
          <p role="alert" className="text-muted-foreground text-sm">
            {loadError}
          </p>
          <Button
            className="mt-4"
            variant="outline"
            onClick={() => void loadProjectWork()}
          >
            {t('retry')}
          </Button>
        </div>
      ) : project ? (
        <>
          <header className="border-border bg-card rounded-xl border p-5">
            <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
              {t(`type.${project.project_type}`)}
            </p>
            <h1 className="mt-1 text-2xl font-semibold">{project.title}</h1>
            <p className="text-muted-foreground mt-3 text-sm">
              {project.description || t('noDescription')}
            </p>
            <div className="mt-4 flex flex-wrap gap-2 text-xs">
              <span className="bg-muted rounded-full px-2.5 py-1">
                {t(`status.${project.status}`)}
              </span>
              <span className="bg-muted rounded-full px-2.5 py-1">
                {t(`priority.${project.priority}`)}
              </span>
              {archived && (
                <span className="bg-muted rounded-full px-2.5 py-1">
                  {t('archived')}
                </span>
              )}
              {project.shared_access && (
                <span className="bg-muted rounded-full px-2.5 py-1">
                  {t('sharedReadOnly')}
                </span>
              )}
            </div>
          </header>

          {canManageProject && !project.shared_access && (
            <ProjectShareManager projectId={projectId} />
          )}

          {actionError && (
            <p
              role="alert"
              className="border-destructive/40 text-destructive rounded-md border p-3 text-sm"
            >
              {actionError}
            </p>
          )}

          <div className="grid gap-6 xl:grid-cols-2">
            <section className="border-border bg-card space-y-4 rounded-xl border p-5">
              <div>
                <h2 className="font-semibold">{t('milestones')}</h2>
                <p className="text-muted-foreground mt-1 text-sm">
                  {t('milestonesDescription')}
                </p>
              </div>
              {canEditTasks && !archived && (
                <form
                  className="flex flex-col gap-2 sm:flex-row"
                  onSubmit={(event) =>
                    void handleAction(
                      event,
                      `/api/artist/projects/${projectId}/milestones`,
                      {
                        title: milestoneTitle,
                        due_date: milestoneDate || null,
                      },
                      () => {
                        setMilestoneTitle('');
                        setMilestoneDate('');
                      }
                    )
                  }
                >
                  <Input
                    required
                    maxLength={160}
                    aria-label={t('milestoneTitle')}
                    placeholder={t('milestoneTitle')}
                    value={milestoneTitle}
                    onChange={(event) => setMilestoneTitle(event.target.value)}
                  />
                  <Input
                    type="date"
                    aria-label={t('dueDate')}
                    value={milestoneDate}
                    onChange={(event) => setMilestoneDate(event.target.value)}
                  />
                  <Button type="submit" disabled={saving}>
                    <Plus className="mr-2 size-4" aria-hidden />
                    {t('addMilestone')}
                  </Button>
                </form>
              )}
              {milestones.length === 0 ? (
                <p className="text-muted-foreground py-5 text-center text-sm">
                  {t('noMilestones')}
                </p>
              ) : (
                <ul className="divide-border divide-y">
                  {milestones.map((milestone) => (
                    <li
                      key={milestone.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <div>
                        <p className="font-medium">{milestone.title}</p>
                        {milestone.due_date && (
                          <p className="text-muted-foreground mt-1 text-xs">
                            {t('dueDate')}:{' '}
                            {formatDate(milestone.due_date, locale)}
                          </p>
                        )}
                      </div>
                      {canEditTasks && !archived ? (
                        <select
                          className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                          aria-label={t('milestoneStatusLabel', {
                            title: milestone.title,
                          })}
                          value={milestone.status}
                          onChange={(event) => {
                            const status = MILESTONE_STATUSES.find(
                              (candidate) => candidate === event.target.value
                            );
                            if (status) {
                              void updateMilestone(milestone.id, status);
                            }
                          }}
                        >
                          {MILESTONE_STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {t(`milestoneStatus.${status}`)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="bg-muted rounded-full px-2.5 py-1 text-xs">
                          {t(`milestoneStatus.${milestone.status}`)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="border-border bg-card space-y-4 rounded-xl border p-5">
              <div>
                <h2 className="font-semibold">{t('tasks')}</h2>
                <p className="text-muted-foreground mt-1 text-sm">
                  {t('tasksDescription')}
                </p>
              </div>
              {canEditTasks && !archived && (
                <form
                  className="space-y-2"
                  onSubmit={(event) =>
                    void handleAction(
                      event,
                      `/api/artist/projects/${projectId}/tasks`,
                      {
                        title: taskTitle,
                        priority: taskPriority,
                        milestone_id: taskMilestone || null,
                        due_at: taskDate ? `${taskDate}T23:59:00.000Z` : null,
                      },
                      () => {
                        setTaskTitle('');
                        setTaskDate('');
                        setTaskPriority('medium');
                        setTaskMilestone('');
                      }
                    )
                  }
                >
                  <Input
                    required
                    maxLength={200}
                    aria-label={t('taskTitle')}
                    placeholder={t('taskTitle')}
                    value={taskTitle}
                    onChange={(event) => setTaskTitle(event.target.value)}
                  />
                  <div className="grid gap-2 sm:grid-cols-3">
                    <Input
                      type="date"
                      aria-label={t('dueDate')}
                      value={taskDate}
                      onChange={(event) => setTaskDate(event.target.value)}
                    />
                    <select
                      className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                      aria-label={t('priorityLabel')}
                      value={taskPriority}
                      onChange={(event) => {
                        const priority = TASK_PRIORITIES.find(
                          (candidate) => candidate === event.target.value
                        );
                        if (priority) setTaskPriority(priority);
                      }}
                    >
                      {TASK_PRIORITIES.map((priority) => (
                        <option key={priority} value={priority}>
                          {t(`priority.${priority}`)}
                        </option>
                      ))}
                    </select>
                    <select
                      className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                      aria-label={t('milestoneLabel')}
                      value={taskMilestone}
                      onChange={(event) => setTaskMilestone(event.target.value)}
                    >
                      <option value="">{t('noMilestone')}</option>
                      {milestones.map((milestone) => (
                        <option key={milestone.id} value={milestone.id}>
                          {milestone.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Button type="submit" disabled={saving}>
                    <Plus className="mr-2 size-4" aria-hidden />
                    {t('addTask')}
                  </Button>
                </form>
              )}
              {tasks.length === 0 ? (
                <p className="text-muted-foreground py-5 text-center text-sm">
                  {t('noTasks')}
                </p>
              ) : (
                <ul className="divide-border divide-y">
                  {tasks.map((task) => (
                    <li
                      key={task.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <div className="min-w-0">
                        <p className="font-medium">{task.title}</p>
                        <p className="text-muted-foreground mt-1 text-xs">
                          {t(`priority.${task.priority}`)}
                          {task.due_at &&
                            ` · ${t('dueDate')}: ${formatDate(task.due_at, locale)}`}
                          {task.milestone_id &&
                            ` · ${milestones.find((item) => item.id === task.milestone_id)?.title ?? ''}`}
                        </p>
                      </div>
                      {canEditTasks && !archived ? (
                        <select
                          className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                          aria-label={t('taskStatusLabel', {
                            title: task.title,
                          })}
                          value={task.status}
                          onChange={(event) => {
                            const status = TASK_STATUSES.find(
                              (candidate) => candidate === event.target.value
                            );
                            if (status) void updateTask(task.id, status);
                          }}
                        >
                          {TASK_STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {t(`taskStatus.${status}`)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="bg-muted rounded-full px-2.5 py-1 text-xs">
                          {t(`taskStatus.${task.status}`)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      ) : null}
    </section>
  );
}
