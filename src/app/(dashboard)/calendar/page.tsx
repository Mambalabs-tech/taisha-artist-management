'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Loader2,
  MapPin,
  Plus,
  RotateCcw,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/hooks/use-auth';
import {
  canManageArtistTasks,
} from '@/lib/artist-workspace/roles';
import {
  CALENDAR_EVENT_TYPES,
  CALENDAR_REMINDER_OPTIONS,
  type CalendarEventInput,
  type CalendarEventStatus,
  type CalendarEventType,
} from '@/lib/artist-workspace/calendar-validation';

interface Contact {
  id: string;
  name: string | null;
  phone: string;
}

interface Project {
  id: string;
  title: string;
}

interface Deal {
  id: string;
  title: string;
  contact_id: string | null;
}

interface CalendarEvent extends CalendarEventInput {
  id: string;
  status: CalendarEventStatus;
  cancelled_at: string | null;
  reminder_sent_at: string | null;
  created_at: string;
}

interface CalendarData {
  events: CalendarEvent[];
  contacts: Contact[];
  projects: Project[];
  deals: Deal[];
}

interface EventDraft {
  title: string;
  description: string;
  event_type: CalendarEventType;
  starts_at: string;
  ends_at: string;
  location: string;
  contact_id: string;
  project_id: string;
  deal_id: string;
  reminder_minutes: string;
}

interface ConflictEvent {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string;
}

const EMPTY_DATA: CalendarData = {
  events: [],
  contacts: [],
  projects: [],
  deals: [],
};

