'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  Briefcase,
  CalendarDays,
  CheckCircle2,
  CircleAlert,
  Clock,
  Clock3,
  FolderKanban,
  ListChecks,
  Loader2,
  Mail,
  MapPin,
  Music2,
  RefreshCw,
  Users,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useTableRealtime } from '@/hooks/use-table-realtime';
import { ActivityTrendChart } from '@/components/dashboard/activity-trend-chart';
import { TaskStatusRing } from '@/components/dashboard/task-status-ring';
import type {
  OperationalActivityItem,
  OperationalDashboardData,
  ScheduleItem,
  TaskOverviewItem,
} from '@/lib/dashboard/operational-types';

const REALTIME_TABLES = [
  'artist_tasks',
  'artist_task_comments',
  'artist_task_attachments',
  'artist_task_activities',
  'artist_task_reviews',
  'artist_projects',
  'artist_calendar_events',
  'artist_correspondence',
  'artist_follow_ups',
  'artist_recording_sessions',
  'artist_recording_versions',
] as const;

const POLL_MS = 30_000;
const REALTIME_DEBOUNCE_MS = 1_200;



const PRIORITY_STYLES: Record<string, string> = {
  low: 'bg-slate-500/10 text-slate-600 dark:text-slate-300',
  medium: 'bg-blue-500/10 text-blue-700 dark:text-blue-300',
  high: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  urgent: 'bg-red-500/10 text-red-700 dark:text-red-300',
};

const SCHEDULE_KIND_STYLES: Record<string, string> = {
  meeting: 'bg-blue-500/10 text-blue-700 dark:text-blue-300',
  recording: 'bg-violet-500/10 text-violet-700 dark:text-violet-300',
  rehearsal: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  interview: 'bg-teal-500/10 text-teal-700 dark:text-teal-300',
  deadline: 'bg-red-500/10 text-red-700 dark:text-red-300',
  event: 'bg-muted text-muted-foreground',
};

function localTodayWindow() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { from: start.toISOString(), to: end.toISOString() };
}

function formatTime(value: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatDateTime(value: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function formatDateOnly(value: string, locale: string) {
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = isDateOnly
    ? new Date(`${value}T00:00:00.000Z`)
    : new Date(value);
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeZone: isDateOnly ? 'UTC' : undefined,
  }).format(date);
}

function formatRelativeActivity(value: string, locale: string, now: number) {
  const target = Date.parse(value);
  if (!Number.isFinite(target)) return formatDateTime(value, locale);
  const diffSeconds = Math.round((target - now) / 1000);
  const abs = Math.abs(diffSeconds);
  if (abs < 60) {
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(
      diffSeconds,
      'second'
    );
  }
  if (abs < 3600) {
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(
      Math.round(diffSeconds / 60),
      'minute'
    );
  }
  if (abs < 86400) {
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(
      Math.round(diffSeconds / 3600),
      'hour'
    );
  }
  if (abs < 86400 * 7) {
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(
      Math.round(diffSeconds / 86400),
      'day'
    );
  }
  return formatDateTime(value, locale);
}

function scheduleIcon(kind: ScheduleItem['kind']) {
  switch (kind) {
    case 'recording':
      return Music2;
    case 'rehearsal':
      return Users;
    case 'meeting':
    case 'interview':
      return CalendarDays;
    case 'deadline':
      return Clock3;
    default:
      return Clock;
  }
}

function activityIcon(type: OperationalActivityItem['type']) {
  switch (type) {
    case 'project':
      return FolderKanban;
    case 'task':
      return ListChecks;
    case 'correspondence':
      return Mail;
    case 'recording':
      return Music2;
    case 'outreach':
      return Briefcase;
  }
}

function Panel({
  title,
  description,
  action,
  children,
  className,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`border-border bg-card flex flex-col rounded-xl border shadow-xs ${className ?? ''}`}
    >
      <header className="flex items-start justify-between gap-3 border-b px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          {description && (
            <p className="text-muted-foreground mt-0.5 text-xs">
              {description}
            </p>
          )}
        </div>
        {action}
      </header>
      <div className="min-h-0 flex-1 p-4">{children}</div>
    </section>
  );
}

