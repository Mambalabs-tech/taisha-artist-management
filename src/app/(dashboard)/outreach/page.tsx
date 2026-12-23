'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Loader2, Plus } from 'lucide-react';

import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/hooks/use-auth';
import {
  canManageArtistTasks,
} from '@/lib/artist-workspace/roles';
import {
  CORRESPONDENCE_CHANNELS,
  CORRESPONDENCE_DIRECTIONS,
  FOLLOW_UP_STATUSES,
  OUTREACH_PRIORITIES,
  type CorrespondenceChannel,
  type CorrespondenceDirection,
  type FollowUpInput,
  type FollowUpStatus,
  type OutreachPriority,
} from '@/lib/artist-workspace/outreach-validation';

interface Contact {
  id: string;
  name: string | null;
  phone: string;
  email: string | null;
}

interface Deal {
  id: string;
  title: string;
  status: string;
  contact_id: string;
  conversation_id: string | null;
}

interface Conversation {
  id: string;
  contact_id: string;
  status: string;
  last_message_text: string | null;
  last_message_at: string | null;
}

interface FollowUp extends FollowUpInput {
  id: string;
  status: FollowUpStatus;
  completed_at: string | null;
}

interface Correspondence {
  id: string;
  contact_id: string;
  conversation_id: string | null;
  deal_id: string | null;
  channel: CorrespondenceChannel;
  direction: CorrespondenceDirection;
  subject: string | null;
  summary: string;
  occurred_at: string;
}

interface OutreachData {
  contacts: Contact[];
  deals: Deal[];
  conversations: Conversation[];
  followUps: FollowUp[];
  correspondence: Correspondence[];
}

const EMPTY_DATA: OutreachData = {
  contacts: [],
  deals: [],
  conversations: [],
  followUps: [],
  correspondence: [],
};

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