function dateKey(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

function localDateTimeValue(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function createEventDraft(): EventDraft {
  const startsAt = new Date();
  startsAt.setMinutes(0, 0, 0);
  startsAt.setHours(startsAt.getHours() + 1);
  const endsAt = new Date(startsAt.getTime() + 60 * 60_000);
  return {
    title: '',
    description: '',
    event_type: 'meeting',
    starts_at: localDateTimeValue(startsAt),
    ends_at: localDateTimeValue(endsAt),
    location: '',
    contact_id: '',
    project_id: '',
    deal_id: '',
    reminder_minutes: '30',
  };
}

function calendarGrid(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(
    first.getFullYear(),
    first.getMonth(),
    first.getDate() - first.getDay()
  );
  return Array.from(
    { length: 42 },
    (_, index) =>
      new Date(start.getFullYear(), start.getMonth(), start.getDate() + index)
  );
}

async function readResponse<T>(
  response: Response,
  fallback: string
): Promise<T> {
  const result = (await response.json().catch(() => null)) as
    (T & { error?: string }) | null;
  if (!response.ok || !result) {
    throw new Error(result?.error || fallback);
  }
  return result;
}

export default function CalendarPage() {
  const t = useTranslations('Calendar');
  const locale = useLocale();
  const { artistWorkspaceRole } = useAuth();
  const canManage = artistWorkspaceRole
    ? canManageArtistTasks(artistWorkspaceRole)
    : false;
  const [month, setMonth] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  );
  const [selectedDate, setSelectedDate] = useState(() => dateKey(new Date()));
  const [data, setData] = useState<CalendarData>(EMPTY_DATA);
  const [draft, setDraft] = useState<EventDraft>(createEventDraft);
  const [conflictDraft, setConflictDraft] = useState<CalendarEventInput | null>(
    null
  );
  const [conflicts, setConflicts] = useState<ConflictEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pendingEventId, setPendingEventId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const days = useMemo(() => calendarGrid(month), [month]);
  const weekdayLabels = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) =>
        new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(
          new Date(2025, 0, 5 + index)
        )
      ),
    [locale]
  );
  const monthLabel = new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
  }).format(month);
  const selectedDateValue = useMemo(
    () => new Date(`${selectedDate}T00:00:00`),
    [selectedDate]
  );
  const selectedDateLabel = new Intl.DateTimeFormat(locale, {
    dateStyle: 'full',
  }).format(selectedDateValue);

  const loadCalendar = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const firstDay = days[0];
    const lastDay = days[days.length - 1];
    const rangeStart = new Date(
      firstDay.getFullYear(),
      firstDay.getMonth(),
      firstDay.getDate()
    );
    const rangeEnd = new Date(
      lastDay.getFullYear(),
      lastDay.getMonth(),
      lastDay.getDate() + 1
    );
    try {
      const search = new URLSearchParams({
        from: rangeStart.toISOString(),
        to: rangeEnd.toISOString(),
      });
      const response = await fetch(
        `/api/artist/calendar/events?${search.toString()}`
      );
      setData(await readResponse<CalendarData>(response, t('loadFailed')));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [days, t]);

  useEffect(() => {
    void loadCalendar();
  }, [loadCalendar]);

  const eventsForDate = useCallback(
    (date: Date) => {
      const start = new Date(
        date.getFullYear(),
        date.getMonth(),
        date.getDate()
      );
      const end = new Date(
        date.getFullYear(),
        date.getMonth(),
        date.getDate() + 1
      );
      return data.events.filter(
        (event) =>
          new Date(event.starts_at) < end && new Date(event.ends_at) > start
      );
    },
    [data.events]
  );

  const selectedEvents = useMemo(
    () => eventsForDate(selectedDateValue),
    [eventsForDate, selectedDateValue]
  );
  const monthDate = useCallback(
    (offset: number) => {
      const next = new Date(month.getFullYear(), month.getMonth() + offset, 1);
      setMonth(next);
      setSelectedDate(dateKey(next));
    },
    [month]
  );

  const changeDraft = <K extends keyof EventDraft>(
    key: K,
    value: EventDraft[K]
  ) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setConflictDraft(null);
    setConflicts([]);
    setActionError(null);
  };

  const persistEvent = async (
    eventInput: CalendarEventInput,
    confirmConflicts: boolean
  ) => {
    setSaving(true);
    setActionError(null);
    setActionMessage(null);
    try {
      const response = await fetch('/api/artist/calendar/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...eventInput,
          confirm_conflicts: confirmConflicts,
        }),
      });
      const result = (await response.json().catch(() => null)) as {
        code?: string;
        error?: string;
        conflicts?: ConflictEvent[];
      } | null;
      if (
        response.status === 409 &&
        result?.code === 'calendar_conflicts' &&
        Array.isArray(result.conflicts)
      ) {
        setConflicts(result.conflicts);
        setConflictDraft(eventInput);
        return;
      }
      if (!response.ok || !result) {
        throw new Error(result?.error || t('saveFailed'));
      }
      const hasConfirmedConflicts =
        confirmConflicts && (result.conflicts?.length ?? 0) > 0;
      setActionMessage(
        hasConfirmedConflicts ? t('savedWithConflicts') : t('saved')
      );
      setConflictDraft(null);
      setConflicts([]);
      setDraft(createEventDraft());
      await loadCalendar();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const submitEvent = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const startsAt = new Date(draft.starts_at);
    const endsAt = new Date(draft.ends_at);
    if (
      !Number.isFinite(startsAt.getTime()) ||
      !Number.isFinite(endsAt.getTime())
    ) {
      setActionError(t('api.invalid_input'));
      return;
    }
    const eventInput: CalendarEventInput = {
      title: draft.title,
      description: draft.description || null,
      event_type: draft.event_type,
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      location: draft.location || null,
      contact_id: draft.contact_id || null,
      project_id: draft.project_id || null,
      deal_id: draft.deal_id || null,
      reminder_minutes:
        CALENDAR_REMINDER_OPTIONS.find(
          (minutes) => minutes === Number(draft.reminder_minutes)
        ) ?? null,
    };
    void persistEvent(eventInput, false);
  };

  const updateEventStatus = async (
    eventId: string,
    status: CalendarEventStatus
  ) => {
    setPendingEventId(eventId);
    setActionError(null);
    setActionMessage(null);
    try {
      await readResponse(
        await fetch(`/api/artist/calendar/events/${eventId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
        }),
        t('updateFailed')
      );
      await loadCalendar();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : t('updateFailed')
      );
    } finally {
      setPendingEventId(null);
    }
  };

  const eventTime = (event: CalendarEvent) =>
    new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).formatRange(new Date(event.starts_at), new Date(event.ends_at));

  const contactLabel = (contactId: string | null) => {
    if (!contactId) return null;
    const contact = data.contacts.find((item) => item.id === contactId);
    return contact?.name || contact?.phone || null;
  };

  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{t('title')}</h1>
          <p className="text-muted-foreground mt-1 max-w-2xl text-sm">
            {t('description')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const now = new Date();
              setMonth(new Date(now.getFullYear(), now.getMonth(), 1));
              setSelectedDate(dateKey(now));
            }}
          >
            {t('today')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t('previousMonth')}
            onClick={() => monthDate(-1)}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t('nextMonth')}
            onClick={() => monthDate(1)}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
      </header>

      {actionError && (
        <p
          role="alert"
          className="border-destructive/40 text-destructive rounded-md border p-3 text-sm"
        >
          {actionError}
        </p>
      )}
      {actionMessage && (
        <p role="status" className="text-primary text-sm">
          {actionMessage}
        </p>
      )}

      <section className="border-border bg-card overflow-hidden rounded-xl border">
        <div className="border-border flex items-center justify-between border-b px-4 py-3">
          <h2 className="font-semibold">{monthLabel}</h2>
          {loading && (
            <Loader2
              className="text-muted-foreground size-4 animate-spin"
              aria-label={t('loadFailed')}
            />
          )}
        </div>
        {loadError ? (
          <div className="px-6 py-12 text-center">
            <p role="alert" className="text-muted-foreground text-sm">
              {loadError}
            </p>
            <Button
              className="mt-4"
              variant="outline"
              onClick={() => void loadCalendar()}
            >
              {t('retry')}
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-7">
            {weekdayLabels.map((label, index) => (
              <div
                key={`${label}-${index}`}
                className="text-muted-foreground border-border border-b px-1 py-2 text-center text-xs font-medium sm:px-2"
              >
                {label}
              </div>
            ))}
            {days.map((day) => {
              const dayEvents = eventsForDate(day);
              const isSelected = dateKey(day) === selectedDate;
              const isInMonth = day.getMonth() === month.getMonth();
              return (
                <button
                  type="button"
                  key={dateKey(day)}
                  aria-pressed={isSelected}
                  aria-label={`${new Intl.DateTimeFormat(locale, {
                    dateStyle: 'full',
                  }).format(day)}, ${t('eventsCount', {
                    count: dayEvents.length,
                  })}`}
                  onClick={() => setSelectedDate(dateKey(day))}
                  className={`border-border min-h-20 border-r border-b p-1 text-left transition-colors sm:min-h-28 sm:p-2 ${
                    isSelected ? 'bg-primary/10' : 'hover:bg-muted/60'
                  } ${isInMonth ? '' : 'text-muted-foreground/60'}`}
                >
                  <span
                    className={`inline-flex size-6 items-center justify-center rounded-full text-xs ${
                      isSelected ? 'bg-primary text-primary-foreground' : ''
                    }`}
                  >
                    {day.getDate()}
                  </span>
                  <span className="mt-1 block space-y-1">
                    {dayEvents.slice(0, 2).map((calendarEvent) => (
                      <span
                        key={calendarEvent.id}
                        className={`block truncate rounded px-1 py-0.5 text-[10px] leading-4 sm:text-xs ${
                          calendarEvent.status === 'cancelled'
                            ? 'bg-muted text-muted-foreground line-through'
                            : 'bg-primary/15 text-foreground'
                        }`}
                      >
                        {calendarEvent.title}
                      </span>
                    ))}
                    {dayEvents.length > 2 && (
                      <span className="text-muted-foreground block px-1 text-[10px]">
                        +{dayEvents.length - 2}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(20rem,0.8fr)]">
        <section className="border-border bg-card space-y-4 rounded-xl border p-5">
          <div className="flex items-center gap-2">
            <CalendarDays className="text-primary size-5" aria-hidden />
            <h2 className="font-semibold">
              {t('eventsOn', { date: selectedDateLabel })}
            </h2>
          </div>
          {loading ? (
            <div className="flex justify-center py-10" role="status">
              <Loader2
                className="text-muted-foreground size-5 animate-spin"
                aria-hidden
              />
            </div>
          ) : selectedEvents.length === 0 ? (
            <p className="text-muted-foreground py-6 text-sm">
              {t('noEvents')}
            </p>
          ) : (
            <ul className="divide-border divide-y">
              {selectedEvents.map((calendarEvent) => (
                <li
                  key={calendarEvent.id}
                  className="flex flex-wrap items-start justify-between gap-3 py-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-medium">{calendarEvent.title}</h3>
                      <span className="bg-muted rounded-full px-2 py-0.5 text-xs">
                        {t(`eventTypeOption.${calendarEvent.event_type}`)}
                      </span>
                      {calendarEvent.status === 'cancelled' && (
                        <span className="text-muted-foreground text-xs">
                          {t('status.cancelled')}
                        </span>
                      )}
                    </div>
                    <p className="text-muted-foreground flex items-center gap-1 text-sm">
                      <Clock3 className="size-3.5" aria-hidden />
                      {eventTime(calendarEvent)}
                    </p>
                    {calendarEvent.location && (
                      <p className="text-muted-foreground flex items-center gap-1 text-sm">
                        <MapPin className="size-3.5" aria-hidden />
                        {calendarEvent.location}
                      </p>
                    )}
                    {(contactLabel(calendarEvent.contact_id) ||
                      calendarEvent.project_id ||
                      calendarEvent.deal_id) && (
                      <p className="text-muted-foreground text-xs">
                        {[
                          contactLabel(calendarEvent.contact_id),
                          data.projects.find(
                            (item) => item.id === calendarEvent.project_id
                          )?.title,
                          data.deals.find(
                            (item) => item.id === calendarEvent.deal_id
                          )?.title,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                    {calendarEvent.description && (
                      <p className="text-muted-foreground pt-1 text-sm">
                        {calendarEvent.description}
                      </p>
                    )}
                    {calendarEvent.reminder_minutes !== null && (
                      <p className="text-muted-foreground text-xs">
                        {t(`reminderMinutes.${calendarEvent.reminder_minutes}`)}
                      </p>
                    )}
                  </div>
                  {canManage && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pendingEventId === calendarEvent.id}
                      onClick={() =>
                        void updateEventStatus(
                          calendarEvent.id,
                          calendarEvent.status === 'cancelled'
                            ? 'scheduled'
                            : 'cancelled'
                        )
                      }
                    >
                      {pendingEventId === calendarEvent.id ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden />
                      ) : calendarEvent.status === 'cancelled' ? (
                        <RotateCcw className="size-4" aria-hidden />
                      ) : null}
                      {calendarEvent.status === 'cancelled'
                        ? t('restoreEvent')
                        : t('cancelEvent')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="border-border bg-card space-y-4 rounded-xl border p-5">
          <div>
            <h2 className="font-semibold">{t('addEvent')}</h2>
            {!canManage && (
              <p className="text-muted-foreground mt-1 text-sm">
                {t('readOnly')}
              </p>
            )}
          </div>
          {canManage && (
            <form className="space-y-3" onSubmit={submitEvent}>
              <Input
                required
                maxLength={160}
                aria-label={t('eventTitle')}
                placeholder={t('eventTitle')}
                value={draft.title}
                onChange={(event) => changeDraft('title', event.target.value)}
              />
              <div className="grid gap-2 sm:grid-cols-2">
                <select
                  className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                  aria-label={t('eventType')}
                  value={draft.event_type}
                  onChange={(event) => {
                    const eventType = CALENDAR_EVENT_TYPES.find(
                      (candidate) => candidate === event.target.value
                    );
                    if (eventType) changeDraft('event_type', eventType);
                  }}
                >
                  {CALENDAR_EVENT_TYPES.map((eventType) => (
                    <option key={eventType} value={eventType}>
                      {t(`eventTypeOption.${eventType}`)}
                    </option>
                  ))}
                </select>
                <select
                  className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                  aria-label={t('reminder')}
                  value={draft.reminder_minutes}
                  onChange={(event) =>
                    changeDraft('reminder_minutes', event.target.value)
                  }
                >
                  <option value="">{t('noReminder')}</option>
                  {CALENDAR_REMINDER_OPTIONS.map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {t(`reminderMinutes.${minutes}`)}
                    </option>
                  ))}
                </select>
                <Input
                  required
                  type="datetime-local"
                  aria-label={t('startsAt')}
                  value={draft.starts_at}
                  onChange={(event) =>
                    changeDraft('starts_at', event.target.value)
                  }
                />
                <Input
                  required
                  type="datetime-local"
                  aria-label={t('endsAt')}
                  value={draft.ends_at}
                  onChange={(event) =>
                    changeDraft('ends_at', event.target.value)
                  }
                />
                <Input
                  maxLength={200}
                  aria-label={t('location')}
                  placeholder={t('location')}
                  value={draft.location}
                  onChange={(event) =>
                    changeDraft('location', event.target.value)
                  }
                />
                <select
                  className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                  aria-label={t('contact')}
                  value={draft.contact_id}
                  onChange={(event) => {
                    changeDraft('contact_id', event.target.value);
                    setDraft((current) => ({ ...current, deal_id: '' }));
                  }}
                >
                  <option value="">{t('noContact')}</option>
                  {data.contacts.map((contact) => (
                    <option key={contact.id} value={contact.id}>
                      {contact.name || contact.phone}
                    </option>
                  ))}
                </select>
                <select
                  className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                  aria-label={t('project')}
                  value={draft.project_id}
                  onChange={(event) =>
                    changeDraft('project_id', event.target.value)
                  }
                >
                  <option value="">{t('noProject')}</option>
                  {data.projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.title}
                    </option>
                  ))}
                </select>
                <select
                  className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                  aria-label={t('deal')}
                  value={draft.deal_id}
                  onChange={(event) =>
                    changeDraft('deal_id', event.target.value)
                  }
                >
                  <option value="">{t('noDeal')}</option>
                  {data.deals
                    .filter(
                      (deal) =>
                        !draft.contact_id ||
                        deal.contact_id === draft.contact_id
                    )
                    .map((deal) => (
                      <option key={deal.id} value={deal.id}>
                        {deal.title}
                      </option>
                    ))}
                </select>
              </div>
              <textarea
                className="border-input bg-background min-h-20 w-full rounded-md border px-3 py-2 text-sm"
                maxLength={5000}
                aria-label={t('descriptionField')}
                placeholder={t('descriptionField')}
                value={draft.description}
                onChange={(event) =>
                  changeDraft('description', event.target.value)
                }
              />
              {conflicts.length > 0 && (
                <div
                  role="alert"
                  className="space-y-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3"
                >
                  <div>
                    <p className="text-sm font-medium">
                      {t('conflictHeading')}
                    </p>
                    <p className="text-muted-foreground mt-1 text-sm">
                      {t('conflictDescription')}
                    </p>
                  </div>
                  <ul className="space-y-1 text-sm">
                    {conflicts.map((conflict) => (
                      <li key={conflict.id}>
                        {conflict.title} ·{' '}
                        {new Intl.DateTimeFormat(locale, {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        }).format(new Date(conflict.starts_at))}
                      </li>
                    ))}
                  </ul>
                  {conflictDraft && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={saving}
                      onClick={() => void persistEvent(conflictDraft, true)}
                    >
                      {t('saveAnyway')}
                    </Button>
                  )}
                </div>
              )}
              <Button type="submit" disabled={saving}>
                {saving ? (
                  <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />
                ) : (
                  <Plus className="mr-2 size-4" aria-hidden />
                )}
                {saving ? t('saving') : t('addEvent')}
              </Button>
            </form>
          )}
        </section>
      </div>
    </section>
  );
}
