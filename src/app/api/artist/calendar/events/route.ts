import { NextResponse } from 'next/server';

import {
  ForbiddenError,
  getCurrentAccount,
  toErrorResponse,
} from '@/lib/auth/account';
import {
  canManageArtistTasks,
} from '@/lib/artist-workspace/roles';
import { getCurrentArtistWorkspaceRole } from '@/lib/artist-workspace/role-resource';
import {
  parseCalendarEventInput,
} from '@/lib/artist-workspace/calendar-validation';
import {
  calendarResourceFailure,
  findCalendarConflicts,
  validateCalendarReferences,
} from '@/lib/artist-workspace/calendar-resource';
import { getT } from '@/lib/i18n/translate';

const t = getT('Calendar.api');

function parseRange(request: Request) {
  const search = new URL(request.url).searchParams;
  const from = search.get('from');
  const to = search.get('to');
  if (!from || !to) return null;
  const start = new Date(from);
  const end = new Date(to);
  const rangeMs = end.getTime() - start.getTime();
  if (
    !Number.isFinite(start.getTime()) ||
    !Number.isFinite(end.getTime()) ||
    rangeMs <= 0 ||
    rangeMs > 45 * 24 * 60 * 60 * 1000
  ) {
    return null;
  }
  return { from: start.toISOString(), to: end.toISOString() };
}

export async function GET(request: Request) {
  try {
    const range = parseRange(request);
    if (!range) {
      return NextResponse.json({ error: t('invalidRange') }, { status: 400 });
    }

    const { supabase, accountId } = await getCurrentAccount();
    const [events, contacts, deals, projects] = await Promise.all([
      supabase
        .from('artist_calendar_events')
        .select('*')
        .eq('account_id', accountId)
        .lt('starts_at', range.to)
        .gt('ends_at', range.from)
        .order('starts_at', { ascending: true })
        .limit(250),
      supabase
        .from('contacts')
        .select('id, name, phone')
        .eq('account_id', accountId)
        .order('name', { ascending: true })
        .limit(500),
      supabase
        .from('deals')
        .select('id, title, contact_id')
        .eq('account_id', accountId)
        .order('updated_at', { ascending: false })
        .limit(500),
      supabase
        .from('artist_projects')
        .select('id, title')
        .eq('account_id', accountId)
        .is('archived_at', null)
        .order('updated_at', { ascending: false })
        .limit(250),
    ]);

    for (const [result, context] of [
      [events, 'load events failed'],
      [contacts, 'load contacts failed'],
      [deals, 'load opportunities failed'],
      [projects, 'load projects failed'],
    ] as const) {
      if (result.error) {
        return calendarResourceFailure(result.error, context, t('loadFailed'));
      }
    }

    return NextResponse.json({
      events: events.data ?? [],
      contacts: contacts.data ?? [],
      deals: deals.data ?? [],
      projects: projects.data ?? [],
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const context = await getCurrentAccount();
    if (!canManageArtistTasks(await getCurrentArtistWorkspaceRole(context))) {
      throw new ForbiddenError();
    }

    const body = await request.json().catch(() => null);
    const parsed = parseCalendarEventInput(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: t(parsed.error) }, { status: 400 });
    }

    const {
      confirm_conflicts: confirmConflicts,
      ...eventInput
    } = parsed.value;
    const references = await validateCalendarReferences(
      context.supabase,
      context.accountId,
      {
        contactId: eventInput.contact_id,
        projectId: eventInput.project_id,
        dealId: eventInput.deal_id,
      }
    );
    if ('error' in references) {
      return calendarResourceFailure(
        references.error,
        'validate event references failed',
        t('saveFailed')
      );
    }
    if (!references.valid) {
      return NextResponse.json(
        { error: t('invalidReference') },
        { status: 400 }
      );
    }

    const conflictResult = await findCalendarConflicts(
      context.supabase,
      context.accountId,
      eventInput.starts_at,
      eventInput.ends_at
    );
    if (conflictResult.error) {
      return calendarResourceFailure(
        conflictResult.error,
        'check event conflicts failed',
        t('saveFailed')
      );
    }
    const conflicts = conflictResult.data ?? [];
    if (conflicts.length > 0 && !confirmConflicts) {
      return NextResponse.json(
        {
          code: 'calendar_conflicts',
          error: t('conflictConfirmationRequired'),
          conflicts,
        },
        { status: 409 }
      );
    }

    const { data, error } = await context.supabase
      .from('artist_calendar_events')
      .insert({
        ...eventInput,
        account_id: context.accountId,
        created_by_user_id: context.userId,
      })
      .select('*')
      .single();
    if (error) {
      return calendarResourceFailure(
        error,
        'create event failed',
        t('saveFailed')
      );
    }
    if (!data) {
      return calendarResourceFailure(
        new Error('Calendar event insert returned no row'),
        'create event failed',
        t('saveFailed')
      );
    }

    return NextResponse.json(
      { event: data, conflicts },
      { status: 201 }
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
