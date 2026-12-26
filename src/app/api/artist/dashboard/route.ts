import { NextResponse } from 'next/server';

import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account';
import { isPostgrestTableMissing } from '@/lib/artist-workspace/database-errors';
import type {
  ActiveProjectItem,
  OperationalActivityItem,
  OperationalDashboardData,
  ScheduleItem,
  TaskOverviewItem,
  UpcomingFollowUpItem,
} from '@/lib/dashboard/operational-types';
import { getT } from '@/lib/i18n/translate';

const t = getT('OperationalDashboard.api');

export const dynamic = 'force-dynamic';

const PENDING_TASK_STATUSES = new Set([
  'backlog',
  'todo',
  'in_progress',
  'under_review',
]);
const ACTIVE_PROJECT_STATUSES = new Set(['planning', 'active', 'on_hold']);
const WINDOW_LIMIT_MS = 48 * 60 * 60 * 1000;

function parseWindow(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  const from = searchParams.get('from');
  const to = searchParams.get('to');
  if (!from && !to) {
    const now = new Date();
    const start = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    );
    return {
      from: start,
      to: new Date(start.getTime() + 24 * 60 * 60 * 1000),
    };
  }
  if (!from || !to) return null;
  const start = new Date(from);
  const end = new Date(to);
  const rangeMs = end.getTime() - start.getTime();
  if (
    !Number.isFinite(start.getTime()) ||
    !Number.isFinite(end.getTime()) ||
    rangeMs <= 0 ||
    rangeMs > WINDOW_LIMIT_MS
  ) {
    return null;
  }
  return { from: start, to: end };
}