function formatDate(value: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export default function OutreachPage() {
  const t = useTranslations('Outreach');
  const locale = useLocale();
  const { artistWorkspaceRole } = useAuth();
  const canManage = artistWorkspaceRole
    ? canManageArtistTasks(artistWorkspaceRole)
    : false;
  const [data, setData] = useState<OutreachData>(EMPTY_DATA);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [followUpContactId, setFollowUpContactId] = useState('');
  const [followUpDealId, setFollowUpDealId] = useState('');
  const [followUpConversationId, setFollowUpConversationId] = useState('');
  const [followUpTitle, setFollowUpTitle] = useState('');
  const [followUpNotes, setFollowUpNotes] = useState('');
  const [followUpDueAt, setFollowUpDueAt] = useState('');
  const [followUpPriority, setFollowUpPriority] =
    useState<OutreachPriority>('medium');

  const [correspondenceContactId, setCorrespondenceContactId] = useState('');
  const [correspondenceDealId, setCorrespondenceDealId] = useState('');
  const [correspondenceConversationId, setCorrespondenceConversationId] =
    useState('');
  const [correspondenceChannel, setCorrespondenceChannel] =
    useState<CorrespondenceChannel>('email');
  const [correspondenceDirection, setCorrespondenceDirection] =
    useState<CorrespondenceDirection>('not_applicable');
  const [correspondenceSubject, setCorrespondenceSubject] = useState('');
  const [correspondenceSummary, setCorrespondenceSummary] = useState('');
  const [correspondenceDate, setCorrespondenceDate] = useState('');

  const loadOutreach = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetch('/api/artist/outreach');
      setData(await readResponse<OutreachData>(response, t('loadFailed')));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadOutreach();
  }, [loadOutreach]);

  const saveRecord = async (
    event: FormEvent<HTMLFormElement>,
    endpoint: string,
    body: unknown,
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
      await loadOutreach();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const updateFollowUp = async (id: string, status: FollowUpStatus) => {
    setActionError(null);
    try {
      await readResponse(
        await fetch(`/api/artist/outreach/follow-ups/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
        }),
        t('updateFailed')
      );
      await loadOutreach();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : t('updateFailed')
      );
    }
  };

  const contactLabel = (contactId: string) => {
    const contact = data.contacts.find((item) => item.id === contactId);
    return contact?.name || contact?.phone || t('unknownContact');
  };

  const selectedFollowUpDeals = data.deals.filter(
    (deal) => deal.contact_id === followUpContactId
  );
  const selectedFollowUpConversations = data.conversations.filter(
    (conversation) => conversation.contact_id === followUpContactId
  );
  const selectedCorrespondenceDeals = data.deals.filter(
    (deal) => deal.contact_id === correspondenceContactId
  );
  const selectedCorrespondenceConversations = data.conversations.filter(
    (conversation) => conversation.contact_id === correspondenceContactId
  );

  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">{t('title')}</h2>
          <p className="text-muted-foreground mt-1 max-w-2xl text-sm">
            {t('description')}
          </p>
        </div>
        <Link
          href="/pipelines"
          className={buttonVariants({ variant: 'outline' })}
        >
          {t('viewOpportunities')}
        </Link>
      </header>

      {actionError && (
        <p
          role="alert"
          className="border-destructive/40 text-destructive rounded-md border p-3 text-sm"
        >
          {actionError}
        </p>
      )}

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
            onClick={() => void loadOutreach()}
          >
            {t('retry')}
          </Button>
        </div>
      ) : (
        <>
          <section className="border-border bg-card space-y-4 rounded-xl border p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold">{t('opportunities')}</h3>
                <p className="text-muted-foreground mt-1 text-sm">
                  {t('opportunitiesDescription')}
                </p>
              </div>
              <Link
                href="/pipelines"
                className={buttonVariants({ size: 'sm' })}
              >
                {t('manageDeals')}
              </Link>
            </div>
            {data.deals.length === 0 ? (
              <p className="text-muted-foreground py-4 text-sm">
                {t('noOpportunities')}
              </p>
            ) : (
              <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {data.deals.map((deal) => (
                  <li
                    key={deal.id}
                    className="border-border flex items-center justify-between gap-3 rounded-lg border p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{deal.title}</p>
                      <Link
                        className="text-muted-foreground hover:text-foreground text-sm hover:underline"
                        href={`/contacts?contact=${deal.contact_id}`}
                      >
                        {contactLabel(deal.contact_id)}
                      </Link>
                    </div>
                    <span className="bg-muted shrink-0 rounded-full px-2.5 py-1 text-xs">
                      {t(`dealStatus.${deal.status}`)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="grid gap-6 xl:grid-cols-2">
            <section className="border-border bg-card space-y-4 rounded-xl border p-5">
              <div>
                <h3 className="font-semibold">{t('followUps')}</h3>
                <p className="text-muted-foreground mt-1 text-sm">
                  {t('followUpsDescription')}
                </p>
              </div>
              {canManage && data.contacts.length > 0 && (
                <form
                  className="space-y-3"
                  onSubmit={(event) =>
                    void saveRecord(
                      event,
                      '/api/artist/outreach/follow-ups',
                      {
                        contact_id: followUpContactId,
                        conversation_id: followUpConversationId || null,
                        deal_id: followUpDealId || null,
                        title: followUpTitle,
                        notes: followUpNotes || null,
                        priority: followUpPriority,
                        due_at: new Date(followUpDueAt).toISOString(),
                      },
                      () => {
                        setFollowUpTitle('');
                        setFollowUpNotes('');
                        setFollowUpDueAt('');
                        setFollowUpDealId('');
                        setFollowUpConversationId('');
                      }
                    )
                  }
                >
                  <Input
                    required
                    maxLength={200}
                    aria-label={t('followUpTitle')}
                    placeholder={t('followUpTitle')}
                    value={followUpTitle}
                    onChange={(event) => setFollowUpTitle(event.target.value)}
                  />
                  <div className="grid gap-2 sm:grid-cols-2">
                    <select
                      required
                      className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                      aria-label={t('contact')}
                      value={followUpContactId}
                      onChange={(event) => {
                        setFollowUpContactId(event.target.value);
                        setFollowUpDealId('');
                        setFollowUpConversationId('');
                      }}
                    >
                      <option value="">{t('chooseContact')}</option>
                      {data.contacts.map((contact) => (
                        <option key={contact.id} value={contact.id}>
                          {contact.name || contact.phone}
                        </option>
                      ))}
                    </select>
                    <Input
                      required
                      type="datetime-local"
                      aria-label={t('dueAt')}
                      value={followUpDueAt}
                      onChange={(event) => setFollowUpDueAt(event.target.value)}
                    />
                    <select
                      className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                      aria-label={t('deal')}
                      value={followUpDealId}
                      onChange={(event) =>
                        setFollowUpDealId(event.target.value)
                      }
                    >
                      <option value="">{t('noDeal')}</option>
                      {selectedFollowUpDeals.map((deal) => (
                        <option key={deal.id} value={deal.id}>
                          {deal.title}
                        </option>
                      ))}
                    </select>
                    <select
                      className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                      aria-label={t('conversation')}
                      value={followUpConversationId}
                      onChange={(event) =>
                        setFollowUpConversationId(event.target.value)
                      }
                    >
                      <option value="">{t('noConversation')}</option>
                      {selectedFollowUpConversations.map((conversation) => (
                        <option key={conversation.id} value={conversation.id}>
                          {conversation.last_message_text ||
                            conversation.status}
                        </option>
                      ))}
                    </select>
                    <select
                      className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                      aria-label={t('priority')}
                      value={followUpPriority}
                      onChange={(event) => {
                        const priority = OUTREACH_PRIORITIES.find(
                          (candidate) => candidate === event.target.value
                        );
                        if (priority) setFollowUpPriority(priority);
                      }}
                    >
                      {OUTREACH_PRIORITIES.map((priority) => (
                        <option key={priority} value={priority}>
                          {t(`priority.${priority}`)}
                        </option>
                      ))}
                    </select>
                    <textarea
                      className="border-input bg-background min-h-9 rounded-md border px-3 py-2 text-sm sm:col-span-2"
                      maxLength={5000}
                      aria-label={t('notes')}
                      placeholder={t('notesOptional')}
                      value={followUpNotes}
                      onChange={(event) => setFollowUpNotes(event.target.value)}
                    />
                  </div>
                  <Button type="submit" disabled={saving || !followUpContactId}>
                    <Plus className="mr-2 size-4" aria-hidden />
                    {t('addFollowUp')}
                  </Button>
                </form>
              )}
              {data.contacts.length === 0 && (
                <p className="text-muted-foreground text-sm">
                  {t('createContactFirst')}
                </p>
              )}
              {data.followUps.length === 0 ? (
                <p className="text-muted-foreground py-4 text-sm">
                  {t('noFollowUps')}
                </p>
              ) : (
                <ul className="divide-border divide-y">
                  {data.followUps.map((followUp) => (
                    <li
                      key={followUp.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <div className="min-w-0">
                        <p className="font-medium">{followUp.title}</p>
                        <p className="text-muted-foreground mt-1 text-xs">
                          {contactLabel(followUp.contact_id)} ·{' '}
                          {formatDate(followUp.due_at, locale)} ·{' '}
                          {t(`priority.${followUp.priority}`)}
                        </p>
                        {followUp.notes && (
                          <p className="text-muted-foreground mt-1 text-sm">
                            {followUp.notes}
                          </p>
                        )}
                      </div>
                      {canManage ? (
                        <select
                          className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                          aria-label={t('followUpStatusLabel', {
                            title: followUp.title,
                          })}
                          value={followUp.status}
                          onChange={(event) => {
                            const status = FOLLOW_UP_STATUSES.find(
                              (candidate) => candidate === event.target.value
                            );
                            if (status) {
                              void updateFollowUp(followUp.id, status);
                            }
                          }}
                        >
                          {FOLLOW_UP_STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {t(`followUpStatus.${status}`)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="bg-muted rounded-full px-2.5 py-1 text-xs">
                          {t(`followUpStatus.${followUp.status}`)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="border-border bg-card space-y-4 rounded-xl border p-5">
              <div>
                <h3 className="font-semibold">{t('correspondence')}</h3>
                <p className="text-muted-foreground mt-1 text-sm">
                  {t('correspondenceDescription')}
                </p>
              </div>
              {canManage && data.contacts.length > 0 && (
                <form
                  className="space-y-3"
                  onSubmit={(event) =>
                    void saveRecord(
                      event,
                      '/api/artist/outreach/correspondence',
                      {
                        contact_id: correspondenceContactId,
                        conversation_id: correspondenceConversationId || null,
                        deal_id: correspondenceDealId || null,
                        channel: correspondenceChannel,
                        direction: correspondenceDirection,
                        subject: correspondenceSubject || null,
                        summary: correspondenceSummary,
                        ...(correspondenceDate
                          ? {
                              occurred_at: new Date(
                                correspondenceDate
                              ).toISOString(),
                            }
                          : {}),
                      },
                      () => {
                        setCorrespondenceSubject('');
                        setCorrespondenceSummary('');
                        setCorrespondenceDate('');
                        setCorrespondenceDealId('');
                        setCorrespondenceConversationId('');
                      }
                    )
                  }
                >
                  <div className="grid gap-2 sm:grid-cols-2">
                    <select
                      required
                      className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                      aria-label={t('contact')}
                      value={correspondenceContactId}
                      onChange={(event) => {
                        setCorrespondenceContactId(event.target.value);
                        setCorrespondenceDealId('');
                        setCorrespondenceConversationId('');
                      }}
                    >
                      <option value="">{t('chooseContact')}</option>
                      {data.contacts.map((contact) => (
                        <option key={contact.id} value={contact.id}>
                          {contact.name || contact.phone}
                        </option>
                      ))}
                    </select>
                    <Input
                      type="datetime-local"
                      aria-label={t('occurredAt')}
                      value={correspondenceDate}
                      onChange={(event) =>
                        setCorrespondenceDate(event.target.value)
                      }
                    />
                    <select
                      className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                      aria-label={t('channel')}
                      value={correspondenceChannel}
                      onChange={(event) => {
                        const channel = CORRESPONDENCE_CHANNELS.find(
                          (candidate) => candidate === event.target.value
                        );
                        if (channel) setCorrespondenceChannel(channel);
                      }}
                    >
                      {CORRESPONDENCE_CHANNELS.map((channel) => (
                        <option key={channel} value={channel}>
                          {t(`channel.${channel}`)}
                        </option>
                      ))}
                    </select>
                    <select
                      className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                      aria-label={t('direction')}
                      value={correspondenceDirection}
                      onChange={(event) => {
                        const direction = CORRESPONDENCE_DIRECTIONS.find(
                          (candidate) => candidate === event.target.value
                        );
                        if (direction) setCorrespondenceDirection(direction);
                      }}
                    >
                      {CORRESPONDENCE_DIRECTIONS.map((direction) => (
                        <option key={direction} value={direction}>
                          {t(`directionOption.${direction}`)}
                        </option>
                      ))}
                    </select>
                    <select
                      className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                      aria-label={t('deal')}
                      value={correspondenceDealId}
                      onChange={(event) =>
                        setCorrespondenceDealId(event.target.value)
                      }
                    >
                      <option value="">{t('noDeal')}</option>
                      {selectedCorrespondenceDeals.map((deal) => (
                        <option key={deal.id} value={deal.id}>
                          {deal.title}
                        </option>
                      ))}
                    </select>
                    <select
                      className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                      aria-label={t('conversation')}
                      value={correspondenceConversationId}
                      onChange={(event) =>
                        setCorrespondenceConversationId(event.target.value)
                      }
                    >
                      <option value="">{t('noConversation')}</option>
                      {selectedCorrespondenceConversations.map(
                        (conversation) => (
                          <option key={conversation.id} value={conversation.id}>
                            {conversation.last_message_text ||
                              conversation.status}
                          </option>
                        )
                      )}
                    </select>
                  </div>
                  <Input
                    maxLength={200}
                    aria-label={t('subject')}
                    placeholder={t('subjectOptional')}
                    value={correspondenceSubject}
                    onChange={(event) =>
                      setCorrespondenceSubject(event.target.value)
                    }
                  />
                  <textarea
                    required
                    maxLength={5000}
                    className="border-input bg-background min-h-24 w-full rounded-md border px-3 py-2 text-sm"
                    aria-label={t('summary')}
                    placeholder={t('summaryPlaceholder')}
                    value={correspondenceSummary}
                    onChange={(event) =>
                      setCorrespondenceSummary(event.target.value)
                    }
                  />
                  <Button
                    type="submit"
                    disabled={saving || !correspondenceContactId}
                  >
                    <Plus className="mr-2 size-4" aria-hidden />
                    {t('logInteraction')}
                  </Button>
                </form>
              )}
              {data.contacts.length === 0 && (
                <p className="text-muted-foreground text-sm">
                  {t('createContactFirst')}
                </p>
              )}
              {data.correspondence.length === 0 ? (
                <p className="text-muted-foreground py-4 text-sm">
                  {t('noCorrespondence')}
                </p>
              ) : (
                <ul className="divide-border divide-y">
                  {data.correspondence.map((item) => (
                    <li key={item.id} className="py-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-medium">
                            {item.subject || t(`channel.${item.channel}`)}
                          </p>
                          <p className="text-muted-foreground mt-1 text-xs">
                            {contactLabel(item.contact_id)} ·{' '}
                            {t(`channel.${item.channel}`)} ·{' '}
                            {t(`directionOption.${item.direction}`)}
                          </p>
                        </div>
                        <time className="text-muted-foreground text-xs">
                          {formatDate(item.occurred_at, locale)}
                        </time>
                      </div>
                      <p className="text-muted-foreground mt-2 text-sm">
                        {item.summary}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </section>
  );
}
