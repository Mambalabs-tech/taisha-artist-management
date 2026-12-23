'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Copy, Loader2, Plus, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface ProjectShare {
  id: string;
  label: string;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
}

export function ProjectShareManager({ projectId }: { projectId: string }) {
  const t = useTranslations('Projects.shares');
  const [shares, setShares] = useState<ProjectShare[]>([]);
  const [label, setLabel] = useState('');
  const [inviteUrl, setInviteUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadShares = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/artist/projects/${projectId}/shares`, {
        cache: 'no-store',
      });
      const result = (await response.json().catch(() => null)) as {
        shares?: ProjectShare[];
        error?: string;
      } | null;
      if (!response.ok || !result || !Array.isArray(result.shares)) {
        throw new Error(result?.error || t('api.loadFailed'));
      }
      setShares(result.shares);
    } catch (loadError) {
      console.error('[project shares] load failed:', loadError);
      setError(
        loadError instanceof Error ? loadError.message : t('api.loadFailed')
      );
    } finally {
      setLoading(false);
    }
  }, [projectId, t]);

  useEffect(() => {
    void loadShares();
  }, [loadShares]);

  const createShare = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/artist/projects/${projectId}/shares`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label }),
      });
      const result = (await response.json().catch(() => null)) as {
        share?: ProjectShare;
        invitePath?: string;
        error?: string;
      } | null;
      if (!response.ok || !result?.share || !result.invitePath) {
        throw new Error(result?.error || t('api.createFailed'));
      }
      setShares((current) => [result.share!, ...current]);
      setInviteUrl(`${window.location.origin}${result.invitePath}`);
      setLabel('');
    } catch (createError) {
      setError(
        createError instanceof Error
          ? createError.message
          : t('api.createFailed')
      );
    } finally {
      setSaving(false);
    }
  };

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
    } catch (copyError) {
      console.error('[project shares] copy failed:', copyError);
      setError(t('copyFailed'));
    }
  };

  const revokeShare = async (share: ProjectShare) => {
    setPendingId(share.id);
    setError(null);
    try {
      const response = await fetch(
        `/api/artist/projects/${projectId}/shares/${share.id}`,
        { method: 'DELETE' }
      );
      const result = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!response.ok) {
        throw new Error(result?.error || t('api.revokeFailed'));
      }
      setShares((current) =>
        current.map((item) =>
          item.id === share.id
            ? { ...item, revoked_at: new Date().toISOString() }
            : item
        )
      );
    } catch (revokeError) {
      setError(
        revokeError instanceof Error
          ? revokeError.message
          : t('api.revokeFailed')
      );
    } finally {
      setPendingId(null);
    }
  };

  return (
    <section className="border-border bg-card space-y-4 rounded-xl border p-5">
      <div>
        <h2 className="font-semibold">{t('title')}</h2>
        <p className="text-muted-foreground mt-1 text-sm">{t('description')}</p>
      </div>

      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}

      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={createShare}>
        <Input
          required
          maxLength={80}
          aria-label={t('label')}
          placeholder={t('labelPlaceholder')}
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
        <Button type="submit" disabled={saving}>
          {saving ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : (
            <Plus className="size-4" aria-hidden />
          )}
          {saving ? t('creating') : t('createLink')}
        </Button>
      </form>

      {inviteUrl && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            readOnly
            aria-label={t('newLink')}
            value={inviteUrl}
            onFocus={(event) => event.currentTarget.select()}
          />
          <Button type="button" variant="outline" onClick={copyInvite}>
            <Copy className="size-4" aria-hidden />
            {t('copy')}
          </Button>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-4" role="status">
          <Loader2 className="size-5 animate-spin" aria-hidden />
        </div>
      ) : shares.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t('empty')}</p>
      ) : (
        <ul className="divide-border divide-y">
          {shares.map((share) => {
            const status = share.revoked_at
              ? 'revoked'
              : share.accepted_at
                ? 'accepted'
                : new Date(share.expires_at).getTime() <= Date.now()
                  ? 'expired'
                  : 'pending';
            const active = status === 'accepted' || status === 'pending';
            return (
              <li
                key={share.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div>
                  <p className="font-medium">{share.label}</p>
                  <p className="text-muted-foreground text-xs">
                    {t(`status.${status}`)} ·{' '}
                    {t('created', {
                      date: new Date(share.created_at).toLocaleDateString(),
                    })}
                  </p>
                </div>
                {active && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pendingId === share.id}
                    onClick={() => void revokeShare(share)}
                  >
                    {pendingId === share.id ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden />
                    ) : (
                      <X className="size-4" aria-hidden />
                    )}
                    {t('revoke')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