function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-muted-foreground py-6 text-center text-sm">{children}</p>
  );
}

function TaskOverviewList({
  title,
  items,
  emptyLabel,
  locale,
}: {
  title: string;
  items: TaskOverviewItem[];
  emptyLabel: string;
  locale: string;
}) {
  return (
    <div className="min-w-0">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold tracking-wide uppercase">
          {title}
        </h4>
        <span className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums">
          {items.length}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="text-muted-foreground text-xs">{emptyLabel}</p>
      ) : (
        <ul className="space-y-1.5">
          {items.slice(0, 5).map((task) => (
            <li key={task.id}>
              <Link
                href={`/tasks?task=${task.id}`}
                className="hover:bg-muted/60 block rounded-lg border border-transparent px-2 py-1.5 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="line-clamp-1 text-sm font-medium">
                    {task.title}
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                      PRIORITY_STYLES[task.priority] ?? PRIORITY_STYLES.medium
                    }`}
                  >
                    {task.priority}
                  </span>
                </div>
                <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                  {task.projectTitle && <span>{task.projectTitle}</span>}
                  {task.due_at && (
                    <span className="inline-flex items-center gap-1">
                      <Clock3 className="size-3" aria-hidden />
                      {formatDateOnly(task.due_at, locale)}
                    </span>
                  )}
                  {task.assigneeName && <span>{task.assigneeName}</span>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function DashboardPage() {
  const t = useTranslations('OperationalDashboard');
  const tp = useTranslations('Projects');
  const locale = useLocale();

  const [data, setData] = useState<OperationalDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const requestRef = useRef(0);
  const debounceRef = useRef<number | null>(null);

  const loadDashboard = useCallback(async () => {
    const request = ++requestRef.current;
    setRefreshing(true);
    try {
      const { from, to } = localTodayWindow();
      const response = await fetch(
        `/api/artist/dashboard?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        { cache: 'no-store' }
      );
      const result = (await response.json().catch(() => null)) as
        | (OperationalDashboardData & { error?: string })
        | null;
      if (request !== requestRef.current) return;
      if (!response.ok || !result || !result.stats) {
        throw new Error(result?.error || t('loadFailed'));
      }
      setData(result);
      setError(null);
      setNow(Date.now());
    } catch (caught) {
      if (request !== requestRef.current) return;
      console.error('[operational dashboard] load failed:', caught);
      setError(caught instanceof Error ? caught.message : t('loadFailed'));
    } finally {
      if (request === requestRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [t]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const tick = window.setInterval(() => {
      setNow(Date.now());
      if (document.visibilityState === 'visible') void loadDashboard();
    }, POLL_MS);
    return () => window.clearInterval(tick);
  }, [loadDashboard]);

  useEffect(() => {
    const onFocus = () => void loadDashboard();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void loadDashboard();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadDashboard]);

  useEffect(
    () => () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    },
    []
  );

  const scheduleRealtimeRefresh = useCallback(() => {
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      void loadDashboard();
    }, REALTIME_DEBOUNCE_MS);
  }, [loadDashboard]);

  useTableRealtime(
    'operational-dashboard',
    REALTIME_TABLES,
    scheduleRealtimeRefresh
  );

  const stats = useMemo(() => {
    if (!data) return [];
    return [
      {
        key: 'activeProjects',
        label: t('stats.activeProjects'),
        value: data.stats.activeProjects ?? 0,
        icon: FolderKanban,
        tone: 'text-blue-600 bg-blue-500/10 dark:text-blue-300',
        href: '/projects',
      },
      {
        key: 'pendingTasks',
        label: t('stats.pendingTasks'),
        value: data.stats.pendingTasks ?? 0,
        icon: ListChecks,
        tone: 'text-amber-600 bg-amber-500/10 dark:text-amber-300',
        href: '/tasks',
      },
      {
        key: 'completedTasks',
        label: t('stats.completedTasks'),
        value: data.stats.completedTasks ?? 0,
        icon: CheckCircle2,
        tone: 'text-emerald-600 bg-emerald-500/10 dark:text-emerald-300',
        href: '/tasks?view=list',
      },
      {
        key: 'overdueTasks',
        label: t('stats.overdueTasks'),
        value: data.stats.overdueTasks ?? 0,
        icon: CircleAlert,
        tone: 'text-red-600 bg-red-500/10 dark:text-red-300',
        href: '/tasks?view=overdue',
      },
      {
        key: 'upcomingSessions',
        label: t('stats.upcomingSessions'),
        value: data.stats.upcomingSessions ?? 0,
        icon: Music2,
        tone: 'text-violet-600 bg-violet-500/10 dark:text-violet-300',
        href: '/recordings',
      },
      {
        key: 'pendingCorrespondence',
        label: t('stats.pendingCorrespondence'),
        value: data.stats.pendingCorrespondence ?? 0,
        icon: Mail,
        tone: 'text-teal-600 bg-teal-500/10 dark:text-teal-300',
        href: '/outreach',
      },
      {
        key: 'outreachOpportunities',
        label: t('stats.outreachOpportunities'),
        value: data.stats.outreachOpportunities ?? 0,
        icon: Briefcase,
        tone: 'text-pink-600 bg-pink-500/10 dark:text-pink-300',
        href: '/outreach',
      },
    ];
  }, [data, t]);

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
          <span className="text-muted-foreground inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs">
            <span
              className="size-1.5 rounded-full bg-emerald-500"
              aria-hidden
            />
            {t('live')}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadDashboard()}
            disabled={refreshing}
          >
            <RefreshCw
              className={`mr-1.5 size-3.5 ${refreshing ? 'animate-spin' : ''}`}
              aria-hidden
            />
            {refreshing ? t('refreshing') : t('refresh')}
          </Button>
          <Button size="sm" render={<Link href="/tasks" />}>
            <ListChecks className="mr-1.5 size-3.5" aria-hidden />
            {t('openTasks')}
          </Button>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="border-destructive/40 bg-destructive/5 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm"
        >
          <span>{error}</span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadDashboard()}
          >
            {t('retry')}
          </Button>
        </div>
      )}

      {loading && !data ? (
        <div
          className="flex justify-center py-24"
          role="status"
          aria-label={t('loading')}
        >
          <Loader2 className="text-muted-foreground size-5 animate-spin" />
        </div>
      ) : !data ? (
        <div className="border-border rounded-xl border border-dashed px-6 py-14 text-center">
          <p className="text-muted-foreground text-sm">{t('loadFailed')}</p>
          <Button
            className="mt-4"
            variant="outline"
            onClick={() => void loadDashboard()}
          >
            {t('retry')}
          </Button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
            {stats.map((stat) => (
              <Link
                key={stat.key}
                href={stat.href}
                className="border-border bg-card hover:border-primary/40 rounded-xl border p-3 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground text-[11px] leading-tight font-medium">
                    {stat.label}
                  </span>
                  <span
                    className={`flex size-7 shrink-0 items-center justify-center rounded-lg ${stat.tone}`}
                  >
                    <stat.icon className="size-3.5" aria-hidden />
                  </span>
                </div>
                <p className="mt-2 text-2xl font-semibold tabular-nums">
                  {stat.value}
                </p>
              </Link>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
            <Panel title={t('todaySchedule.title')}>
              {data.todaySchedule.length === 0 ? (
                <EmptyState>{t('todaySchedule.empty')}</EmptyState>
              ) : (
                <ul className="divide-y">
                  {data.todaySchedule.map((item) => {
                    const Icon = scheduleIcon(item.kind);
                    const content = (
                      <div className="flex items-start gap-3 px-1 py-2.5">
                        <div className="w-14 shrink-0 pt-0.5 text-xs font-medium tabular-nums">
                          {formatTime(item.startsAt, locale)}
                          {item.endsAt && (
                            <div className="text-muted-foreground">
                              {formatTime(item.endsAt, locale)}
                            </div>
                          )}
                        </div>
                        <span
                          className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg ${
                            SCHEDULE_KIND_STYLES[item.kind] ??
                            SCHEDULE_KIND_STYLES.event
                          }`}
                        >
                          <Icon className="size-4" aria-hidden />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium">
                              {item.title}
                            </span>
                            <span className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-[10px] font-medium">
                              {t(`todaySchedule.scheduleKind.${item.kind}`)}
                            </span>
                          </div>
                          <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                            {item.location && (
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="size-3" aria-hidden />
                                {item.location}
                              </span>
                            )}
                            {item.projectName && (
                              <span className="inline-flex items-center gap-1">
                                <FolderKanban
                                  className="size-3"
                                  aria-hidden
                                />
                                {item.projectName}
                              </span>
                            )}
                            {item.source === 'task' && (
                              <span className="inline-flex items-center gap-1">
                                <ListChecks className="size-3" aria-hidden />
                                {t('todaySchedule.taskDeadline')}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                    return (
                      <li key={item.id}>
                        {item.taskId ? (
                          <Link
                            href={`/tasks?task=${item.taskId}`}
                            className="hover:bg-muted/50 block rounded-lg transition-colors"
                          >
                            {content}
                          </Link>
                        ) : (
                          content
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>

            <Panel
              title={t('taskOverview.title')}
              action={
                <Link
                  href="/tasks"
                  className="text-primary inline-flex items-center gap-1 text-xs font-medium hover:underline"
                >
                  {t('taskOverview.viewAllTasks')}
                </Link>
              }
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <TaskOverviewList
                  title={t('taskOverview.myTasks')}
                  items={data.taskOverview.myTasks}
                  emptyLabel={t('taskOverview.noTasks')}
                  locale={locale}
                />
                <TaskOverviewList
                  title={t('taskOverview.teamTasks')}
                  items={data.taskOverview.teamTasks}
                  emptyLabel={t('taskOverview.noTasks')}
                  locale={locale}
                />
                <TaskOverviewList
                  title={t('taskOverview.urgentTasks')}
                  items={data.taskOverview.urgentTasks}
                  emptyLabel={t('taskOverview.noTasks')}
                  locale={locale}
                />
                <TaskOverviewList
                  title={t('taskOverview.overdueTasks')}
                  items={data.taskOverview.overdueTasks}
                  emptyLabel={t('taskOverview.noTasks')}
                  locale={locale}
                />
              </div>
            </Panel>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Panel
              title={t('activeProjects.title')}
              action={
                <Link
                  href="/projects"
                  className="text-primary text-xs font-medium hover:underline"
                >
                  {t('activeProjects.viewAll')}
                </Link>
              }
            >
              {data.activeProjects.length === 0 ? (
                <EmptyState>{t('activeProjects.empty')}</EmptyState>
              ) : (
                <ul className="space-y-3">
                  {data.activeProjects.map((project) => (
                    <li key={project.id}>
                      <Link
                        href={`/projects/${project.id}`}
                        className="hover:bg-muted/40 block rounded-lg p-2 transition-colors"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-medium">
                            {project.name}
                          </span>
                          <span className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-[10px] font-medium">
                            {tp(`status.${project.status}`)}
                          </span>
                        </div>
                        <div className="mt-2 flex items-center gap-3">
                          <div className="bg-muted h-1.5 flex-1 overflow-hidden rounded-full">
                            <div
                              className="bg-primary h-full rounded-full transition-all"
                              style={{
                                width: `${Math.min(100, Math.max(0, project.progress))}%`,
                              }}
                            />
                          </div>
                          <span className="text-muted-foreground w-9 text-right text-xs tabular-nums">
                            {project.progress}%
                          </span>
                        </div>
                        <div className="text-muted-foreground mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                          <span className="inline-flex items-center gap-1">
                            <Users className="size-3" aria-hidden />
                            {project.managerName ?? t('activeProjects.unassigned')}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <CalendarDays className="size-3" aria-hidden />
                            {project.deadline
                              ? formatDateOnly(project.deadline, locale)
                              : t('activeProjects.noDeadline')}
                          </span>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel
              title={t('upcomingFollowUps.title')}
              action={
                <Link
                  href="/outreach"
                  className="text-primary text-xs font-medium hover:underline"
                >
                  {t('upcomingFollowUps.viewAll')}
                </Link>
              }
            >
              {data.upcomingFollowUps.length === 0 ? (
                <EmptyState>{t('upcomingFollowUps.empty')}</EmptyState>
              ) : (
                <ul className="divide-y">
                  {data.upcomingFollowUps.map((followUp) => (
                    <li
                      key={followUp.id}
                      className="flex flex-wrap items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium">
                            {followUp.contactName}
                          </span>
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                              PRIORITY_STYLES[followUp.priority] ??
                              PRIORITY_STYLES.medium
                            }`}
                          >
                            {followUp.priority}
                          </span>
                        </div>
                        <p className="text-muted-foreground mt-0.5 text-xs">
                          {followUp.title}
                        </p>
                        <div className="text-muted-foreground mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                          <span>
                            {t('upcomingFollowUps.opportunity')}:{' '}
                            {followUp.opportunity ??
                              t('upcomingFollowUps.noOpportunity')}
                          </span>
                          <span>
                            {t('upcomingFollowUps.lastCommunication')}:{' '}
                            {followUp.lastCommunication
                              ? formatDateOnly(
                                  followUp.lastCommunication,
                                  locale
                                )
                              : t('upcomingFollowUps.never')}
                          </span>
                        </div>
                      </div>
                      <div className="text-right text-xs">
                        <div className="text-muted-foreground">
                          {t('upcomingFollowUps.nextFollowUp')}
                        </div>
                        <div className="mt-0.5 font-medium">
                          {formatDateTime(followUp.nextFollowUp, locale)}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <ActivityTrendChart />
            <TaskStatusRing
              completed={data.stats.completedTasks}
              pending={data.stats.pendingTasks}
              overdue={data.stats.overdueTasks}
            />
          </div>

          <Panel title={t('recentActivity.title')}>
            {data.recentActivity.length === 0 ? (
              <EmptyState>{t('recentActivity.empty')}</EmptyState>
            ) : (
              <ul className="divide-y">
                {data.recentActivity.map((item) => {
                  const Icon = activityIcon(item.type);
                  const inner = (
                    <div className="flex items-start gap-3 px-1 py-2.5">
                      <span className="bg-muted text-muted-foreground mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg">
                        <Icon className="size-4" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium">
                            {item.title}
                          </span>
                          <span className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-[10px] font-medium">
                            {t(`recentActivity.types.${item.type}`)}
                          </span>
                        </div>
                        <p className="text-muted-foreground mt-0.5 text-xs">
                          {item.detail}
                          {item.actorName
                            ? ` · ${t('recentActivity.by', {
                                name: item.actorName,
                              })}`
                            : ''}
                        </p>
                      </div>
                      <span
                        className="text-muted-foreground shrink-0 text-xs whitespace-nowrap"
                        title={formatDateTime(item.timestamp, locale)}
                      >
                        {formatRelativeActivity(item.timestamp, locale, now)}
                      </span>
                    </div>
                  );
                  if (item.taskId) {
                    return (
                      <li key={item.id}>
                        <Link
                          href={`/tasks?task=${item.taskId}`}
                          className="hover:bg-muted/50 block rounded-lg transition-colors"
                        >
                          {inner}
                        </Link>
                      </li>
                    );
                  }
                  if (item.projectId) {
                    return (
                      <li key={item.id}>
                        <Link
                          href={`/projects/${item.projectId}`}
                          className="hover:bg-muted/50 block rounded-lg transition-colors"
                        >
                          {inner}
                        </Link>
                      </li>
                    );
                  }
                  return <li key={item.id}>{inner}</li>;
                })}
              </ul>
            )}
          </Panel>
        </>
      )}
    </section>
  );
}
