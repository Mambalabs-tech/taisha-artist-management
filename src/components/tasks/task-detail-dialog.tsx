'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import {
  Archive,
  Check,
  CircleAlert,
  Clock3,
  Download,
  FileText,
  Loader2,
  MessageSquare,
  Pencil,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';

import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useTableRealtime } from '@/hooks/use-table-realtime';
import type {
  TaskActivityRow,
  TaskDetailResponse,
  TaskMember,
  TaskProjectOption,
} from '@/lib/artist-workspace/task-types';
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskPriority,
  type TaskStatus,
} from '@/lib/artist-workspace/work-item-validation';
import { TaskFormDialog } from './task-form-dialog';
import {
  formatDateTime,
  formatDuration,
  formatFileSize,
  localInputToIso,
  readApiError,
  SELECT_CLASS,
  TASK_PRIORITY_STYLES,
  TASK_REVIEW_STYLES,
  TASK_STATUS_STYLES,
} from './task-ui';

const DETAIL_REALTIME_TABLES = [
  'artist_tasks',
  'artist_task_comments',
  'artist_task_attachments',
  'artist_task_activities',
  'artist_task_reviews',
] as const;

const KNOWN_ACTIONS = new Set([
  'created',
  'updated',
  'status_changed',
  'priority_changed',
  'project_changed',
  'start_date_changed',
  'due_date_changed',
  'estimate_changed',
  'assigned',
  'reassigned',
  'unassigned',
  'commented',
  'attachment_added',
  'attachment_removed',
  'submitted_for_review',
  'approved',
  'revision_requested',
  'archived',
  'restored',
]);

const ACCOUNTED_MIME_TYPES =
  '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.rtf,.txt,.csv,.jpg,.jpeg,.png,.webp';

type DetailTab =
  | 'comments'
  | 'subtasks'
  | 'attachments'
  | 'reviews'
  | 'activity';

function captions(t: ReturnType<typeof useTranslations>, key: string) {
  try {
    return t(key);
  } catch {
    return key;
  }
}

