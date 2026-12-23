'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  Check,
  Loader2,
  Music2,
  Plus,
  Send,
  TriangleAlert,
  Undo2,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/hooks/use-auth';
import {
  canCreateArtistSongs,
  canManageArtistRecordings,
  canReviewArtistRecordings,
} from '@/lib/artist-workspace/roles';
import {
  RECORDING_SESSION_STATUSES,
  RECORDING_SESSION_TYPES,
  RECORDING_SONG_STATUSES,
  type RecordingSessionStatus,
  type RecordingSessionType,
  type RecordingSongStatus,
} from '@/lib/artist-workspace/recording-validation';

interface RecordingSong {
  id: string;
  project_id: string | null;
  title: string;
  description: string | null;
  status: RecordingSongStatus;
  created_at: string;
  updated_at: string;
}

interface RecordingSession {
  id: string;
  song_id: string;
  title: string;
  session_type: RecordingSessionType;
  status: RecordingSessionStatus;
  starts_at: string | null;
  ends_at: string | null;
  location: string | null;
  notes: string | null;
  created_at: string;
}

type VersionStatus = 'draft' | 'submitted' | 'approved' | 'changes_requested';

interface RecordingVersion {
  id: string;
  song_id: string;
  session_id: string | null;
  label: string;
  notes: string | null;
  status: VersionStatus;
  created_at: string;
}

interface RecordingReview {
  id: string;
  version_id: string;
  decision: 'approved' | 'changes_requested';
  notes: string | null;
  reviewed_by_user_id: string | null;
  created_at: string;
}

interface Project {
  id: string;
  title: string;
}

interface WorkspaceMember {
  user_id: string;
  full_name: string | null;
}

interface RecordingData {
  songs: RecordingSong[];
  sessions: RecordingSession[];
  versions: RecordingVersion[];
  reviews: RecordingReview[];
  projects: Project[];
  members: WorkspaceMember[];
}

interface SongDraft {
  title: string;
  description: string;
  project_id: string;
}

interface SessionDraft {
  title: string;
  session_type: RecordingSessionType;
  starts_at: string;
  ends_at: string;
  location: string;
  notes: string;
}

interface VersionDraft {
  label: string;
  notes: string;
  session_id: string;
}

const EMPTY_DATA: RecordingData = {
  songs: [],
  sessions: [],
  versions: [],
  reviews: [],
  projects: [],
  members: [],
};

const EMPTY_SONG: SongDraft = {
  title: '',
  description: '',
  project_id: '',
};

const EMPTY_SESSION: SessionDraft = {
  title: '',
  session_type: 'recording',
  starts_at: '',
  ends_at: '',
  location: '',
  notes: '',
};

