'use client';

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock3,
  FolderKanban,
  ListChecks,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/hooks/use-auth';
import { useTableRealtime } from '@/hooks/use-table-realtime';
import { TaskDetailDialog } from '@/components/tasks/task-detail-dialog';
import { TaskFormDialog } from '@/components/tasks/task-form-dialog';
import {
  formatDateTime,
  readApiError,
  SELECT_CLASS,
  TASK_PRIORITY_STYLES,
  TASK_STATUS_STYLES,
} from '@/components/tasks/task-ui';
import { canManageArtistTasks } from '@/lib/artist-workspace/roles';
import type {
  ArtistTask,
  TaskListResponse,
  TaskMember,
  TaskProjectOption,
} from '@/lib/artist-workspace/task-types';
import {
  TASK_STATUSES,
  type TaskStatus,
} from '@/lib/artist-workspace/work-item-validation';

const VIEWS = ['kanban', 'list', 'calendar', 'my', 'team', 'overdue'] as const;
type TaskView = (typeof VIEWS)[number];

const PENDING_STATUSES: TaskStatus[] = [
  'backlog',
  'todo',
  'in_progress',
  'under_review',
];

const REALTIME_TABLES = [
  'artist_tasks',
  'artist_task_comments',
  'artist_task_attachments',
  'artist_task_activities',
  'artist_task_reviews',
  'artist_projects',
] as const;

const POLL_MS = 30_000;
const REALTIME_DEBOUNCE_MS = 1_000;