export function TaskDetailDialog({
  taskId,
  projects,
  members,
  currentUserId,
  canManage,
  onClose,
  onChanged,
  onOpenTask,
}: {
  taskId: string;
  projects: TaskProjectOption[];
  members: TaskMember[];
  currentUserId: string;
  canManage: boolean;
  onClose: () => void;
  onChanged: () => void;
  onOpenTask: (id: string) => void;
}) {
  const t = useTranslations('Tasks');
  const locale = useLocale();

  const [detail, setDetail] = useState<TaskDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [tab, setTab] = useState<DetailTab>('comments');
  const [editing, setEditing] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);

  const [commentBody, setCommentBody] = useState('');
  const [subtaskTitle, setSubtaskTitle] = useState('');
  const [subtaskAssignee, setSubtaskAssignee] = useState('');
  const [subtaskDue, setSubtaskDue] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadKey, setUploadKey] = useState(0);
  const [reviewerId, setReviewerId] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [decisionNote, setDecisionNote] = useState('');

  const requestRef = useRef(0);
  const debounceRef = useRef<number | null>(null);

  const loadDetail = useCallback(async () => {
    const request = ++requestRef.current;
    try {
      const response = await fetch(`/api/artist/tasks/${taskId}`, {
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error(
          await readApiError(response, captions(t, 'api.loadFailed'))
        );
      }
      const result = (await response.json()) as TaskDetailResponse;
      if (request !== requestRef.current) return;
      setDetail(result);
      setError(null);
    } catch (caught) {
      if (request !== requestRef.current) return;
      setError(
        caught instanceof Error ? caught.message : captions(t, 'api.loadFailed')
      );
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [taskId, t]);

  useEffect(() => {
    setLoading(true);
    setError(null);
    setDetail(null);
    setActionError(null);
    setConfirmArchive(false);
    void loadDetail();
    return () => {
      requestRef.current += 1;
    };
  }, [loadDetail, taskId]);

  const scheduleReload = useCallback(() => {
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      void loadDetail();
    }, 500);
  }, [loadDetail]);

  useEffect(
    () => () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    },
    []
  );

  useTableRealtime(
    `task-detail-${taskId}`,
    DETAIL_REALTIME_TABLES,
    scheduleReload
  );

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

  const runMutation = async (
    actionKey: string,
    operation: () => Promise<void>
  ) => {
    setPendingAction(actionKey);
    setActionError(null);
    try {
      await operation();
      await loadDetail();
      onChanged();
    } catch (caught) {
      setActionError(
        caught instanceof Error
          ? caught.message
          : captions(t, 'api.updateFailed')
      );
    } finally {
      setPendingAction(null);
    }
  };

  const patchTask = (payload: Record<string, unknown>, actionKey: string) =>
    runMutation(actionKey, async () => {
      const response = await fetch(`/api/artist/tasks/${taskId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        throw new Error(
          await readApiError(response, captions(t, 'api.updateFailed'))
        );
      }
    });

  const submitComment = async () => {
    if (!commentBody.trim()) {
      setActionError(captions(t, 'api.body_required'));
      return;
    }
    await runMutation('comment', async () => {
      const response = await fetch(`/api/artist/tasks/${taskId}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: commentBody }),
      });
      if (!response.ok) {
        throw new Error(
          await readApiError(response, captions(t, 'api.saveFailed'))
        );
      }
      setCommentBody('');
    });
  };

  const createSubtask = async () => {
    if (!detail) return;
    if (!subtaskTitle.trim()) {
      setActionError(captions(t, 'api.title_required'));
      return;
    }
    await runMutation('subtask', async () => {
      const response = await fetch('/api/artist/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: subtaskTitle,
          project_id: detail.task.project_id,
          parent_task_id: taskId,
          assignee_user_id: subtaskAssignee || null,
          due_at: localInputToIso(subtaskDue),
          status: 'todo',
          priority: 'medium',
        }),
      });
      if (!response.ok) {
        throw new Error(
          await readApiError(response, captions(t, 'api.saveFailed'))
        );
      }
      setSubtaskTitle('');
      setSubtaskAssignee('');
      setSubtaskDue('');
    });
  };

  const uploadAttachment = async () => {
    if (!uploadFile) {
      setActionError(captions(t, 'api.fileRequired'));
      return;
    }
    await runMutation('upload', async () => {
      const form = new FormData();
      form.set('file', uploadFile);
      const response = await fetch(`/api/artist/tasks/${taskId}/attachments`, {
        method: 'POST',
        body: form,
      });
      if (!response.ok) {
        throw new Error(
          await readApiError(response, captions(t, 'api.saveFailed'))
        );
      }
      setUploadFile(null);
      setUploadKey((key) => key + 1);
    });
  };

  const deleteAttachment = async (attachmentId: string, name: string) => {
    if (!window.confirm(t('detail.attachments.confirmDelete', { name }))) return;
    await runMutation(`delete-attachment-${attachmentId}`, async () => {
      const response = await fetch(
        `/api/artist/tasks/${taskId}/attachments/${attachmentId}`,
        { method: 'DELETE' }
      );
      if (!response.ok) {
        throw new Error(
          await readApiError(response, captions(t, 'api.updateFailed'))
        );
      }
    });
  };

  const submitReview = async (
    action: 'submit' | 'approve' | 'request_revision'
  ) => {
    const note =
      action === 'submit'
        ? reviewNote
        : action === 'approve' || action === 'request_revision'
          ? decisionNote
          : '';
    await runMutation(`review-${action}`, async () => {
      const response = await fetch(`/api/artist/tasks/${taskId}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          reviewer_user_id:
            action === 'submit' && reviewerId ? reviewerId : undefined,
          note: note.trim() || null,
        }),
      });
      if (!response.ok) {
        throw new Error(
          await readApiError(response, captions(t, 'api.saveFailed'))
        );
      }
      if (action === 'submit') {
        setReviewNote('');
        setReviewerId('');
      } else {
        setDecisionNote('');
      }
    });
  };

  const archiveTask = async () => {
    await runMutation('archive', async () => {
      const response = await fetch(`/api/artist/tasks/${taskId}`, {
        method: 'DELETE',
      });
      if (!response.ok) {
        throw new Error(
          await readApiError(response, captions(t, 'api.updateFailed'))
        );
      }
      onClose();
    });
  };

  const task = detail?.task ?? null;
  const creatorId = task?.created_by_user_id ?? null;

  const activityValue = (activity: TaskActivityRow, value: string | null) => {
    if (!value) return null;
    switch (activity.field) {
      case 'assignee_user_id':
      case 'created_by_user_id':
        return memberName(value);
      case 'status':
        return TASK_STATUSES.includes(value as TaskStatus)
          ? t(`status.${value}`)
          : value;
      case 'priority':
        return TASK_PRIORITIES.includes(value as TaskPriority)
          ? t(`priority.${value}`)
          : value;
      case 'project_id':
        return projectTitles.get(value) ?? value;
      case 'start_at':
      case 'due_at':
        return formatDateTime(value, locale);
      default:
        return value;
    }
  };

  const tabs: Array<{ key: DetailTab; label: string; count?: number }> = [
    { key: 'comments', label: t('detail.tabs.comments'), count: detail?.comments.length },
    { key: 'subtasks', label: t('detail.tabs.subtasks'), count: detail?.subtasks.length },
    {
      key: 'attachments',
      label: t('detail.tabs.attachments'),
      count: detail?.attachments.length,
    },
    { key: 'reviews', label: t('detail.tabs.reviews'), count: detail?.reviews.length },
    { key: 'activity', label: t('detail.tabs.activity'), count: detail?.activities.length },
  ];

  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t('detail.title')}</DialogTitle>
            <DialogDescription>{t('detail.description')}</DialogDescription>
          </DialogHeader>

          {loading && !detail ? (
            <div
              className="flex justify-center py-16"
              role="status"
              aria-label={t('loading')}
            >
              <Loader2 className="text-muted-foreground size-5 animate-spin" />
            </div>
          ) : error && !detail ? (
            <div className="border-border rounded-xl border border-dashed px-5 py-10 text-center">
              <p className="text-muted-foreground text-sm">{error}</p>
              <Button
                className="mt-3"
                variant="outline"
                size="sm"
                onClick={() => void loadDetail()}
              >
                {t('retry')}
              </Button>
            </div>
          ) : task && detail ? (
            <div className="space-y-4">
              {(actionError || (error && detail)) && (
                <p
                  role="alert"
                  className="border-destructive/40 text-destructive rounded-md border p-2.5 text-sm"
                >
                  {actionError ?? error}
                </p>
              )}

              <div className="border-border rounded-xl border p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-semibold break-words">
                        {task.title}
                      </h3>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${TASK_STATUS_STYLES[task.status]}`}
                      >
                        {t(`status.${task.status}`)}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${TASK_PRIORITY_STYLES[task.priority]}`}
                      >
                        {t(`priority.${task.priority}`)}
                      </span>
                    </div>
                    {task.parent_task_id && (
                      <button
                        type="button"
                        onClick={() => onOpenTask(task.parent_task_id as string)}
                        className="text-primary mt-1 text-xs hover:underline"
                      >
                        {t('detail.openParentTask')}
                      </button>
                    )}
                  </div>
                  {canManage && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setEditing(true)}
                      >
                        <Pencil className="mr-1 size-3.5" aria-hidden />
                        {t('detail.editTask')}
                      </Button>
                      {confirmArchive ? (
                        <>
                          <Button
                            variant="destructive"
                            size="sm"
                            disabled={pendingAction === 'archive'}
                            onClick={() => void archiveTask()}
                          >
                            {pendingAction === 'archive' ? (
                              <Loader2
                                className="mr-1 size-3.5 animate-spin"
                                aria-hidden
                              />
                            ) : (
                              <Archive
                                className="mr-1 size-3.5"
                                aria-hidden
                              />
                            )}
                            {t('detail.confirmArchive')}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setConfirmArchive(false)}
                          >
                            {t('cancel')}
                          </Button>
                        </>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setConfirmArchive(true)}
                        >
                          <Archive className="mr-1 size-3.5" aria-hidden />
                          {t('detail.archiveTask')}
                        </Button>
                      )}
                    </div>
                  )}
                </div>

                <p className="text-muted-foreground mt-3 text-sm whitespace-pre-wrap">
                  {task.description || t('detail.noDescription')}
                </p>

                <div className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <div className="text-muted-foreground text-xs">
                      {t('form.project')}
                    </div>
                    <Link
                      href={`/projects/${task.project_id}`}
                      className="text-primary mt-0.5 inline-block font-medium hover:underline"
                    >
                      {detail.project?.title ?? t('unknownProject')}
                    </Link>
                  </div>
                  <div>
                    <div className="text-muted-foreground text-xs">
                      {t('form.creator')}
                    </div>
                    <div className="mt-0.5 font-medium">
                      {memberName(creatorId)}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground text-xs">
                      {t('form.assignee')}
                    </div>
                    {canManage ? (
                      <select
                        aria-label={t('form.assignee')}
                        className={`${SELECT_CLASS} mt-0.5 h-7`}
                        value={task.assignee_user_id ?? ''}
                        disabled={pendingAction === 'reassign'}
                        onChange={(event) =>
                          void patchTask(
                            {
                              assignee_user_id: event.target.value || null,
                            },
                            'reassign'
                          )
                        }
                      >
                        <option value="">{t('form.unassigned')}</option>
                        {members.map((member) => (
                          <option key={member.user_id} value={member.user_id}>
                            {member.full_name ||
                              member.email ||
                              member.user_id}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="mt-0.5 font-medium">
                        {memberName(task.assignee_user_id)}
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="text-muted-foreground text-xs">
                      {t('form.status')}
                    </div>
                    {canManage ? (
                      <select
                        aria-label={t('form.status')}
                        className={`${SELECT_CLASS} mt-0.5 h-7`}
                        value={task.status}
                        disabled={pendingAction === 'status'}
                        onChange={(event) =>
                          void patchTask(
                            { status: event.target.value },
                            'status'
                          )
                        }
                      >
                        {TASK_STATUSES.map((status) => (
                          <option key={status} value={status}>
                            {t(`status.${status}`)}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="mt-0.5 font-medium">
                        {t(`status.${task.status}`)}
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="text-muted-foreground text-xs">
                      {t('form.startDate')}
                    </div>
                    <div className="mt-0.5 font-medium">
                      {task.start_at
                        ? formatDateTime(task.start_at, locale)
                        : t('detail.notSet')}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground text-xs">
                      {t('form.dueDate')}
                    </div>
                    <div className="mt-0.5 font-medium">
                      {task.due_at
                        ? formatDateTime(task.due_at, locale)
                        : t('detail.notSet')}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground text-xs">
                      {t('form.estimate')}
                    </div>
                    <div className="mt-0.5 font-medium">
                      {task.estimate_minutes
                        ? formatDuration(task.estimate_minutes, locale)
                        : t('detail.notSet')}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground text-xs">
                      {t('detail.createdAt')}
                    </div>
                    <div className="mt-0.5 font-medium">
                      {formatDateTime(task.created_at, locale)}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground text-xs">
                      {t('detail.updatedAt')}
                    </div>
                    <div className="mt-0.5 font-medium">
                      {formatDateTime(task.updated_at, locale)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="border-border flex flex-wrap gap-1 rounded-lg border p-1">
                {tabs.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setTab(item.key)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      tab === item.key
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    {item.label}
                    {typeof item.count === 'number' && (
                      <span
                        className={`rounded-full px-1.5 text-[10px] tabular-nums ${
                          tab === item.key
                            ? 'bg-primary-foreground/20'
                            : 'bg-muted'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                ))}
              </div>

              {tab === 'comments' && (
                <div className="space-y-3">
                  {detail.comments.length === 0 ? (
                    <p className="text-muted-foreground py-4 text-center text-sm">
                      {t('detail.comments.empty')}
                    </p>
                  ) : (
                    <ul className="space-y-3">
                      {detail.comments.map((comment) => (
                        <li
                          key={comment.id}
                          className="border-border rounded-lg border p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-medium">
                              {memberName(comment.author_user_id)}
                            </span>
                            <span className="text-muted-foreground">
                              {formatDateTime(comment.created_at, locale)}
                            </span>
                          </div>
                          <p className="mt-2 text-sm whitespace-pre-wrap">
                            {comment.body}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                  {canManage && (
                    <div className="space-y-2">
                      <Textarea
                        aria-label={t('detail.comments.inputLabel')}
                        placeholder={t('detail.comments.placeholder')}
                        value={commentBody}
                        maxLength={5000}
                        onChange={(event) => setCommentBody(event.target.value)}
                      />
                      <div className="flex justify-end">
                        <Button
                          size="sm"
                          disabled={pendingAction === 'comment'}
                          onClick={() => void submitComment()}
                        >
                          {pendingAction === 'comment' ? (
                            <Loader2
                              className="mr-1 size-3.5 animate-spin"
                              aria-hidden
                            />
                          ) : (
                            <MessageSquare
                              className="mr-1 size-3.5"
                              aria-hidden
                            />
                          )}
                          {t('detail.comments.add')}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {tab === 'subtasks' && (
                <div className="space-y-3">
                  {detail.subtasks.length === 0 ? (
                    <p className="text-muted-foreground py-4 text-center text-sm">
                      {t('detail.subtasks.empty')}
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {detail.subtasks.map((subtask) => (
                        <li key={subtask.id}>
                          <button
                            type="button"
                            onClick={() => onOpenTask(subtask.id)}
                            className="hover:bg-muted/60 border-border flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-left transition-colors"
                          >
                            <span className="flex min-w-0 flex-wrap items-center gap-2">
                              <span className="text-sm font-medium">
                                {subtask.title}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${TASK_STATUS_STYLES[subtask.status]}`}
                              >
                                {t(`status.${subtask.status}`)}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${TASK_PRIORITY_STYLES[subtask.priority]}`}
                              >
                                {t(`priority.${subtask.priority}`)}
                              </span>
                            </span>
                            <span className="text-muted-foreground flex items-center gap-2 text-xs">
                              {subtask.assignee_user_id && (
                                <span>{memberName(subtask.assignee_user_id)}</span>
                              )}
                              {subtask.due_at && (
                                <span className="inline-flex items-center gap-1">
                                  <Clock3 className="size-3" aria-hidden />
                                  {formatDateTime(subtask.due_at, locale)}
                                </span>
                              )}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {canManage && (
                    <div className="border-border space-y-3 rounded-lg border p-3">
                      <div className="text-sm font-medium">
                        {t('detail.subtasks.addTitle')}
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <Input
                          placeholder={t('detail.subtasks.titlePlaceholder')}
                          aria-label={t('detail.subtasks.titlePlaceholder')}
                          value={subtaskTitle}
                          maxLength={200}
                          onChange={(event) =>
                            setSubtaskTitle(event.target.value)
                          }
                        />
                        <select
                          aria-label={t('form.assignee')}
                          className={SELECT_CLASS}
                          value={subtaskAssignee}
                          onChange={(event) =>
                            setSubtaskAssignee(event.target.value)
                          }
                        >
                          <option value="">{t('form.unassigned')}</option>
                          {members.map((member) => (
                            <option key={member.user_id} value={member.user_id}>
                              {member.full_name ||
                                member.email ||
                                member.user_id}
                            </option>
                          ))}
                        </select>
                        <Input
                          type="datetime-local"
                          aria-label={t('form.dueDate')}
                          value={subtaskDue}
                          onChange={(event) => setSubtaskDue(event.target.value)}
                        />
                      </div>
                      <div className="flex justify-end">
                        <Button
                          size="sm"
                          disabled={pendingAction === 'subtask'}
                          onClick={() => void createSubtask()}
                        >
                          {pendingAction === 'subtask' ? (
                            <Loader2
                              className="mr-1 size-3.5 animate-spin"
                              aria-hidden
                            />
                          ) : null}
                          {t('detail.subtasks.add')}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {tab === 'attachments' && (
                <div className="space-y-3">
                  {detail.attachments.length === 0 ? (
                    <p className="text-muted-foreground py-4 text-center text-sm">
                      {t('detail.attachments.empty')}
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {detail.attachments.map((attachment) => (
                        <li
                          key={attachment.id}
                          className="border-border flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
                        >
                          <div className="flex min-w-0 items-start gap-2">
                            <FileText
                              className="text-muted-foreground mt-0.5 size-4 shrink-0"
                              aria-hidden
                            />
                            <div className="min-w-0">
                              <div className="truncate text-sm font-medium">
                                {attachment.original_name}
                              </div>
                              <div className="text-muted-foreground text-xs">
                                {formatFileSize(attachment.file_size)} ·{' '}
                                {memberName(attachment.uploaded_by_user_id)} ·{' '}
                                {formatDateTime(attachment.created_at, locale)}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <a
                              className={buttonVariants({
                                variant: 'outline',
                                size: 'xs',
                              })}
                              href={`/api/artist/tasks/${taskId}/attachments/${attachment.id}/download`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <Download className="mr-1 size-3" aria-hidden />
                              {t('detail.attachments.download')}
                            </a>
                            {canManage && (
                              <Button
                                variant="ghost"
                                size="icon-xs"
                                aria-label={t('detail.attachments.delete', {
                                  name: attachment.original_name,
                                })}
                                disabled={
                                  pendingAction ===
                                  `delete-attachment-${attachment.id}`
                                }
                                onClick={() =>
                                  void deleteAttachment(
                                    attachment.id,
                                    attachment.original_name
                                  )
                                }
                              >
                                <Trash2 className="size-3.5" aria-hidden />
                              </Button>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  {canManage && (
                    <div className="border-border space-y-2 rounded-lg border p-3">
                      <div className="text-sm font-medium">
                        {t('detail.attachments.uploadTitle')}
                      </div>
                      <Input
                        key={uploadKey}
                        type="file"
                        accept={ACCOUNTED_MIME_TYPES}
                        onChange={(event) =>
                          setUploadFile(event.target.files?.[0] ?? null)
                        }
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-muted-foreground text-xs">
                          {t('detail.attachments.limit')}
                        </p>
                        <Button
                          size="sm"
                          disabled={pendingAction === 'upload'}
                          onClick={() => void uploadAttachment()}
                        >
                          {pendingAction === 'upload' ? (
                            <Loader2
                              className="mr-1 size-3.5 animate-spin"
                              aria-hidden
                            />
                          ) : (
                            <Upload className="mr-1 size-3.5" aria-hidden />
                          )}
                          {t('detail.attachments.upload')}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {tab === 'reviews' && (
                <div className="space-y-3">
                  {canManage && (
                    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                      <div className="border-border space-y-2 rounded-lg border p-3">
                        <div className="flex items-center gap-1.5 text-sm font-medium">
                          <Send className="size-3.5" aria-hidden />
                          {t('detail.reviews.submitTitle')}
                        </div>
                        <select
                          aria-label={t('detail.reviews.reviewer')}
                          className={SELECT_CLASS}
                          value={reviewerId}
                          onChange={(event) =>
                            setReviewerId(event.target.value)
                          }
                        >
                          <option value="">
                            {t('detail.reviews.noReviewer')}
                          </option>
                          {members.map((member) => (
                            <option key={member.user_id} value={member.user_id}>
                              {member.full_name ||
                                member.email ||
                                member.user_id}
                            </option>
                          ))}
                        </select>
                        <Textarea
                          placeholder={t('detail.reviews.notePlaceholder')}
                          aria-label={t('detail.reviews.note')}
                          value={reviewNote}
                          maxLength={3000}
                          onChange={(event) => setReviewNote(event.target.value)}
                        />
                        <div className="flex justify-end">
                          <Button
                            size="sm"
                            disabled={pendingAction === 'review-submit'}
                            onClick={() => void submitReview('submit')}
                          >
                            {pendingAction === 'review-submit' && (
                              <Loader2
                                className="mr-1 size-3.5 animate-spin"
                                aria-hidden
                              />
                            )}
                            {t('detail.reviews.submit')}
                          </Button>
                        </div>
                      </div>
                      <div className="border-border space-y-2 rounded-lg border p-3">
                        <div className="flex items-center gap-1.5 text-sm font-medium">
                          <ShieldCheck className="size-3.5" aria-hidden />
                          {t('detail.reviews.decisionTitle')}
                        </div>
                        <Textarea
                          placeholder={t('detail.reviews.decisionPlaceholder')}
                          aria-label={t('detail.reviews.decisionNote')}
                          value={decisionNote}
                          maxLength={3000}
                          onChange={(event) =>
                            setDecisionNote(event.target.value)
                          }
                        />
                        <div className="flex flex-wrap justify-end gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={pendingAction === 'review-request_revision'}
                            onClick={() =>
                              void submitReview('request_revision')
                            }
                          >
                            {pendingAction ===
                              'review-request_revision' && (
                              <Loader2
                                className="mr-1 size-3.5 animate-spin"
                                aria-hidden
                              />
                            )}
                            <RotateCcw
                              className="mr-1 size-3.5"
                              aria-hidden
                            />
                            {t('detail.reviews.requestRevision')}
                          </Button>
                          <Button
                            size="sm"
                            disabled={pendingAction === 'review-approve'}
                            onClick={() => void submitReview('approve')}
                          >
                            {pendingAction === 'review-approve' ? (
                              <Loader2
                                className="mr-1 size-3.5 animate-spin"
                                aria-hidden
                              />
                            ) : (
                              <Check className="mr-1 size-3.5" aria-hidden />
                            )}
                            {t('detail.reviews.approve')}
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                  {detail.reviews.length === 0 ? (
                    <p className="text-muted-foreground py-4 text-center text-sm">
                      {t('detail.reviews.empty')}
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {detail.reviews.map((review) => (
                        <li
                          key={review.id}
                          className="border-border rounded-lg border p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                TASK_REVIEW_STYLES[review.status] ??
                                TASK_REVIEW_STYLES.pending
                              }`}
                            >
                              {t(`reviewStatus.${review.status}`)}
                            </span>
                            <span className="text-muted-foreground text-xs">
                              {formatDateTime(review.created_at, locale)}
                            </span>
                          </div>
                          <div className="text-muted-foreground mt-2 space-y-0.5 text-xs">
                            <div>
                              {t('detail.reviews.requestedBy', {
                                name: memberName(review.requested_by_user_id),
                              })}
                            </div>
                            {review.reviewer_user_id && (
                              <div>
                                {t('detail.reviews.reviewerLabel', {
                                  name: memberName(review.reviewer_user_id),
                                })}
                              </div>
                            )}
                          </div>
                          {review.note && (
                            <p className="mt-2 text-sm whitespace-pre-wrap">
                              {review.note}
                            </p>
                          )}
                          {(review.decision_note || review.decided_at) && (
                            <div className="bg-muted/50 mt-2 rounded-md p-2 text-xs">
                              {review.decision_note && (
                                <p className="whitespace-pre-wrap">
                                  {review.decision_note}
                                </p>
                              )}
                              {review.decided_at && (
                                <p className="text-muted-foreground mt-1">
                                  {t('detail.reviews.decidedBy', {
                                    name: memberName(review.decided_by_user_id),
                                    date: formatDateTime(
                                      review.decided_at,
                                      locale
                                    ),
                                  })}
                                </p>
                              )}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {tab === 'activity' && (
                <div>
                  {detail.activities.length === 0 ? (
                    <p className="text-muted-foreground py-4 text-center text-sm">
                      {t('detail.activity.empty')}
                    </p>
                  ) : (
                    <ol className="space-y-3">
                      {detail.activities.map((activity) => {
                        const actionLabel = KNOWN_ACTIONS.has(activity.action)
                          ? t(`activity.actions.${activity.action}`)
                          : activity.action;
                        const oldValue = activityValue(
                          activity,
                          activity.old_value
                        );
                        const newValue = activityValue(
                          activity,
                          activity.new_value
                        );
                        const showTransition =
                          activity.action !== 'commented' &&
                          activity.action !== 'attachment_added' &&
                          (oldValue || newValue);
                        return (
                          <li key={activity.id} className="flex gap-3">
                            <span className="bg-muted text-muted-foreground mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full">
                              <Clock3 className="size-3.5" aria-hidden />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                                <span className="font-medium">
                                  {memberName(activity.actor_user_id)}
                                </span>
                                <span>{actionLabel}</span>
                                {showTransition && (
                                  <span className="text-muted-foreground text-xs">
                                    {oldValue && (
                                      <span className="line-through">
                                        {oldValue}
                                      </span>
                                    )}
                                    {oldValue && newValue ? ' → ' : ''}
                                    {newValue && <span>{newValue}</span>}
                                  </span>
                                )}
                              </div>
                              {activity.action === 'commented' &&
                                activity.new_value && (
                                  <p className="text-muted-foreground mt-1 text-xs whitespace-pre-wrap">
                                    {activity.new_value}
                                  </p>
                                )}
                              <div className="text-muted-foreground mt-0.5 text-xs">
                                {formatDateTime(activity.created_at, locale)}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="border-border rounded-xl border border-dashed px-5 py-10 text-center">
              <CircleAlert
                className="text-muted-foreground mx-auto size-5"
                aria-hidden
              />
              <p className="text-muted-foreground mt-2 text-sm">
                {t('detail.notFound')}
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {editing && task && detail && (
        <TaskFormDialog
          task={task}
          projects={projects}
          members={members}
          currentUserId={currentUserId}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            void loadDetail();
            onChanged();
          }}
        />
      )}
    </>
  );
}