const EMPTY_VERSION: VersionDraft = {
  label: '',
  notes: '',
  session_id: '',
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

function localDateTimeToIso(value: string) {
  return value ? new Date(value).toISOString() : null;
}

function formatSessionTime(
  session: RecordingSession,
  locale: string,
  unscheduled: string
) {
  if (!session.starts_at && !session.ends_at) return unscheduled;
  const formatter = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  if (session.starts_at && session.ends_at) {
    return formatter.formatRange(
      new Date(session.starts_at),
      new Date(session.ends_at)
    );
  }
  return formatter.format(
    new Date((session.starts_at ?? session.ends_at) as string)
  );
}

export default function RecordingsPage() {
  const t = useTranslations('Recordings');
  const locale = useLocale();
  const { artistWorkspaceRole: workspaceRole } = useAuth();
  const canManage = workspaceRole
    ? canManageArtistRecordings(workspaceRole)
    : false;
  const canCreateSongs = workspaceRole
    ? canCreateArtistSongs(workspaceRole)
    : false;
  const canReview = workspaceRole
    ? canReviewArtistRecordings(workspaceRole)
    : false;

  const [data, setData] = useState<RecordingData>(EMPTY_DATA);
  const [selectedSongId, setSelectedSongId] = useState('');
  const [songDraft, setSongDraft] = useState<SongDraft>(EMPTY_SONG);
  const [sessionDraft, setSessionDraft] = useState<SessionDraft>(EMPTY_SESSION);
  const [versionDraft, setVersionDraft] = useState<VersionDraft>(EMPTY_VERSION);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [savingAction, setSavingAction] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const loadRecordings = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetch('/api/artist/recordings');
      const result = await readResponse<RecordingData>(
        response,
        t('loadFailed')
      );
      setData(result);
      setSelectedSongId((current) =>
        result.songs.some((song) => song.id === current)
          ? current
          : (result.songs[0]?.id ?? '')
      );
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadRecordings();
  }, [loadRecordings]);

  const selectedSong = useMemo(
    () => data.songs.find((song) => song.id === selectedSongId) ?? null,
    [data.songs, selectedSongId]
  );
  const sessions = useMemo(
    () => data.sessions.filter((session) => session.song_id === selectedSongId),
    [data.sessions, selectedSongId]
  );
  const versions = useMemo(
    () => data.versions.filter((version) => version.song_id === selectedSongId),
    [data.versions, selectedSongId]
  );
  const projectTitles = useMemo(
    () => new Map(data.projects.map((project) => [project.id, project.title])),
    [data.projects]
  );
  const memberNames = useMemo(
    () =>
      new Map(
        data.members.map((member) => [
          member.user_id,
          member.full_name || t('workspaceMember'),
        ])
      ),
    [data.members, t]
  );

  const save = async <T,>(
    key: string,
    url: string,
    method: 'POST' | 'PATCH',
    body: unknown,
    fallback: string
  ) => {
    setSavingAction(key);
    setActionError(null);
    setActionMessage(null);
    try {
      await readResponse<T>(
        await fetch(url, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
        fallback
      );
      return true;
    } catch (error) {
      setActionError(error instanceof Error ? error.message : fallback);
      return false;
    } finally {
      setSavingAction(null);
    }
  };

  const createSong = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = await save<{ song: RecordingSong }>(
      'song',
      '/api/artist/recordings/songs',
      'POST',
      {
        title: songDraft.title,
        description: songDraft.description || null,
        project_id: songDraft.project_id || null,
      },
      t('saveFailed')
    );
    if (!result) return;
    setSongDraft(EMPTY_SONG);
    setActionMessage(t('songAdded'));
    await loadRecordings();
  };

  const updateSongStatus = async (status: RecordingSongStatus) => {
    if (!selectedSong) return;
    const result = await save(
      `song-status-${selectedSong.id}`,
      `/api/artist/recordings/songs/${selectedSong.id}`,
      'PATCH',
      { status },
      t('updateFailed')
    );
    if (result) {
      setActionMessage(t('songUpdated'));
      await loadRecordings();
    }
  };

  const createSession = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedSong) return;
    const result = await save(
      'session',
      '/api/artist/recordings/sessions',
      'POST',
      {
        song_id: selectedSong.id,
        title: sessionDraft.title,
        session_type: sessionDraft.session_type,
        starts_at: localDateTimeToIso(sessionDraft.starts_at),
        ends_at: localDateTimeToIso(sessionDraft.ends_at),
        location: sessionDraft.location || null,
        notes: sessionDraft.notes || null,
      },
      t('saveFailed')
    );
    if (!result) return;
    setSessionDraft(EMPTY_SESSION);
    setActionMessage(t('sessionAdded'));
    await loadRecordings();
  };

  const updateSessionStatus = async (
    session: RecordingSession,
    status: RecordingSessionStatus
  ) => {
    const result = await save(
      `session-status-${session.id}`,
      `/api/artist/recordings/sessions/${session.id}`,
      'PATCH',
      { status },
      t('updateFailed')
    );
    if (result) {
      setActionMessage(t('sessionUpdated'));
      await loadRecordings();
    }
  };

  const createVersion = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedSong) return;
    const result = await save(
      'version',
      '/api/artist/recordings/versions',
      'POST',
      {
        song_id: selectedSong.id,
        session_id: versionDraft.session_id || null,
        label: versionDraft.label,
        notes: versionDraft.notes || null,
      },
      t('saveFailed')
    );
    if (!result) return;
    setVersionDraft(EMPTY_VERSION);
    setActionMessage(t('versionAdded'));
    await loadRecordings();
  };

  const transitionVersion = async (
    version: RecordingVersion,
    action: 'submit' | 'approve' | 'changes_requested'
  ) => {
    const result = await save(
      `version-${version.id}`,
      `/api/artist/recordings/versions/${version.id}`,
      'PATCH',
      {
        action,
        notes:
          action === 'submit' ? null : reviewNotes[version.id]?.trim() || null,
      },
      t('reviewFailed')
    );
    if (result) {
      setReviewNotes((current) => ({ ...current, [version.id]: '' }));
      setActionMessage(
        t(
          action === 'submit'
            ? 'submitted'
            : action === 'approve'
              ? 'approved'
              : 'changesRequested'
        )
      );
      await loadRecordings();
    }
  };

  const updateSongDraft = <K extends keyof SongDraft>(
    key: K,
    value: SongDraft[K]
  ) => setSongDraft((current) => ({ ...current, [key]: value }));
  const updateSessionDraft = <K extends keyof SessionDraft>(
    key: K,
    value: SessionDraft[K]
  ) => setSessionDraft((current) => ({ ...current, [key]: value }));
  const updateVersionDraft = <K extends keyof VersionDraft>(
    key: K,
    value: VersionDraft[K]
  ) => setVersionDraft((current) => ({ ...current, [key]: value }));

  const formatReviewDate = (date: string) =>
    new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(date));

  return (
    <section className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="text-muted-foreground mt-1 max-w-3xl text-sm">
          {t('description')}
        </p>
        {!canManage && canReview && (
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
      {actionMessage && (
        <p role="status" className="text-primary text-sm">
          {actionMessage}
        </p>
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
            onClick={() => void loadRecordings()}
          >
            {t('retry')}
          </Button>
        </div>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(17rem,0.7fr)_minmax(0,1.3fr)]">
          <aside className="space-y-6">
            <section className="border-border bg-card space-y-4 rounded-xl border p-5">
              <h2 className="font-semibold">{t('songs')}</h2>
              {data.songs.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  {t('emptySongsTitle')}. {t('emptySongsDescription')}
                </p>
              ) : (
                <div className="space-y-2">
                  <label className="sr-only" htmlFor="recording-song-select">
                    {t('selectSong')}
                  </label>
                  <select
                    id="recording-song-select"
                    className="border-input bg-background h-10 w-full rounded-md border px-3 text-sm"
                    value={selectedSongId}
                    onChange={(event) => {
                      setSelectedSongId(event.target.value);
                      setActionError(null);
                    }}
                  >
                    {data.songs.map((song) => (
                      <option key={song.id} value={song.id}>
                        {song.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {selectedSong && (
                <div className="border-border space-y-2 border-t pt-4">
                  <p className="text-sm font-medium">{selectedSong.title}</p>
                  {selectedSong.description && (
                    <p className="text-muted-foreground text-sm">
                      {selectedSong.description}
                    </p>
                  )}
                  {selectedSong.project_id && (
                    <p className="text-muted-foreground text-xs">
                      {projectTitles.get(selectedSong.project_id) ??
                        t('project')}
                    </p>
                  )}
                  {canManage && (
                    <select
                      aria-label={t('songStatusLabel')}
                      className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
                      value={selectedSong.status}
                      disabled={
                        savingAction === `song-status-${selectedSong.id}`
                      }
                      onChange={(event) => {
                        const status = RECORDING_SONG_STATUSES.find(
                          (candidate) => candidate === event.target.value
                        );
                        if (status) void updateSongStatus(status);
                      }}
                    >
                      {RECORDING_SONG_STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {t(`songStatusOption.${status}`)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
            </section>

            {canCreateSongs && (
              <section className="border-border bg-card space-y-4 rounded-xl border p-5">
                <h2 className="font-semibold">{t('newSong')}</h2>
                <form className="space-y-3" onSubmit={createSong}>
                  <Input
                    required
                    maxLength={160}
                    aria-label={t('songTitle')}
                    placeholder={t('songTitle')}
                    value={songDraft.title}
                    onChange={(event) =>
                      updateSongDraft('title', event.target.value)
                    }
                  />
                  <textarea
                    className="border-input bg-background min-h-20 w-full rounded-md border px-3 py-2 text-sm"
                    maxLength={5000}
                    aria-label={t('songDescription')}
                    placeholder={t('songDescription')}
                    value={songDraft.description}
                    onChange={(event) =>
                      updateSongDraft('description', event.target.value)
                    }
                  />
                  <select
                    aria-label={t('project')}
                    className="border-input bg-background h-9 w-full rounded-md border px-2 text-sm"
                    value={songDraft.project_id}
                    onChange={(event) =>
                      updateSongDraft('project_id', event.target.value)
                    }
                  >
                    <option value="">{t('noProject')}</option>
                    {data.projects.map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.title}
                      </option>
                    ))}
                  </select>
                  <Button
                    type="submit"
                    disabled={savingAction === 'song'}
                    className="w-full"
                  >
                    {savingAction === 'song' ? (
                      <Loader2
                        className="mr-2 size-4 animate-spin"
                        aria-hidden
                      />
                    ) : (
                      <Plus className="mr-2 size-4" aria-hidden />
                    )}
                    {savingAction === 'song' ? t('saving') : t('createSong')}
                  </Button>
                </form>
              </section>
            )}
          </aside>

          <div className="space-y-6">
            {!selectedSong ? (
              <section className="border-border bg-card rounded-xl border border-dashed px-6 py-12 text-center">
                <Music2
                  className="text-muted-foreground mx-auto size-8"
                  aria-hidden
                />
                <p className="text-muted-foreground mt-3 text-sm">
                  {canManage ? t('emptySongsDescription') : t('noSongSelected')}
                </p>
              </section>
            ) : (
              <>
                <section className="border-border bg-card space-y-4 rounded-xl border p-5">
                  <div>
                    <h2 className="font-semibold">{t('sessions')}</h2>
                    <p className="text-muted-foreground mt-1 text-sm">
                      {selectedSong.title}
                    </p>
                  </div>
                  {canManage && (
                    <form
                      className="grid gap-3 rounded-lg border p-4 md:grid-cols-2"
                      onSubmit={createSession}
                    >
                      <Input
                        required
                        maxLength={160}
                        aria-label={t('sessionTitle')}
                        placeholder={t('sessionTitle')}
                        value={sessionDraft.title}
                        onChange={(event) =>
                          updateSessionDraft('title', event.target.value)
                        }
                      />
                      <select
                        aria-label={t('sessionType')}
                        className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                        value={sessionDraft.session_type}
                        onChange={(event) => {
                          const sessionType = RECORDING_SESSION_TYPES.find(
                            (candidate) => candidate === event.target.value
                          );
                          if (sessionType) {
                            updateSessionDraft('session_type', sessionType);
                          }
                        }}
                      >
                        {RECORDING_SESSION_TYPES.map((sessionType) => (
                          <option key={sessionType} value={sessionType}>
                            {t(`sessionTypeOption.${sessionType}`)}
                          </option>
                        ))}
                      </select>
                      <Input
                        type="datetime-local"
                        aria-label={t('startsAt')}
                        value={sessionDraft.starts_at}
                        onChange={(event) =>
                          updateSessionDraft('starts_at', event.target.value)
                        }
                      />
                      <Input
                        type="datetime-local"
                        aria-label={t('endsAt')}
                        value={sessionDraft.ends_at}
                        onChange={(event) =>
                          updateSessionDraft('ends_at', event.target.value)
                        }
                      />
                      <Input
                        maxLength={200}
                        aria-label={t('location')}
                        placeholder={t('location')}
                        value={sessionDraft.location}
                        onChange={(event) =>
                          updateSessionDraft('location', event.target.value)
                        }
                      />
                      <textarea
                        className="border-input bg-background min-h-16 rounded-md border px-3 py-2 text-sm"
                        maxLength={5000}
                        aria-label={t('sessionNotes')}
                        placeholder={t('sessionNotes')}
                        value={sessionDraft.notes}
                        onChange={(event) =>
                          updateSessionDraft('notes', event.target.value)
                        }
                      />
                      <Button
                        type="submit"
                        disabled={savingAction === 'session'}
                        className="md:col-span-2"
                      >
                        {savingAction === 'session' ? (
                          <Loader2
                            className="mr-2 size-4 animate-spin"
                            aria-hidden
                          />
                        ) : (
                          <Plus className="mr-2 size-4" aria-hidden />
                        )}
                        {savingAction === 'session'
                          ? t('saving')
                          : t('addSession')}
                      </Button>
                    </form>
                  )}
                  {sessions.length === 0 ? (
                    <p className="text-muted-foreground text-sm">
                      {t('noSessions')}
                    </p>
                  ) : (
                    <ul className="divide-border divide-y">
                      {sessions.map((session) => (
                        <li
                          key={session.id}
                          className="flex flex-wrap items-start justify-between gap-3 py-3"
                        >
                          <div className="min-w-0">
                            <p className="font-medium">{session.title}</p>
                            <p className="text-muted-foreground mt-1 text-sm">
                              {t(`sessionTypeOption.${session.session_type}`)} ·{' '}
                              {formatSessionTime(
                                session,
                                locale,
                                t('unscheduled')
                              )}
                            </p>
                            {session.location && (
                              <p className="text-muted-foreground text-sm">
                                {session.location}
                              </p>
                            )}
                            {session.notes && (
                              <p className="text-muted-foreground mt-1 text-sm">
                                {session.notes}
                              </p>
                            )}
                          </div>
                          {canManage ? (
                            <select
                              aria-label={t('sessionStatusLabel', {
                                title: session.title,
                              })}
                              className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                              value={session.status}
                              disabled={
                                savingAction === `session-status-${session.id}`
                              }
                              onChange={(event) => {
                                const status = RECORDING_SESSION_STATUSES.find(
                                  (candidate) =>
                                    candidate === event.target.value
                                );
                                if (status) {
                                  void updateSessionStatus(session, status);
                                }
                              }}
                            >
                              {RECORDING_SESSION_STATUSES.map((status) => (
                                <option key={status} value={status}>
                                  {t(`sessionStatus.${status}`)}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="bg-muted rounded-full px-2 py-1 text-xs">
                              {t(`sessionStatus.${session.status}`)}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="border-border bg-card space-y-4 rounded-xl border p-5">
                  <div>
                    <h2 className="font-semibold">{t('versions')}</h2>
                    <p className="text-muted-foreground mt-1 text-sm">
                      {selectedSong.title}
                    </p>
                  </div>
                  {canManage && (
                    <form
                      className="grid gap-3 rounded-lg border p-4 md:grid-cols-2"
                      onSubmit={createVersion}
                    >
                      <Input
                        required
                        maxLength={120}
                        aria-label={t('versionLabel')}
                        placeholder={t('versionLabelPlaceholder')}
                        value={versionDraft.label}
                        onChange={(event) =>
                          updateVersionDraft('label', event.target.value)
                        }
                      />
                      <select
                        aria-label={t('linkedSession')}
                        className="border-input bg-background h-9 rounded-md border px-2 text-sm"
                        value={versionDraft.session_id}
                        onChange={(event) =>
                          updateVersionDraft('session_id', event.target.value)
                        }
                      >
                        <option value="">{t('noSession')}</option>
                        {sessions.map((session) => (
                          <option key={session.id} value={session.id}>
                            {session.title}
                          </option>
                        ))}
                      </select>
                      <textarea
                        className="border-input bg-background min-h-16 rounded-md border px-3 py-2 text-sm md:col-span-2"
                        maxLength={5000}
                        aria-label={t('versionNotes')}
                        placeholder={t('versionNotes')}
                        value={versionDraft.notes}
                        onChange={(event) =>
                          updateVersionDraft('notes', event.target.value)
                        }
                      />
                      <Button
                        type="submit"
                        disabled={savingAction === 'version'}
                        className="md:col-span-2"
                      >
                        {savingAction === 'version' ? (
                          <Loader2
                            className="mr-2 size-4 animate-spin"
                            aria-hidden
                          />
                        ) : (
                          <Plus className="mr-2 size-4" aria-hidden />
                        )}
                        {savingAction === 'version'
                          ? t('saving')
                          : t('addVersion')}
                      </Button>
                    </form>
                  )}
                  {versions.length === 0 ? (
                    <p className="text-muted-foreground text-sm">
                      {t('noVersions')}
                    </p>
                  ) : (
                    <ul className="space-y-4">
                      {versions.map((version) => {
                        const versionReviews = data.reviews.filter(
                          (review) => review.version_id === version.id
                        );
                        return (
                          <li
                            key={version.id}
                            className="border-border space-y-3 rounded-lg border p-4"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <h3 className="font-medium">{version.label}</h3>
                                {version.notes && (
                                  <p className="text-muted-foreground mt-1 text-sm">
                                    {version.notes}
                                  </p>
                                )}
                                {version.session_id && (
                                  <p className="text-muted-foreground mt-1 text-xs">
                                    {sessions.find(
                                      (session) =>
                                        session.id === version.session_id
                                    )?.title ?? t('linkedSession')}
                                  </p>
                                )}
                              </div>
                              <span className="bg-muted rounded-full px-2 py-1 text-xs">
                                {t(`versionStatus.${version.status}`)}
                              </span>
                            </div>
                            {canManage &&
                              (version.status === 'draft' ||
                                version.status === 'changes_requested') && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={
                                    savingAction === `version-${version.id}`
                                  }
                                  onClick={() =>
                                    void transitionVersion(version, 'submit')
                                  }
                                >
                                  <Send className="mr-2 size-4" aria-hidden />
                                  {t('sendForReview')}
                                </Button>
                              )}
                            {canReview && version.status === 'submitted' && (
                              <div className="space-y-2">
                                <textarea
                                  className="border-input bg-background min-h-16 w-full rounded-md border px-3 py-2 text-sm"
                                  maxLength={3000}
                                  aria-label={t('reviewNotes')}
                                  placeholder={t('reviewNotes')}
                                  value={reviewNotes[version.id] ?? ''}
                                  onChange={(event) =>
                                    setReviewNotes((current) => ({
                                      ...current,
                                      [version.id]: event.target.value,
                                    }))
                                  }
                                />
                                <div className="flex flex-wrap gap-2">
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={
                                      savingAction === `version-${version.id}`
                                    }
                                    onClick={() =>
                                      void transitionVersion(version, 'approve')
                                    }
                                  >
                                    <Check
                                      className="mr-2 size-4"
                                      aria-hidden
                                    />
                                    {t('approve')}
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={
                                      savingAction === `version-${version.id}`
                                    }
                                    onClick={() =>
                                      void transitionVersion(
                                        version,
                                        'changes_requested'
                                      )
                                    }
                                  >
                                    <Undo2
                                      className="mr-2 size-4"
                                      aria-hidden
                                    />
                                    {t('requestChanges')}
                                  </Button>
                                </div>
                              </div>
                            )}
                            {versionReviews.length > 0 && (
                              <div className="border-border border-t pt-3">
                                <h4 className="text-sm font-medium">
                                  {t('reviewHistory')}
                                </h4>
                                <ul className="mt-2 space-y-2">
                                  {versionReviews.map((review) => (
                                    <li
                                      key={review.id}
                                      className="text-muted-foreground text-sm"
                                    >
                                      <p>
                                        {t(`versionStatus.${review.decision}`)}{' '}
                                        ·{' '}
                                        {t('reviewedBy', {
                                          name:
                                            (review.reviewed_by_user_id &&
                                              memberNames.get(
                                                review.reviewed_by_user_id
                                              )) ||
                                            t('workspaceMember'),
                                          date: formatReviewDate(
                                            review.created_at
                                          ),
                                        })}
                                      </p>
                                      {review.notes && (
                                        <p className="mt-1">{review.notes}</p>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {version.status === 'submitted' &&
                              versionReviews.length === 0 && (
                                <p className="text-muted-foreground flex items-center gap-1 text-xs">
                                  <TriangleAlert
                                    className="size-3.5"
                                    aria-hidden
                                  />
                                  {t('noReviewHistory')}
                                </p>
                              )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
