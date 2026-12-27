'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Download, FileText, Loader2, Trash2, Upload } from 'lucide-react';

import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/hooks/use-auth';
import {
  canManageArtistTasks,
  canViewArtistDocuments,
} from '@/lib/artist-workspace/roles';
import {
  ARTIST_DOCUMENT_ACCEPT,
  ARTIST_DOCUMENT_MAX_BYTES,
} from '@/lib/artist-workspace/document-validation';

interface ArtistDocument {
  id: string;
  contact_id: string | null;
  project_id: string | null;
  original_name: string;
  content_type: string;
  file_size: number;
  created_by_user_id: string | null;
  created_at: string;
}

interface Contact {
  id: string;
  name: string | null;
  company: string | null;
}

interface Project {
  id: string;
  title: string;
}

interface FileData {
  documents: ArtistDocument[];
  contacts: Contact[];
  projects: Project[];
}

const EMPTY_FILE_DATA: FileData = {
  documents: [],
  contacts: [],
  projects: [],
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

export default function FilesPage() {
  const t = useTranslations('Files');
  const locale = useLocale();
  const { artistWorkspaceRole: workspaceRole } = useAuth();
  const canView = workspaceRole ? canViewArtistDocuments(workspaceRole) : false;
  const canManage = workspaceRole ? canManageArtistTasks(workspaceRole) : false;

  const [data, setData] = useState<FileData>(EMPTY_FILE_DATA);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [contactId, setContactId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const contactNames = useMemo(
    () =>
      new Map(
        data.contacts.map((contact) => [
          contact.id,
          contact.company
            ? `${contact.name || t('unnamedContact')} · ${contact.company}`
            : contact.name || t('unnamedContact'),
        ])
      ),
    [data.contacts, t]
  );
  const projectNames = useMemo(
    () => new Map(data.projects.map((project) => [project.id, project.title])),
    [data.projects]
  );

  const loadFiles = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const result = await readResponse<FileData>(
        await fetch('/api/artist/files'),
        t('loadFailed')
      );
      setData(result);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (canView) void loadFiles();
  }, [canView, loadFiles]);

  const uploadFile = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedFile) {
      setActionError(t('api.file_required'));
      return;
    }
    if (selectedFile.size > ARTIST_DOCUMENT_MAX_BYTES) {
      setActionError(t('api.file_too_large'));
      return;
    }

    setUploading(true);
    setActionError(null);
    setMessage(null);
    const form = new FormData();
    form.set('file', selectedFile);
    form.set('contact_id', contactId);
    form.set('project_id', projectId);

    try {
      await readResponse<{ document: ArtistDocument }>(
        await fetch('/api/artist/files', { method: 'POST', body: form }),
        t('api.saveFailed')
      );
      setSelectedFile(null);
      setContactId('');
      setProjectId('');
      if (fileInput.current) fileInput.current.value = '';
      setMessage(t('uploaded'));
      await loadFiles();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : t('api.saveFailed')
      );
    } finally {
      setUploading(false);
    }
  };

  const deleteFile = async (document: ArtistDocument) => {
    if (!window.confirm(t('confirmDelete', { name: document.original_name }))) {
      return;
    }
    setDeletingId(document.id);
    setActionError(null);
    setMessage(null);
    try {
      await readResponse<{ success: boolean }>(
        await fetch(`/api/artist/files/${document.id}`, { method: 'DELETE' }),
        t('api.deleteFailed')
      );
      setMessage(t('deleted'));
      await loadFiles();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : t('api.deleteFailed')
      );
    } finally {
      setDeletingId(null);
    }
  };

  const formatDate = (date: string) =>
    new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(date));

  const formatSize = (size: number) =>
    new Intl.NumberFormat(locale, {
      style: 'unit',
      unit: 'kilobyte',
      unitDisplay: 'short',
      maximumFractionDigits: 1,
    }).format(size / 1024);

  return (
    <section className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="text-muted-foreground mt-1 max-w-3xl text-sm">
          {t('description')}
        </p>
        {canView && !canManage && (
          <p className="text-muted-foreground mt-2 text-sm">{t('readOnly')}</p>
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
      {message && (
        <p role="status" className="text-primary text-sm">
          {message}
        </p>
      )}

      {!canView ? (
        <p className="border-border text-muted-foreground rounded-xl border border-dashed px-6 py-12 text-center text-sm">
          {t('noAccess')}
        </p>
      ) : (
        <>
          {canManage && (
            <section className="border-border bg-card space-y-4 rounded-xl border p-5">
              <h2 className="font-semibold">{t('uploadTitle')}</h2>
              <p className="text-muted-foreground text-sm">
                {t('privacyNote')}
              </p>
              <form className="grid gap-3 md:grid-cols-2" onSubmit={uploadFile}>
                <Input
                  ref={fileInput}
                  type="file"
                  accept={ARTIST_DOCUMENT_ACCEPT}
                  aria-label={t('chooseFile')}
                  required
                  onChange={(event) =>
                    setSelectedFile(event.currentTarget.files?.[0] ?? null)
                  }
                />
                <select
                  aria-label={t('contact')}
                  className="border-input bg-background h-10 rounded-md border px-3 text-sm"
                  value={contactId}
                  onChange={(event) => setContactId(event.target.value)}
                >
                  <option value="">{t('noContact')}</option>
                  {data.contacts.map((contact) => (
                    <option key={contact.id} value={contact.id}>
                      {contactNames.get(contact.id)}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={t('project')}
                  className="border-input bg-background h-10 rounded-md border px-3 text-sm"
                  value={projectId}
                  onChange={(event) => setProjectId(event.target.value)}
                >
                  <option value="">{t('noProject')}</option>
                  {data.projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.title}
                    </option>
                  ))}
                </select>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-muted-foreground truncate text-xs">
                    {selectedFile
                      ? `${selectedFile.name} · ${formatSize(selectedFile.size)}`
                      : t('sizeLimit')}
                  </p>
                  <Button type="submit" disabled={uploading || !selectedFile}>
                    {uploading ? (
                      <Loader2
                        className="mr-2 size-4 animate-spin"
                        aria-hidden
                      />
                    ) : (
                      <Upload className="mr-2 size-4" aria-hidden />
                    )}
                    {uploading ? t('uploading') : t('upload')}
                  </Button>
                </div>
              </form>
            </section>
          )}

          {loading ? (
            <div className="flex justify-center py-16" role="status">
              <Loader2
                className="text-muted-foreground size-5 animate-spin"
                aria-label={t('loading')}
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
                onClick={() => void loadFiles()}
              >
                {t('retry')}
              </Button>
            </div>
          ) : data.documents.length === 0 ? (
            <section className="border-border bg-card rounded-xl border border-dashed px-6 py-12 text-center">
              <FileText
                className="text-muted-foreground mx-auto size-8"
                aria-hidden
              />
              <p className="text-muted-foreground mt-3 text-sm">{t('empty')}</p>
            </section>
          ) : (
            <ul className="space-y-3">
              {data.documents.map((document) => (
                <li
                  key={document.id}
                  className="border-border bg-card flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <FileText
                      className="text-muted-foreground mt-0.5 size-5 shrink-0"
                      aria-hidden
                    />
                    <div className="min-w-0">
                      <p className="truncate font-medium">
                        {document.original_name}
                      </p>
                      <p className="text-muted-foreground mt-1 text-xs">
                        {formatSize(document.file_size)} ·{' '}
                        {formatDate(document.created_at)}
                      </p>
                      {(document.contact_id || document.project_id) && (
                        <p className="text-muted-foreground mt-1 truncate text-xs">
                          {[
                            document.contact_id &&
                              contactNames.get(document.contact_id),
                            document.project_id &&
                              projectNames.get(document.project_id),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <a
                      className={buttonVariants({
                        size: 'sm',
                        variant: 'outline',
                      })}
                      href={`/api/artist/files/${document.id}/download`}
                    >
                      <Download className="mr-2 size-4" aria-hidden />
                      {t('download')}
                    </a>
                    {canManage && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={t('deleteFile', {
                          name: document.original_name,
                        })}
                        disabled={deletingId === document.id}
                        onClick={() => void deleteFile(document)}
                      >
                        {deletingId === document.id ? (
                          <Loader2
                            className="size-4 animate-spin"
                            aria-hidden
                          />
                        ) : (
                          <Trash2 className="size-4" aria-hidden />
                        )}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