function parseView(value: string | null): TaskView {
  return VIEWS.includes(value as TaskView) ? (value as TaskView) : 'kanban';
}

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(date.getDate()).padStart(2, '0')}`;
}

function isOverdue(task: ArtistTask, now: number) {
  return (
    PENDING_STATUSES.includes(task.status) &&
    !!task.due_at &&
    Date.parse(task.due_at) < now
  );
}

function TaskBadge({
  status,
  label,
}: {
  status: TaskStatus;
  label: string;
}) {
  return (
    <span
      className={`inline-flex shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${TASK_STATUS_STYLES[status]}`}
    >
      {label}
    </span>
  );
}

export default function TasksPage() {
  return (
    <Suspense fallback={null}>
      <TasksPageInner />
    </Suspense>
  );
}

function TasksPageInner() {
  const t = useTranslations('Tasks');
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { artistWorkspaceRole } = useAuth();
  const canManage = artistWorkspaceRole
    ? canManageArtistTasks(artistWorkspaceRole)
    : false;

  const activeView = parseView(searchParams.get('view'));
  const projectFilter = searchParams.get('project') ?? '';
  const selectedTaskId = searchParams.get('task');

  const [tasks, setTasks] = useState<ArtistTask[]>([]);
  const [projects, setProjects] = useState<TaskProjectOption[]>([]);
  const [members, setMembers] = useState<TaskMember[]>([]);
  const [currentUserId, setCurrentUserId] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [pendingTaskId, setPendingTaskId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<TaskStatus | null>(null);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const requestRef = useRef(0);
  const debounceRef = useRef<number | null>(null);

  const loadTasks = useCallback(
    async (silent = false) => {
      const request = ++requestRef.current;
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const response = await fetch('/api/artist/tasks', {
          cache: 'no-store',
        });
        if (!response.ok) {
          throw new Error(await readApiError(response, t('api.loadFailed')));
        }
        const result = (await response.json()) as TaskListResponse;
        if (request !== requestRef.current) return;
        setTasks(result.tasks ?? []);
        setProjects(result.projects ?? []);
        setMembers(result.members ?? []);
        setCurrentUserId(result.currentUserId ?? '');
        setLoadError(null);
      } catch (caught) {
        if (request !== requestRef.current) return;
        const message =
          caught instanceof Error ? caught.message : t('api.loadFailed');
        console.error('[tasks] load failed:', caught);
        if (silent) {
          setActionError(message);
        } else {
          setLoadError(message);
        }
      } finally {
        if (request === requestRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [t]
  );

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  useEffect(() => {
    const tick = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadTasks(true);
    }, POLL_MS);
    return () => window.clearInterval(tick);
  }, [loadTasks]);

  useEffect(() => {
    const onFocus = () => void loadTasks(true);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void loadTasks(true);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadTasks]);

  useEffect(
    () => () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    },
    []
  );

  const scheduleRealtimeRefresh = useCallback(() => {
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      void loadTasks(true);
    }, REALTIME_DEBOUNCE_MS);
  }, [loadTasks]);

  useTableRealtime('tasks-list', REALTIME_TABLES, scheduleRealtimeRefresh);

  const updateParams = useCallback(
    (mutate: (params: URLSearchParams) => void) => {
      const params = new URLSearchParams(searchParams.toString());
      mutate(params);
      const query = params.toString();
      router.replace(query ? `/tasks?${query}` : '/tasks', { scroll: false });
    },
    [router, searchParams]
  );

  const setView = (view: TaskView) => {
    updateParams((params) => {
      if (view === 'kanban') params.delete('view');
      else params.set('view', view);
    });
  };

  const memberNames = useMemo(
    () =>
      new Map(
        members.map((member) => [
          member.user_id,
          member.full_name || member.email || t('unassignedMember'),
        ])
      ),
    [members, t]
  );
  const projectTitles = useMemo(
    () => new Map(projects.map((project) => [project.id, project.title])),
    [projects]
  );
  const memberName = useCallback(
    (id: string | null | undefined) =>
      id ? (memberNames.get(id) ?? t('unassignedMember')) : t('unassignedMember'),
    [memberNames, t]
  );

  const [now] = useState(() => Date.now());

  const filteredTasks = useMemo(() => {
    const query = search.trim().toLowerCase();
    return tasks.filter((task) => {
      if (projectFilter && task.project_id !== projectFilter) return false;
      if (assigneeFilter && task.assignee_user_id !== assigneeFilter) {
        return false;
      }
      if (!query) return true;
      const haystack = [
        task.title,
        task.description ?? '',
        projectTitles.get(task.project_id) ?? '',
        memberNames.get(task.assignee_user_id ?? '') ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [
    tasks,
    projectFilter,
    assigneeFilter,
    search,
    projectTitles,
    memberNames,
  ]);

  const displayedTasks = useMemo(() => {
    switch (activeView) {
      case 'my':
        return filteredTasks.filter(
          (task) => task.assignee_user_id === currentUserId
        );
      case 'overdue':
        return filteredTasks.filter((task) => isOverdue(task, now));
      case 'team':
      case 'list':
      case 'calendar':
      case 'kanban':
      default:
        return filteredTasks;
    }
  }, [activeView, filteredTasks, currentUserId, now]);

  const viewMeta: Record<TaskView, { label: string; icon: typeof ListChecks }> = {
    kanban: { label: t('views.kanban'), icon: ListChecks },
    list: { label: t('views.list'), icon: ListChecks },
    calendar: { label: t('views.calendar'), icon: CalendarDays },
    my: { label: t('views.my'), icon: CheckCircle2 },
    team: { label: t('views.team'), icon: Users },
    overdue: { label: t('views.overdue'), icon: CircleAlert },
  };

  const changeStatus = useCallback(
    async (task: ArtistTask, status: TaskStatus) => {
      if (!canManage || task.status === status) return;
      setPendingTaskId(task.id);
      setActionError(null);
      try {
        const response = await fetch(`/api/artist/tasks/${task.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
        });
        if (!response.ok) {
          throw new Error(await readApiError(response, t('api.updateFailed')));
        }
        const result = (await response.json()) as { task: ArtistTask };
        setTasks((current) =>
          current.map((candidate) =>
            candidate.id === task.id ? result.task : candidate
          )
        );
        void loadTasks(true);
      } catch (caught) {
        setActionError(
          caught instanceof Error ? caught.message : t('api.updateFailed')
        );
      } finally {
        setPendingTaskId(null);
      }
    },
    [canManage, loadTasks, t]
  );

  const handleDrop = (status: TaskStatus) => {
    setDragOverStatus(null);
    if (!draggingId) return;
    const task = tasks.find((candidate) => candidate.id === draggingId);
    setDraggingId(null);
    if (task) void changeStatus(task, status);
  };

  const emptyTitle =
    activeView === 'overdue'
      ? t('empty.overdueTitle')
      : activeView === 'my'
        ? t('empty.myTitle')
        : activeView === 'team'
          ? t('empty.teamTitle')
          : t('empty.title');
  const emptyDescription =
    activeView === 'overdue'
      ? t('empty.overdueDescription')
      : activeView === 'my'
        ? t('empty.myDescription')
        : activeView === 'team'
          ? t('empty.teamDescription')
          : t('empty.description');

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">{t('title')}</h2>
          <p className="text-muted-foreground mt-1 max-w-2xl text-sm">
            {t('description')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadTasks(true)}
            disabled={refreshing}
          >
            <RefreshCw
              className={`mr-1.5 size-3.5 ${refreshing ? 'animate-spin' : ''}`}
              aria-hidden
            />
            {t('refresh')}
          </Button>
          {canManage && (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="mr-1.5 size-3.5" aria-hidden />
              {t('newTask')}
            </Button>
          )}
        </div>
      </header>

      {!canManage && !loading && (
        <p className="border-border bg-muted/40 text-muted-foreground rounded-lg border px-3 py-2 text-sm">
          {t('readOnly')}
        </p>
      )}

      {actionError && (
        <div
          role="alert"
          className="border-destructive/40 bg-destructive/5 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm"
        >
          <span>{actionError}</span>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => setActionError(null)}
          >
            {t('dismiss')}
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-44 flex-1 sm:max-w-xs">
            <Search
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2"
              aria-hidden
            />
            <Input
              aria-label={t('filters.search')}
              placeholder={t('filters.searchPlaceholder')}
              className="pl-8"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <select
            aria-label={t('filters.project')}
            className={`${SELECT_CLASS} w-auto min-w-40`}
            value={projectFilter}
            onChange={(event) =>
              updateParams((params) => {
                if (event.target.value) {
                  params.set('project', event.target.value);
                } else {
                  params.delete('project');
                }
              })
            }
          >
            <option value="">{t('filters.allProjects')}</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.title}
                {project.archived_at ? ` (${t('filters.archivedProject')})` : ''}
              </option>
            ))}
          </select>
          <select
            aria-label={t('filters.assignee')}
            className={`${SELECT_CLASS} w-auto min-w-40`}
            value={assigneeFilter}
            onChange={(event) => setAssigneeFilter(event.target.value)}
          >
            <option value="">{t('filters.allAssignees')}</option>
            {members.map((member) => (
              <option key={member.user_id} value={member.user_id}>
                {member.full_name || member.email || member.user_id}
              </option>
            ))}
          </select>
          {(search || projectFilter || assigneeFilter) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearch('');
                setAssigneeFilter('');
                updateParams((params) => params.delete('project'));
              }}
            >
              {t('filters.clear')}
            </Button>
          )}
        </div>

        <div className="border-border flex flex-wrap gap-1 rounded-lg border p-1">
          {VIEWS.map((view) => {
            const meta = viewMeta[view];
            const Icon = meta.icon;
            const count =
              view === 'my'
                ? filteredTasks.filter(
                    (task) => task.assignee_user_id === currentUserId
                  ).length
                : view === 'overdue'
                  ? filteredTasks.filter((task) => isOverdue(task, now)).length
                  : filteredTasks.length;
            return (
              <button
                key={view}
                type="button"
                onClick={() => setView(view)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeView === view
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                <Icon className="size-3.5" aria-hidden />
                {meta.label}
                <span
                  className={`rounded-full px-1.5 text-[10px] tabular-nums ${
                    activeView === view
                      ? 'bg-primary-foreground/20'
                      : 'bg-muted'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {loading && tasks.length === 0 ? (
        <div
          className="flex justify-center py-20"
          role="status"
          aria-label={t('loading')}
        >
          <Loader2 className="text-muted-foreground size-5 animate-spin" />
        </div>
      ) : loadError && tasks.length === 0 ? (
        <div className="border-border rounded-xl border border-dashed px-6 py-14 text-center">
          <p className="text-muted-foreground text-sm">{loadError}</p>
          <Button
            className="mt-4"
            variant="outline"
            onClick={() => void loadTasks()}
          >
            {t('retry')}
          </Button>
        </div>
      ) : tasks.length === 0 ? (
        <div className="border-border rounded-xl border border-dashed px-6 py-14 text-center">
          <ListChecks
            className="text-muted-foreground mx-auto size-6"
            aria-hidden
          />
          <h3 className="mt-3 font-medium">{emptyTitle}</h3>
          <p className="text-muted-foreground mt-1 text-sm">
            {emptyDescription}
          </p>
          {canManage && (
            <Button className="mt-5" onClick={() => setCreateOpen(true)}>
              <Plus className="mr-1.5 size-4" aria-hidden />
              {t('newTask')}
            </Button>
          )}
        </div>
      ) : (
        <>
          {(activeView === 'kanban' || activeView === 'list') &&
            displayedTasks.length === 0 &&
            activeView === 'list' && (
              <div className="border-border rounded-xl border border-dashed px-6 py-12 text-center">
                <p className="text-muted-foreground text-sm">
                  {t('empty.filtered')}
                </p>
              </div>
            )}

          {activeView === 'kanban' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
              {TASK_STATUSES.map((status) => {
                const columnTasks = displayedTasks.filter(
                  (task) => task.status === status
                );
                return (
                  <div
                    key={status}
                    onDragOver={(event) => {
                      if (!canManage) return;
                      event.preventDefault();
                      setDragOverStatus(status);
                    }}
                    onDragLeave={() => {
                      setDragOverStatus((current) =>
                        current === status ? null : current
                      );
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      handleDrop(status);
                    }}
                    className={`border-border bg-muted/20 flex min-h-64 flex-col rounded-xl border transition-colors ${
                      dragOverStatus === status
                        ? 'border-primary bg-primary/5'
                        : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 border-b px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <span
                          className={`size-2 rounded-full ${TASK_STATUS_STYLES[status].split(' ')[0]}`}
                          aria-hidden
                        />
                        <span className="text-xs font-semibold">
                          {t(`status.${status}`)}
                        </span>
                      </div>
                      <span className="bg-background text-muted-foreground rounded-full px-1.5 py-0.5 text-[10px] tabular-nums">
                        {columnTasks.length}
                      </span>
                    </div>
                    <div className="flex flex-1 flex-col gap-2 p-2">
                      {columnTasks.length === 0 ? (
                        <p className="text-muted-foreground py-6 text-center text-xs">
                          {t('kanban.emptyColumn')}
                        </p>
                      ) : (
                        columnTasks.map((task) => {
                          const overdue = isOverdue(task, now);
                          return (
                            <div
                              key={task.id}
                              role="button"
                              tabIndex={0}
                              draggable={canManage}
                              onDragStart={(event) => {
                                setDraggingId(task.id);
                                event.dataTransfer.effectAllowed = 'move';
                                event.dataTransfer.setData(
                                  'text/plain',
                                  task.id
                                );
                              }}
                              onDragEnd={() => {
                                setDraggingId(null);
                                setDragOverStatus(null);
                              }}
                              onClick={() => updateParams((params) => params.set('task', task.id))}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault();
                                  updateParams((params) =>
                                    params.set('task', task.id)
                                  );
                                }
                              }}
                              className={`bg-background hover:border-primary/50 cursor-pointer rounded-lg border p-2.5 shadow-xs transition-colors ${
                                draggingId === task.id ? 'opacity-50' : ''
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="line-clamp-2 text-sm font-medium">
                                  {task.title}
                                </span>
                                <span
                                  className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${TASK_PRIORITY_STYLES[task.priority]}`}
                                >
                                  {t(`priority.${task.priority}`)}
                                </span>
                              </div>
                              <div className="text-muted-foreground mt-2 space-y-1 text-xs">
                                <div className="flex items-center gap-1">
                                  <FolderKanban
                                    className="size-3 shrink-0"
                                    aria-hidden
                                  />
                                  <span className="truncate">
                                    {projectTitles.get(task.project_id) ??
                                      t('unknownProject')}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-1">
                                  <span className="inline-flex items-center gap-1">
                                    <Users
                                      className="size-3 shrink-0"
                                      aria-hidden
                                    />
                                    <span className="truncate">
                                      {memberName(task.assignee_user_id)}
                                    </span>
                                  </span>
                                  {task.due_at && (
                                    <span
                                      className={`inline-flex items-center gap-1 ${
                                        overdue
                                          ? 'text-destructive font-medium'
                                          : ''
                                      }`}
                                    >
                                      <Clock3
                                        className="size-3 shrink-0"
                                        aria-hidden
                                      />
                                      {formatDateTime(task.due_at, locale)}
                                    </span>
                                  )}
                                </div>
                              </div>
                              {canManage && (
                                <select
                                  aria-label={t('moveStatus', {
                                    title: task.title,
                                  })}
                                  className={`${SELECT_CLASS} mt-2 h-7 text-xs`}
                                  value={task.status}
                                  disabled={pendingTaskId === task.id}
                                  onClick={(event) => event.stopPropagation()}
                                  onKeyDown={(event) => event.stopPropagation()}
                                  onChange={(event) => {
                                    const next = TASK_STATUSES.find(
                                      (candidate) =>
                                        candidate === event.target.value
                                    );
                                    if (next) void changeStatus(task, next);
                                  }}
                                >
                                  {TASK_STATUSES.map((option) => (
                                    <option key={option} value={option}>
                                      {t(`status.${option}`)}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {activeView === 'calendar' && (
            <CalendarView
              tasks={displayedTasks}
              month={calendarMonth}
              setMonth={setCalendarMonth}
              locale={locale}
              projectTitles={projectTitles}
              memberName={memberName}
              t={t}
              onOpenTask={(id) =>
                updateParams((params) => params.set('task', id))
              }
            />
          )}

          {activeView !== 'kanban' && activeView !== 'calendar' && (
            <TaskListTable
              tasks={displayedTasks}
              locale={locale}
              projectTitles={projectTitles}
              memberName={memberName}
              canManage={canManage}
              pendingTaskId={pendingTaskId}
              onOpenTask={(id) =>
                updateParams((params) => params.set('task', id))
              }
              onStatusChange={(task, status) => void changeStatus(task, status)}
              now={now}
              t={t}
            />
          )}

          {activeView !== 'kanban' &&
            activeView !== 'list' &&
            displayedTasks.length === 0 && (
              <div className="border-border rounded-xl border border-dashed px-6 py-12 text-center">
                <h3 className="font-medium">{emptyTitle}</h3>
                <p className="text-muted-foreground mt-1 text-sm">
                  {emptyDescription}
                </p>
              </div>
            )}
        </>
      )}

      {createOpen && (
        <TaskFormDialog
          task={null}
          projects={projects}
          members={members}
          currentUserId={currentUserId}
          defaultProjectId={projectFilter || undefined}
          onClose={() => setCreateOpen(false)}
          onSaved={(task) => {
            setCreateOpen(false);
            setTasks((current) => [task, ...current]);
            void loadTasks(true);
            updateParams((params) => params.set('task', task.id));
          }}
        />
      )}

      {selectedTaskId && (
        <TaskDetailDialog
          key={selectedTaskId}
          taskId={selectedTaskId}
          projects={projects}
          members={members}
          currentUserId={currentUserId}
          canManage={canManage}
          onClose={() =>
            updateParams((params) => params.delete('task'))
          }
          onChanged={() => void loadTasks(true)}
          onOpenTask={(id) =>
            updateParams((params) => params.set('task', id))
          }
        />
      )}
    </section>
  );
}

function TaskListTable({
  tasks,
  locale,
  projectTitles,
  memberName,
  canManage,
  pendingTaskId,
  onOpenTask,
  onStatusChange,
  now,
  t,
}: {
  tasks: ArtistTask[];
  locale: string;
  projectTitles: Map<string, string>;
  memberName: (id: string | null | undefined) => string;
  canManage: boolean;
  pendingTaskId: string | null;
  onOpenTask: (id: string) => void;
  onStatusChange: (task: ArtistTask, status: TaskStatus) => void;
  now: number;
  t: ReturnType<typeof useTranslations>;
}) {
  return (
    <div className="border-border overflow-x-auto rounded-xl border">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="bg-muted/40 text-muted-foreground text-left text-xs">
          <tr>
            <th className="px-3 py-2.5 font-medium">{t('list.task')}</th>
            <th className="px-3 py-2.5 font-medium">{t('list.project')}</th>
            <th className="px-3 py-2.5 font-medium">{t('list.status')}</th>
            <th className="px-3 py-2.5 font-medium">{t('list.priority')}</th>
            <th className="px-3 py-2.5 font-medium">{t('list.assignee')}</th>
            <th className="px-3 py-2.5 font-medium">{t('list.dueDate')}</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {tasks.map((task) => {
            const overdue = isOverdue(task, now);
            return (
              <tr
                key={task.id}
                onClick={() => onOpenTask(task.id)}
                className="hover:bg-muted/40 cursor-pointer transition-colors"
              >
                <td className="max-w-72 px-3 py-2.5">
                  <div className="truncate font-medium">{task.title}</div>
                  {task.description && (
                    <div className="text-muted-foreground truncate text-xs">
                      {task.description}
                    </div>
                  )}
                </td>
                <td className="text-muted-foreground px-3 py-2.5 text-xs">
                  {projectTitles.get(task.project_id) ?? t('unknownProject')}
                </td>
                <td
                  className="px-3 py-2.5"
                  onClick={(event) => event.stopPropagation()}
                >
                  {canManage ? (
                    <select
                      aria-label={t('moveStatus', { title: task.title })}
                      className={`${SELECT_CLASS} h-7 w-36 text-xs`}
                      value={task.status}
                      disabled={pendingTaskId === task.id}
                      onChange={(event) => {
                        const next = TASK_STATUSES.find(
                          (candidate) => candidate === event.target.value
                        );
                        if (next) onStatusChange(task, next);
                      }}
                    >
                      {TASK_STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {t(`status.${status}`)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <TaskBadge
                      status={task.status}
                      label={t(`status.${task.status}`)}
                    />
                  )}
                </td>
                <td className="px-3 py-2.5">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${TASK_PRIORITY_STYLES[task.priority]}`}
                  >
                    {t(`priority.${task.priority}`)}
                  </span>
                </td>
                <td className="text-muted-foreground px-3 py-2.5 text-xs">
                  {memberName(task.assignee_user_id)}
                </td>
                <td
                  className={`px-3 py-2.5 text-xs whitespace-nowrap ${
                    overdue ? 'text-destructive font-medium' : 'text-muted-foreground'
                  }`}
                >
                  {task.due_at
                    ? formatDateTime(task.due_at, locale)
                    : t('detail.notSet')}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CalendarView({
  tasks,
  month,
  setMonth,
  locale,
  projectTitles,
  memberName,
  t,
  onOpenTask,
}: {
  tasks: ArtistTask[];
  month: Date;
  setMonth: (date: Date) => void;
  locale: string;
  projectTitles: Map<string, string>;
  memberName: (id: string | null | undefined) => string;
  t: ReturnType<typeof useTranslations>;
  onOpenTask: (id: string) => void;
}) {
  const todayKey = localDateKey(new Date());
  const firstOfMonth = new Date(month.getFullYear(), month.getMonth(), 1);
  const gridStart = new Date(firstOfMonth);
  gridStart.setDate(firstOfMonth.getDate() - firstOfMonth.getDay());

  const cells = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + index);
    return date;
  });

  const tasksByDate = new Map<string, ArtistTask[]>();
  let unscheduled = 0;
  for (const task of tasks) {
    if (!task.due_at) {
      unscheduled += 1;
      continue;
    }
    const key = localDateKey(new Date(task.due_at));
    const list = tasksByDate.get(key) ?? [];
    list.push(task);
    tasksByDate.set(key, list);
  }

  const weekdayLabels = Array.from({ length: 7 }, (_, index) =>
    new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(
      new Date(2024, 0, 7 + index)
    )
  );
  const monthLabel = new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
  }).format(firstOfMonth);

  return (
    <div className="border-border overflow-hidden rounded-xl border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5">
        <h3 className="text-sm font-semibold">{monthLabel}</h3>
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={t('calendar.previousMonth')}
            onClick={() =>
              setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))
            }
          >
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))
            }
          >
            {t('calendar.today')}
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={t('calendar.nextMonth')}
            onClick={() =>
              setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))
            }
          >
            <ChevronRight className="size-4" aria-hidden />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-7 border-b bg-muted/30">
        {weekdayLabels.map((label) => (
          <div
            key={label}
            className="text-muted-foreground px-2 py-1.5 text-center text-[11px] font-medium"
          >
            {label}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {cells.map((date) => {
          const key = localDateKey(date);
          const dayTasks = tasksByDate.get(key) ?? [];
          const inMonth = date.getMonth() === month.getMonth();
          return (
            <div
              key={key}
              className={`min-h-28 border-r border-b p-1.5 last:border-r-0 [&:nth-child(7n)]:border-r-0 ${
                inMonth ? 'bg-background' : 'bg-muted/30'
              }`}
            >
              <div className="mb-1 flex items-center justify-between">
                <span
                  className={`inline-flex size-6 items-center justify-center rounded-full text-xs ${
                    key === todayKey
                      ? 'bg-primary text-primary-foreground font-semibold'
                      : inMonth
                        ? ''
                        : 'text-muted-foreground'
                  }`}
                >
                  {date.getDate()}
                </span>
                {dayTasks.length > 0 && (
                  <span className="text-muted-foreground text-[10px] tabular-nums">
                    {dayTasks.length}
                  </span>
                )}
              </div>
              <div className="space-y-1">
                {dayTasks.map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => onOpenTask(task.id)}
                    title={`${task.title} · ${
                      projectTitles.get(task.project_id) ?? t('unknownProject')
                    } · ${memberName(task.assignee_user_id)}`}
                    className={`block w-full truncate rounded px-1.5 py-1 text-left text-[11px] font-medium ${
                      TASK_STATUS_STYLES[task.status]
                    }`}
                  >
                    {task.title}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {unscheduled > 0 && (
        <div className="text-muted-foreground border-t px-3 py-2 text-xs">
          {t('calendar.unscheduled', { count: unscheduled })}
        </div>
      )}
    </div>
  );
}
