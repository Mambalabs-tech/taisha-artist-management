'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { CheckCircle, Loader2, UsersRound } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { createClient } from '@/lib/supabase/client';

interface SharePeek {
  ok: boolean;
  reason?: 'not_found' | 'used' | 'revoked' | 'expired' | 'server_error';
  project_title?: string;
  label?: string;
  expires_at?: string;
  error?: string;
}

export default function ProjectCollaborationPage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const t = useTranslations('ProjectCollaboration');
  const [peek, setPeek] = useState<SharePeek | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([
      fetch(`/api/artist/project-collaborations/${encodeURIComponent(token)}`, {
        cache: 'no-store',
      }),
      createClient().auth.getUser(),
    ])
      .then(async ([response, auth]) => {
        const result = (await response
          .json()
          .catch(() => null)) as SharePeek | null;
        if (!active) return;
        setPeek(result ?? { ok: false, reason: 'server_error' });
        setUserId(auth.data.user?.id ?? null);
      })
      .catch((loadError: unknown) => {
        console.error('[project collaboration] load failed:', loadError);
        if (!active) return;
        setPeek({ ok: false, reason: 'server_error' });
        setUserId(null);
      });

    return () => {
      active = false;
    };
  }, [token]);

  const acceptShare = async () => {
    setAccepting(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/artist/project-collaborations/${encodeURIComponent(token)}`,
        { method: 'POST' }
      );
      const result = (await response.json().catch(() => null)) as {
        projectId?: string;
        error?: string;
      } | null;
      if (!response.ok || !result?.projectId) {
        setError(result?.error || t('acceptFailed'));
        setAccepting(false);
        return;
      }
      router.push(`/projects/${result.projectId}`);
    } catch (acceptError) {
      console.error('[project collaboration] accept failed:', acceptError);
      setError(t('serverUnreachable'));
      setAccepting(false);
    }
  };

  if (!peek || (userId === null && peek === null)) {
    return (
      <Card className="mx-auto mt-16 w-full max-w-lg">
        <CardContent className="flex items-center justify-center gap-3 py-12">
          <Loader2 className="size-5 animate-spin" aria-hidden />
          <p className="text-muted-foreground text-sm">{t('verifying')}</p>
        </CardContent>
      </Card>
    );
  }

  if (!peek.ok) {
    const reason = peek.reason ?? 'server_error';
    return (
      <Card className="mx-auto mt-16 w-full max-w-lg">
        <CardHeader>
          <CardTitle>{t(`failure.${reason}`)}</CardTitle>
          <CardDescription>{t('failureDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/login">
            <Button variant="outline" className="w-full">
              {t('signIn')}
            </Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  const tokenParam = encodeURIComponent(token);
  return (
    <Card className="mx-auto mt-16 w-full max-w-lg">
      <CardHeader className="items-center text-center">
        <div className="bg-primary/10 mb-2 flex size-12 items-center justify-center rounded-xl">
          <UsersRound className="text-primary size-6" aria-hidden />
        </div>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>
          {t('invitedTo', { project: peek.project_title ?? '' })}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-muted-foreground text-sm">{t('viewOnly')}</p>
        {error && (
          <p className="text-destructive text-sm" role="alert">
            {error}
          </p>
        )}
        {userId ? (
          <Button
            className="w-full"
            disabled={accepting}
            onClick={() => void acceptShare()}
          >
            {accepting ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <CheckCircle className="size-4" aria-hidden />
            )}
            {accepting ? t('accepting') : t('accept')}
          </Button>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            <Link href={`/signup?collaborate=${tokenParam}`}>
              <Button className="w-full">{t('createAccount')}</Button>
            </Link>
            <Link href={`/login?collaborate=${tokenParam}`}>
              <Button variant="outline" className="w-full">
                {t('signIn')}
              </Button>
            </Link>
          </div>
        )}
        {peek.expires_at && (
          <p className="text-muted-foreground text-center text-xs">
            {t('expires', {
              date: new Date(peek.expires_at).toLocaleDateString(),
            })}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
