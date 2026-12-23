'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { Archive, Loader2, Pencil, Plus, RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useAuth } from '@/hooks/use-auth';
import { canManageArtistProjects } from '@/lib/artist-workspace/roles';
import {
  PROJECT_PRIORITIES,
  PROJECT_STATUSES,
  PROJECT_TYPES,
  type ProjectInput,
  type ProjectPriority,
  type ProjectStatus,
  type ProjectType,
} from '@/lib/artist-workspace/project-validation';

interface Project extends ProjectInput {
  id: string;
  account_id: string;
  title: string;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  shared_access: boolean;
}

const EMPTY_FORM: ProjectInput = {
  title: '',
  description: '',
  project_type: 'other',
  status: 'planning',
  priority: 'medium',
  start_date: null,
  target_date: null,
  budget_amount: null,
  budget_currency: null,
};

function formatDate(value: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(`${value}T00:00:00.000Z`));
}

export default function ProjectsPage() {
  const t = useTranslations('Projects');
  const locale = useLocale();
  const { artistWorkspaceRole } = useAuth();
  const canManage = artistWorkspaceRole
    ? canManageArtistProjects(artistWorkspaceRole)
    : false;
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [form, setForm] = useState<ProjectInput>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetch(
        `/api/artist/projects${showArchived ? '?archived=true' : ''}`
      );
      const result = (await response.json().catch(() => null)) as {
        projects?: Project[];
        error?: string;
      } | null;
      if (!response.ok) {
        throw new Error(result?.error || t('loadFailed'));
      }
      if (!result || !Array.isArray(result.projects)) {
        throw new Error(t('loadFailed'));
      }
      setProjects(result.projects);
    } catch (error) {
      console.error('[projects] load failed:', error);
      setLoadError(error instanceof Error ? error.message : t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [showArchived, t]);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setActionError(null);
    setDialogOpen(true);
  };

  const openEdit = (project: Project) => {
    setEditing(project);
    setForm({
      title: project.title ?? '',
      description: project.description ?? '',
      project_type: project.project_type ?? 'other',
      status: project.status ?? 'planning',
      priority: project.priority ?? 'medium',
      start_date: project.start_date ?? null,
      target_date: project.target_date ?? null,
      budget_amount: project.budget_amount ?? null,
      budget_currency: project.budget_currency ?? null,
    });
    setActionError(null);
    setDialogOpen(true);
  };

  const updateForm = <K extends keyof ProjectInput>(
    key: K,
    value: ProjectInput[K]
  ) => setForm((current) => ({ ...current, [key]: value }));

  const saveProject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setActionError(null);
    try {
      const response = await fetch(
        editing ? `/api/artist/projects/${editing.id}` : '/api/artist/projects',
        {
          method: editing ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(form),
        }
      );
      if (!response.ok) {
        const result = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(result?.error || t('saveFailed'));
      }
      setDialogOpen(false);
      await loadProjects();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t('saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const setArchived = async (project: Project, archive: boolean) => {
    setPendingId(project.id);
    setActionError(null);
    try {
      const response = await fetch(`/api/artist/projects/${project.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ archive }),
      });
      if (!response.ok) {
        const result = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(result?.error || t('updateFailed'));
      }
      await loadProjects();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : t('updateFailed')
      );
    } finally {
      setPendingId(null);
    }
  };

  const setBudgetAmount = (value: string) => {
    updateForm('budget_amount', value.trim() === '' ? null : Number(value));
  };

  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">{t('title')}</h2>
          <p className="text-muted-foreground mt-1 max-w-2xl text-sm">
            {t('description')}
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => setShowArchived((current) => !current)}
            >
              {showArchived ? t('showActive') : t('showArchived')}
            </Button>
            {!showArchived && (
              <Button onClick={openCreate}>
                <Plus className="mr-2 size-4" aria-hidden />
                {t('newProject')}
              </Button>
            )}
          </div>
        )}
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
        <div
          className="flex justify-center py-16"
          role="status"
          aria-label={t('loading')}
        >
          <Loader2
            className="text-muted-foreground size-5 animate-spin"
            aria-hidden
          />
        </div>
      ) : loadError ? (
        <div className="border-border rounded-xl border border-dashed px-6 py-12 text-center">
          <p className="text-muted-foreground text-sm">{loadError}</p>
          <Button
            className="mt-4"
            variant="outline"
            onClick={() => void loadProjects()}
          >
            {t('retry')}
          </Button>
        </div>
      ) : projects.length === 0 ? (
        <div className="border-border rounded-xl border border-dashed px-6 py-14 text-center">
          <h3 className="font-medium">
            {t(showArchived ? 'emptyArchivedTitle' : 'emptyTitle')}
          </h3>
          <p className="text-muted-foreground mt-2 text-sm">
            {t(showArchived ? 'emptyArchivedDescription' : 'emptyDescription')}
          </p>
          {canManage && !showArchived && (
            <Button className="mt-5" onClick={openCreate}>
              <Plus className="mr-2 size-4" aria-hidden />
              {t('newProject')}
            </Button>
          )}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {projects.map((project) => (
            <article
              key={project.id}
              className="border-border bg-card rounded-xl border p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
                    {t(`type.${project.project_type ?? 'other'}`)}
                  </p>
                  <h3 className="mt-1 truncate font-semibold">
                    <Link
                      className="hover:underline"
                      href={`/projects/${project.id}`}
                    >
                      {project.title}
                    </Link>
                  </h3>
                </div>
                {canManage && !project.shared_access && (
                  <div className="flex shrink-0 gap-1">
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={t('editProject', { title: project.title })}
                      onClick={() => openEdit(project)}
                    >
                      <Pencil className="size-4" aria-hidden />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={t(
                        project.archived_at
                          ? 'restoreProject'
                          : 'archiveProject',
                        {
                          title: project.title,
                        }
                      )}
                      disabled={pendingId === project.id}
                      onClick={() =>
                        void setArchived(project, !project.archived_at)
                      }
                    >
                      {pendingId === project.id ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden />
                      ) : project.archived_at ? (
                        <RotateCcw className="size-4" aria-hidden />
                      ) : (
                        <Archive className="size-4" aria-hidden />
                      )}
                    </Button>
                  </div>
                )}
              </div>
              <p className="text-muted-foreground mt-3 min-h-10 text-sm">
                {project.description || t('noDescription')}
              </p>
              {project.shared_access && (
                <span className="bg-muted text-muted-foreground mt-3 inline-flex rounded-full px-2.5 py-1 text-xs">
                  {t('sharedReadOnly')}
                </span>
              )}
              <Link
                className="text-primary text-sm font-medium hover:underline"
                href={`/projects/${project.id}`}
              >
                {t('openProject')}
              </Link>
              <div className="mt-4 flex flex-wrap gap-2 text-xs">
                <span className="bg-muted rounded-full px-2.5 py-1">
                  {t(`status.${project.status ?? 'planning'}`)}
                </span>
                <span className="bg-muted rounded-full px-2.5 py-1">
                  {t(`priority.${project.priority ?? 'medium'}`)}
                </span>
                {project.target_date && (
                  <span className="bg-muted rounded-full px-2.5 py-1">
                    {t('targetDate')}: {formatDate(project.target_date, locale)}
                  </span>
                )}
                {project.archived_at && (
                  <span className="bg-muted rounded-full px-2.5 py-1">
                    {t('archived')}
                  </span>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing ? t('editTitle') : t('createTitle')}
            </DialogTitle>
            <DialogDescription>{t('formDescription')}</DialogDescription>
          </DialogHeader>
          <form onSubmit={saveProject} className="space-y-4">
            <label className="block space-y-1.5 text-sm">
              <span>{t('field.title')}</span>
              <Input
                autoFocus
                required
                maxLength={160}
                value={form.title ?? ''}
                onChange={(event) => updateForm('title', event.target.value)}
              />
            </label>
            <label className="block space-y-1.5 text-sm">
              <span>{t('field.description')}</span>
              <textarea
                className="border-input bg-background focus-visible:ring-ring min-h-24 w-full rounded-md border px-3 py-2 text-sm outline-none focus-visible:ring-2"
                maxLength={5000}
                value={form.description ?? ''}
                onChange={(event) =>
                  updateForm('description', event.target.value)
                }
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1.5 text-sm">
                <span>{t('field.type')}</span>
                <select
                  className="border-input bg-background h-9 w-full rounded-md border px-3"
                  value={form.project_type ?? 'other'}
                  onChange={(event) =>
                    updateForm(
                      'project_type',
                      event.target.value as ProjectType
                    )
                  }
                >
                  {PROJECT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {t(`type.${type}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1.5 text-sm">
                <span>{t('field.status')}</span>
                <select
                  className="border-input bg-background h-9 w-full rounded-md border px-3"
                  value={form.status ?? 'planning'}
                  onChange={(event) =>
                    updateForm('status', event.target.value as ProjectStatus)
                  }
                >
                  {PROJECT_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {t(`status.${status}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1.5 text-sm">
                <span>{t('field.priority')}</span>
                <select
                  className="border-input bg-background h-9 w-full rounded-md border px-3"
                  value={form.priority ?? 'medium'}
                  onChange={(event) =>
                    updateForm(
                      'priority',
                      event.target.value as ProjectPriority
                    )
                  }
                >
                  {PROJECT_PRIORITIES.map((priority) => (
                    <option key={priority} value={priority}>
                      {t(`priority.${priority}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1.5 text-sm">
                <span>{t('field.startDate')}</span>
                <Input
                  type="date"
                  value={form.start_date ?? ''}
                  onChange={(event) =>
                    updateForm('start_date', event.target.value || null)
                  }
                />
              </label>
              <label className="block space-y-1.5 text-sm">
                <span>{t('field.targetDate')}</span>
                <Input
                  type="date"
                  value={form.target_date ?? ''}
                  onChange={(event) =>
                    updateForm('target_date', event.target.value || null)
                  }
                />
              </label>
              <label className="block space-y-1.5 text-sm">
                <span>{t('field.budgetAmount')}</span>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.budget_amount ?? ''}
                  onChange={(event) => setBudgetAmount(event.target.value)}
                />
              </label>
              <label className="block space-y-1.5 text-sm">
                <span>{t('field.budgetCurrency')}</span>
                <Input
                  maxLength={3}
                  value={form.budget_currency ?? ''}
                  onChange={(event) =>
                    updateForm('budget_currency', event.target.value || null)
                  }
                />
              </label>
            </div>
            {actionError && (
              <p role="alert" className="text-destructive text-sm">
                {actionError}
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
              >
                {t('cancel')}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && (
                  <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />
                )}
                {saving ? t('saving') : t('save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
