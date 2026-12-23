import { NextResponse } from 'next/server';
import {
  ForbiddenError,
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import {
  canManageArtistProjects,
  canManageArtistTasks,
} from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import { isPostgrestTableMissing } from '@/lib/artist-workspace/database-errors';
import { getT } from '@/lib/i18n/translate';

const t = getT('Reports.api');

export const dynamic = 'force-dynamic';

/**
 * GET /api/reports/overview
 *
 * Aggregate artist-operations overview for the caller's account.
 * Combines counts from projects, tasks, recording versions, calendar
 * events, and notifications into a single dashboard payload.
 *
 * Query: ?range=7d|30d|90d (defaults to 30d)
 */
export async function GET(request: Request) {
  try {
    const context = await getCurrentAccount();
    const role = await getCurrentArtistWorkspaceRole(context);

    if (
      !canManageArtistProjects(role) &&
      !canManageArtistTasks(role)
    ) {
      throw new ForbiddenError();
    }

    const { searchParams } = new URL(request.url);
    const range = (searchParams.get('range') ?? '30d') as
      | '7d'
      | '30d'
      | '90d'
      | string;
    const days = range === '7d' ? 7 : range === '90d' ? 90 : 30;

    const now = new Date();
    const todayStart = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    ).toISOString();

    const db = context.supabase;

    // --- Projects ---
    const [projectsResult, tasksResult, recordingsResult] =
      await Promise.all([
        db
          .from('artist_projects')
          .select('id, status, archived_at, updated_at')
          .eq('account_id', context.accountId),
        db
          .from('artist_tasks')
          .select(
            'id, status, priority, due_at, project_id, assignee_user_id',
          )
          .eq('account_id', context.accountId)
          .is('archived_at', null),
        db
          .from('artist_recording_versions')
          .select('id, status, created_at, updated_at')
          .eq('account_id', context.accountId),
      ]);

    if (
      projectsResult.error ||
      tasksResult.error ||
      recordingsResult.error
    ) {
      const firstError =
        projectsResult.error ??
        tasksResult.error ??
        recordingsResult.error;
      console.error('[reports overview] load failed:', firstError);
      return NextResponse.json(
        {
          error: isPostgrestTableMissing(firstError)
            ? t('schemaUnavailable')
            : t('loadFailed'),
        },
        { status: isPostgrestTableMissing(firstError) ? 503 : 500 },
      );
    }

    const projects = (projectsResult.data ?? []).map((p) => ({
      id: p.id,
      status: p.status,
      archived_at: p.archived_at,
      updated_at: p.updated_at,
    }));
    const tasks = (tasksResult.data ?? []).map((t) => ({
      id: t.id,
      status: t.status,
      priority: t.priority,
      due_at: t.due_at,
      project_id: t.project_id,
      assignee_user_id: t.assignee_user_id,
    }));
    const recordings = (recordingsResult.data ?? []).map((r) => ({
      id: r.id,
      status: r.status,
      created_at: r.created_at,
      updated_at: r.updated_at,
    }));

    const projectCounts = {
      total: projects.length,
      active: projects.filter(
        (p) =>
          p.status === 'planning' || p.status === 'active',
      ).length,
      completed: projects.filter(
        (p) => p.status === 'completed',
      ).length,
      cancelled: projects.filter(
        (p) => p.status === 'cancelled',
      ).length,
    };

    const taskCounts = {
      total: tasks.length,
      open: tasks.filter(
        (t) => t.status !== 'completed' && t.status !== 'cancelled',
      ).length,
      completed: tasks.filter((t) => t.status === 'completed').length,
      overdue: tasks.filter(
        (t) =>
          t.due_at &&
          new Date(t.due_at) < now &&
          t.status !== 'completed' &&
          t.status !== 'cancelled',
      ).length,
    };

    const recordingCounts = {
      total: recordings.length,
      submitted: recordings.filter(
        (r) => r.status === 'submitted',
      ).length,
      approved: recordings.filter(
        (r) => r.status === 'approved',
      ).length,
      changesRequested: recordings.filter(
        (r) => r.status === 'changes_requested',
      ).length,
    };

    // --- Calendar events ---
    const [eventsResult, notificationsResult] = await Promise.all([
      db
        .from('artist_calendar_events')
        .select('id, status, starts_at')
        .eq('account_id', context.accountId),
      db
        .from('notifications')
        .select('id, type, read_at, created_at, user_id')
        .eq('account_id', context.accountId),
    ]);

    if (eventsResult.error || notificationsResult.error) {
      const firstError = eventsResult.error ?? notificationsResult.error;
      console.error('[reports overview] load failed:', firstError);
      return NextResponse.json(
        {
          error: isPostgrestTableMissing(firstError)
            ? t('schemaUnavailable')
            : t('loadFailed'),
        },
        { status: isPostgrestTableMissing(firstError) ? 503 : 500 },
      );
    }

    const events = (eventsResult.data ?? []).map((e) => ({
      id: e.id,
      status: e.status,
      starts_at: e.starts_at,
    }));
    const notifications = (notificationsResult.data ?? []).map((n) => ({
      id: n.id,
      type: n.type,
      read_at: n.read_at,
      created_at: n.created_at,
      user_id: n.user_id,
    }));

    const calendarCounts = {
      total: events.length,
      scheduled: events.filter((e) => e.status === 'scheduled').length,
      cancelled: events.filter((e) => e.status === 'cancelled').length,
      today: events.filter(
        (e) =>
          e.starts_at &&
          new Date(e.starts_at) >= new Date(todayStart) &&
          new Date(e.starts_at) < new Date(
            Date.now() + 24 * 60 * 60 * 1000,
          ),
      ).length,
    };

    const byType: Record<string, number> = {};
    let unread = 0;
    for (const n of notifications) {
      byType[n.type] = (byType[n.type] ?? 0) + 1;
      if (!n.read_at) unread += 1;
    }

    return NextResponse.json({
      range: days,
      projects: projectCounts,
      tasks: taskCounts,
      recordings: recordingCounts,
      calendar: calendarCounts,
      notifications: {
        total: notifications.length,
        unread,
        byType,
      },
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