interface TaskRow {
  id: string;
  project_id: string;
  title: string;
  status: string;
  priority: string;
  assignee_user_id: string | null;
  start_at: string | null;
  due_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ProjectRow {
  id: string;
  title: string;
  status: string;
  manager_user_id: string | null;
  target_date: string | null;
  updated_at: string;
  created_at?: string;
}

interface CalendarEventRow {
  id: string;
  title: string;
  event_type: string;
  starts_at: string;
  ends_at: string;
  location: string | null;
  project_id: string | null;
  status: string;
}

interface RecordingSessionRow {
  id: string;
  title: string;
  session_type: string;
  status: string;
  starts_at: string | null;
  ends_at: string | null;
  location: string | null;
  updated_at: string;
  created_at?: string;
}

interface RecordingVersionRow {
  id: string;
  label: string;
  status: string;
  updated_at: string;
  created_at?: string;
}

interface FollowUpRow {
  id: string;
  contact_id: string;
  deal_id: string | null;
  title: string;
  priority: string;
  status: string;
  due_at: string;
  updated_at: string;
  created_at?: string;
}

interface CorrespondenceRow {
  id: string;
  contact_id: string;
  deal_id: string | null;
  channel: string;
  direction: string;
  subject: string | null;
  summary: string;
  occurred_at: string;
  created_at?: string;
}

interface ContactRow {
  id: string;
  name: string | null;
  phone: string;
  email: string | null;
}

interface DealRow {
  id: string;
  title: string;
  status: string | null;
  contact_id: string | null;
  updated_at?: string;
  created_at?: string;
}

interface ProfileRow {
  user_id: string;
  full_name: string | null;
  email: string | null;
}

interface TaskActivityRow {
  id: string;
  task_id: string;
  actor_user_id: string | null;
  action: string;
  field: string | null;
  old_value: string | null;
  new_value: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

function byTime(value: string | null | undefined) {
  if (!value) return Number.POSITIVE_INFINITY;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Number.POSITIVE_INFINITY;
}

function limitItems<T>(items: T[], limit = 12) {
  return items.slice(0, limit);
}

function activityDetail(
  action: string,
  field: string | null,
  oldValue: string | null,
  newValue: string | null
) {
  switch (action) {
    case 'created':
      return 'Task created';
    case 'updated':
      return field ? `Updated ${field.replaceAll('_', ' ')}` : 'Task updated';
    case 'status_changed':
      return `Status changed to ${newValue ?? 'unknown'}`;
    case 'priority_changed':
      return `Priority changed to ${newValue ?? 'unknown'}`;
    case 'project_changed':
      return 'Project changed';
    case 'start_date_changed':
      return 'Start date changed';
    case 'due_date_changed':
      return 'Due date changed';
    case 'estimate_changed':
      return 'Estimate changed';
    case 'assigned':
      return 'Task assigned';
    case 'reassigned':
      return 'Task reassigned';
    case 'unassigned':
      return 'Assignee cleared';
    case 'commented':
      return 'Comment added';
    case 'attachment_added':
      return 'Attachment added';
    case 'attachment_removed':
      return 'Attachment removed';
    case 'submitted_for_review':
      return 'Submitted for review';
    case 'approved':
      return 'Review approved';
    case 'revision_requested':
      return 'Revision requested';
    case 'archived':
      return 'Task archived';
    case 'restored':
      return 'Task restored';
    default:
      return oldValue && newValue
        ? `${oldValue} → ${newValue}`
        : 'Task updated';
  }
}

function taskToOverview(
  task: TaskRow,
  projectsById: Map<string, ProjectRow>,
  profilesById: Map<string, ProfileRow>
): TaskOverviewItem {
  return {
    id: task.id,
    title: task.title,
    status: task.status as TaskOverviewItem['status'],
    priority: task.priority as TaskOverviewItem['priority'],
    due_at: task.due_at,
    projectTitle: projectsById.get(task.project_id)?.title ?? null,
    assigneeName: task.assignee_user_id
      ? (profilesById.get(task.assignee_user_id)?.full_name ?? null)
      : null,
    assignee_user_id: task.assignee_user_id,
  };
}

export async function GET(request: Request) {
  try {
    const window = parseWindow(request);
    if (!window) {
      return NextResponse.json(
        { error: t('invalidRange') },
        { status: 400 }
      );
    }

    const context = await getCurrentAccount();
    const { supabase, accountId, userId } = context;
    const fromIso = window.from.toISOString();
    const toIso = window.to.toISOString();
    const now = new Date();
    const nowMs = now.getTime();

    const [
      projectsResult,
      tasksResult,
      eventsResult,
      sessionsResult,
      recentSessionsResult,
      versionsResult,
      followUpsResult,
      correspondenceResult,
      contactsResult,
      dealsResult,
      profilesResult,
      activitiesResult,
    ] = await Promise.all([
      supabase
        .from('artist_projects')
        .select('id, title, status, manager_user_id, target_date, updated_at, created_at')
        .eq('account_id', accountId)
        .is('archived_at', null)
        .order('target_date', { ascending: true, nullsFirst: false })
        .limit(200),
      supabase
        .from('artist_tasks')
        .select(
          'id, project_id, title, status, priority, assignee_user_id, start_at, due_at, completed_at, created_at, updated_at'
        )
        .eq('account_id', accountId)
        .is('archived_at', null)
        .order('due_at', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: false })
        .limit(1000),
      supabase
        .from('artist_calendar_events')
        .select(
          'id, title, event_type, starts_at, ends_at, location, project_id, status'
        )
        .eq('account_id', accountId)
        .eq('status', 'scheduled')
        .lt('starts_at', toIso)
        .gt('ends_at', fromIso)
        .order('starts_at', { ascending: true })
        .limit(250),
      supabase
        .from('artist_recording_sessions')
        .select(
          'id, title, session_type, status, starts_at, ends_at, location, updated_at, created_at'
        )
        .eq('account_id', accountId)
        .neq('status', 'cancelled')
        .not('starts_at', 'is', null)
        .gte('starts_at', fromIso)
        .order('starts_at', { ascending: true })
        .limit(500),
      supabase
        .from('artist_recording_sessions')
        .select(
          'id, title, session_type, status, starts_at, ends_at, location, updated_at, created_at'
        )
        .eq('account_id', accountId)
        .order('updated_at', { ascending: false })
        .limit(10),
      supabase
        .from('artist_recording_versions')
        .select('id, label, status, updated_at, created_at')
        .eq('account_id', accountId)
        .order('updated_at', { ascending: false })
        .limit(10),
      supabase
        .from('artist_follow_ups')
        .select(
          'id, contact_id, deal_id, title, priority, status, due_at, updated_at, created_at'
        )
        .eq('account_id', accountId)
        .order('due_at', { ascending: true })
        .limit(200),
      supabase
        .from('artist_correspondence')
        .select(
          'id, contact_id, deal_id, channel, direction, subject, summary, occurred_at, created_at'
        )
        .eq('account_id', accountId)
        .order('occurred_at', { ascending: false })
        .limit(500),
      supabase
        .from('contacts')
        .select('id, name, phone, email')
        .eq('account_id', accountId)
        .order('name', { ascending: true })
        .limit(1000),
      supabase
        .from('deals')
        .select('id, title, status, contact_id, updated_at, created_at')
        .eq('account_id', accountId)
        .order('updated_at', { ascending: false })
        .limit(500),
      supabase
        .from('profiles')
        .select('user_id, full_name, email')
        .eq('account_id', accountId)
        .order('full_name', { ascending: true })
        .limit(500),
      supabase
        .from('artist_task_activities')
        .select(
          'id, task_id, actor_user_id, action, field, old_value, new_value, metadata, created_at'
        )
        .eq('account_id', accountId)
        .order('created_at', { ascending: false })
        .limit(25),
    ]);

    const results: Array<
      [string, { data: unknown; error: unknown }]
    > = [
      ['load dashboard projects failed', projectsResult],
      ['load dashboard tasks failed', tasksResult],
      ['load dashboard calendar events failed', eventsResult],
      ['load dashboard recording sessions failed', sessionsResult],
      ['load dashboard recent recording sessions failed', recentSessionsResult],
      ['load dashboard recording versions failed', versionsResult],
      ['load dashboard follow-ups failed', followUpsResult],
      ['load dashboard correspondence failed', correspondenceResult],
      ['load dashboard contacts failed', contactsResult],
      ['load dashboard deals failed', dealsResult],
      ['load dashboard profiles failed', profilesResult],
      ['load dashboard task activities failed', activitiesResult],
    ];
    for (const [label, result] of results) {
      if (result.error) {
        console.error(`[operational dashboard] ${label}:`, result.error);
        if (isPostgrestTableMissing(result.error)) {
          return NextResponse.json(
            { error: t('schemaUnavailable') },
            { status: 503 }
          );
        }
        return NextResponse.json(
          { error: t('loadFailed') },
          { status: 500 }
        );
      }
    }

    const projects = (projectsResult.data ?? []) as ProjectRow[];
    const tasks = (tasksResult.data ?? []) as TaskRow[];
    const events = (eventsResult.data ?? []) as CalendarEventRow[];
    const sessions = (sessionsResult.data ?? []) as RecordingSessionRow[];
    const recentSessions = (recentSessionsResult.data ??
      []) as RecordingSessionRow[];
    const versions = (versionsResult.data ?? []) as RecordingVersionRow[];
    const followUps = (followUpsResult.data ?? []) as FollowUpRow[];
    const correspondence = (correspondenceResult.data ??
      []) as CorrespondenceRow[];
    const contacts = (contactsResult.data ?? []) as ContactRow[];
    const deals = (dealsResult.data ?? []) as DealRow[];
    const profiles = (profilesResult.data ?? []) as ProfileRow[];
    const taskActivities = (activitiesResult.data ??
      []) as TaskActivityRow[];

    const projectsById = new Map(projects.map((project) => [project.id, project]));
    const profilesById = new Map(
      profiles.map((profile) => [profile.user_id, profile])
    );
    const contactsById = new Map(
      contacts.map((contact) => [contact.id, contact])
    );
    const dealsById = new Map(deals.map((deal) => [deal.id, deal]));
    const tasksById = new Map(tasks.map((task) => [task.id, task]));

    const pendingTasks = tasks.filter((task) =>
      PENDING_TASK_STATUSES.has(task.status)
    );
    const completedTasks = tasks.filter((task) => task.status === 'completed');
    const overdueTasks = pendingTasks.filter(
      (task) => task.due_at && byTime(task.due_at) < nowMs
    );

    const activeProjects = projects.filter((project) =>
      ACTIVE_PROJECT_STATUSES.has(project.status)
    );

    const upcomingSessions = sessions.filter(
      (session) =>
        session.starts_at &&
        byTime(session.starts_at) >= nowMs &&
        session.status !== 'cancelled'
    );

    const pendingFollowUps = followUps.filter(
      (followUp) => followUp.status === 'pending'
    );
    const openDeals = deals.filter(
      (deal) => deal.status !== 'won' && deal.status !== 'lost'
    );

    // Today's schedule.
    const schedule: ScheduleItem[] = [];
    for (const event of events) {
      const kind =
        event.event_type === 'meeting' ||
        event.event_type === 'recording' ||
        event.event_type === 'rehearsal' ||
        event.event_type === 'interview' ||
        event.event_type === 'deadline'
          ? event.event_type
          : 'event';
      schedule.push({
        id: `event-${event.id}`,
        kind,
        eventType: event.event_type,
        title: event.title,
        startsAt: event.starts_at,
        endsAt: event.ends_at,
        location: event.location,
        projectName: event.project_id
          ? (projectsById.get(event.project_id)?.title ?? null)
          : null,
        source: 'calendar',
      });
    }
    for (const session of sessions) {
      if (!session.starts_at) continue;
      if (session.status === 'cancelled') continue;
      const end = session.ends_at ?? session.starts_at;
      const overlaps =
        byTime(session.starts_at) < window.to.getTime() &&
        byTime(end) > window.from.getTime();
      if (!overlaps) continue;
      schedule.push({
        id: `session-${session.id}`,
        kind: session.session_type === 'rehearsal' ? 'rehearsal' : 'recording',
        eventType: session.session_type,
        title: session.title,
        startsAt: session.starts_at,
        endsAt: session.ends_at,
        location: session.location,
        projectName: null,
        source: 'recording',
      });
    }
    for (const task of pendingTasks) {
      if (!task.due_at) continue;
      const dueMs = byTime(task.due_at);
      if (dueMs < window.from.getTime() || dueMs >= window.to.getTime()) {
        continue;
      }
      schedule.push({
        id: `task-${task.id}`,
        kind: 'deadline',
        eventType: 'deadline',
        title: task.title,
        startsAt: task.due_at,
        endsAt: null,
        location: null,
        projectName: projectsById.get(task.project_id)?.title ?? null,
        source: 'task',
        taskId: task.id,
      });
    }
    schedule.sort((a, b) => byTime(a.startsAt) - byTime(b.startsAt));

    // Task overview.
    const myTasks = pendingTasks.filter(
      (task) => task.assignee_user_id === userId
    );
    const teamTasks = pendingTasks.filter(
      (task) => task.assignee_user_id !== userId
    );
    const urgentTasks = pendingTasks.filter(
      (task) => task.priority === 'urgent'
    );

    // Active project progress.
    const projectTaskCounts = new Map<string, { completed: number; total: number }>();
    for (const task of tasks) {
      if (task.status === 'cancelled') continue;
      const counts = projectTaskCounts.get(task.project_id) ?? {
        completed: 0,
        total: 0,
      };
      counts.total += 1;
      if (task.status === 'completed') counts.completed += 1;
      projectTaskCounts.set(task.project_id, counts);
    }
    const activeProjectItems: ActiveProjectItem[] = activeProjects.map(
      (project) => {
        const counts = projectTaskCounts.get(project.id);
        const progress =
          counts && counts.total > 0
            ? Math.round((counts.completed / counts.total) * 100)
            : 0;
        return {
          id: project.id,
          name: project.title,
          progress,
          status: project.status,
          managerName: project.manager_user_id
            ? (profilesById.get(project.manager_user_id)?.full_name ?? null)
            : null,
          deadline: project.target_date,
        };
      }
    );

    // Recent activity.
    const recentActivity: OperationalActivityItem[] = [];
    for (const activity of taskActivities) {
      const task = tasksById.get(activity.task_id);
      recentActivity.push({
        id: `task-activity-${activity.id}`,
        type: 'task',
        title: task?.title ?? 'Task',
        detail: activityDetail(
          activity.action,
          activity.field,
          activity.old_value,
          activity.new_value
        ),
        timestamp: activity.created_at,
        actorName: activity.actor_user_id
          ? (profilesById.get(activity.actor_user_id)?.full_name ?? null)
          : null,
        taskId: activity.task_id,
      });
    }
    for (const project of projects) {
      const timestamp = project.updated_at ?? project.created_at;
      if (!timestamp) continue;
      if (nowMs - byTime(timestamp) > 30 * 24 * 60 * 60 * 1000) continue;
      recentActivity.push({
        id: `project-${project.id}-${timestamp}`,
        type: 'project',
        title: project.title,
        detail:
          project.created_at === project.updated_at
            ? 'Project created'
            : 'Project updated',
        timestamp,
        actorName: null,
        projectId: project.id,
      });
    }
    const lastCommunicationByContact = new Map<string, string>();
    for (const entry of correspondence) {
      if (!lastCommunicationByContact.has(entry.contact_id)) {
        lastCommunicationByContact.set(entry.contact_id, entry.occurred_at);
      }
      const contact = contactsById.get(entry.contact_id);
      recentActivity.push({
        id: `correspondence-${entry.id}`,
        type: 'correspondence',
        title: contact?.name ?? entry.subject ?? 'Correspondence',
        detail: entry.subject || entry.summary.slice(0, 140),
        timestamp: entry.occurred_at,
        actorName: null,
      });
    }
    for (const followUp of followUps) {
      if (nowMs - byTime(followUp.updated_at) > 30 * 24 * 60 * 60 * 1000) {
        continue;
      }
      recentActivity.push({
        id: `follow-up-${followUp.id}-${followUp.updated_at}`,
        type: 'outreach',
        title: followUp.title,
        detail: `Follow-up ${followUp.status}`,
        timestamp: followUp.updated_at,
        actorName: null,
      });
    }
    for (const deal of deals) {
      const timestamp = deal.updated_at ?? deal.created_at;
      if (!timestamp) continue;
      if (nowMs - byTime(timestamp) > 30 * 24 * 60 * 60 * 1000) continue;
      recentActivity.push({
        id: `deal-${deal.id}-${timestamp}`,
        type: 'outreach',
        title: deal.title,
        detail: `Opportunity ${deal.status ?? 'open'}`,
        timestamp,
        actorName: null,
      });
    }
    for (const session of recentSessions) {
      const timestamp = session.updated_at ?? session.created_at;
      if (!timestamp) continue;
      recentActivity.push({
        id: `recording-session-${session.id}-${timestamp}`,
        type: 'recording',
        title: session.title,
        detail: `Recording session ${session.status}`,
        timestamp,
        actorName: null,
      });
    }
    for (const version of versions) {
      const timestamp = version.updated_at ?? version.created_at;
      if (!timestamp) continue;
      recentActivity.push({
        id: `recording-version-${version.id}-${timestamp}`,
        type: 'recording',
        title: version.label,
        detail: `Version ${version.status}`,
        timestamp,
        actorName: null,
      });
    }
    recentActivity.sort((a, b) => byTime(b.timestamp) - byTime(a.timestamp));

    // Upcoming follow-ups.
    const upcomingFollowUps: UpcomingFollowUpItem[] = pendingFollowUps
      .slice(0, 20)
      .map((followUp) => {
        const contact = contactsById.get(followUp.contact_id);
        const deal = followUp.deal_id
          ? dealsById.get(followUp.deal_id)
          : null;
        return {
          id: followUp.id,
          contactName: contact?.name ?? contact?.phone ?? 'Unknown contact',
          opportunity: deal?.title ?? null,
          lastCommunication: lastCommunicationByContact.get(followUp.contact_id) ?? null,
          nextFollowUp: followUp.due_at,
          title: followUp.title,
          priority: followUp.priority,
        };
      });

    const payload: OperationalDashboardData = {
      generatedAt: now.toISOString(),
      stats: {
        activeProjects: activeProjects.length,
        pendingTasks: pendingTasks.length,
        completedTasks: completedTasks.length,
        overdueTasks: overdueTasks.length,
        upcomingSessions: upcomingSessions.length,
        pendingCorrespondence: pendingFollowUps.length,
        outreachOpportunities: openDeals.length,
      },
      todaySchedule: schedule,
      taskOverview: {
        myTasks: limitItems(
          myTasks.map((task) =>
            taskToOverview(task, projectsById, profilesById)
          )
        ),
        teamTasks: limitItems(
          teamTasks.map((task) =>
            taskToOverview(task, projectsById, profilesById)
          )
        ),
        urgentTasks: limitItems(
          urgentTasks.map((task) =>
            taskToOverview(task, projectsById, profilesById)
          )
        ),
        overdueTasks: limitItems(
          overdueTasks.map((task) =>
            taskToOverview(task, projectsById, profilesById)
          )
        ),
      },
      activeProjects: activeProjectItems,
      recentActivity: recentActivity.slice(0, 25),
      upcomingFollowUps,
    };

    return NextResponse.json(payload);
  } catch (error) {
    return toErrorResponse(error);
  }
}
