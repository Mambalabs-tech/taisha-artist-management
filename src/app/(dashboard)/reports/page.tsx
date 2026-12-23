'use client';

import type { JSX } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/hooks/use-auth';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Clock,
  FileText,
  LayoutGrid,
  Music2,
  Users,
} from 'lucide-react';

type Range = '7d' | '30d' | '90d';

const RANGES: Array<{ value: Range; label: string }> = [
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
];

interface ReportOverview {
  projects: {
    total: number;
    active: number;
    completed: number;
    cancelled: number;
  };
  tasks: {
    total: number;
    open: number;
    completed: number;
    overdue: number;
  };
  recordings: {
    total: number;
    submitted: number;
    approved: number;
    changesRequested: number;
  };
  calendar: {
    total: number;
    scheduled: number;
    cancelled: number;
    today: number;
  };
  notifications: {
    total: number;
    unread: number;
    byType: Record<string, number>;
  };
  generatedAt: string;
}

export default function ReportsPage() {
  const t = useTranslations('Reports');
  const { accountId } = useAuth();
  const [range, setRange] = useState<Range>('30d');
  const [overview, setOverview] = useState<ReportOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accountId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/reports/overview?range=${range}`,
        { headers: { Accept: 'application/json' } },
      );
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload.error || t('loadFailed'));
      }
      const data = await res.json();
      setOverview(data);
    } catch (err) {
      console.error('[reports] load failed:', err);
      setError(
        err instanceof Error ? err.message : t('loadFailed'),
      );
    } finally {
      setLoading(false);
    }
  }, [accountId, range, t]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10">
          <LayoutGrid className="h-5 w-5 animate-spin text-primary" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center text-center py-20">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-red-500/10">
          <LayoutGrid className="h-6 w-6 text-red-500" />
        </div>
        <h2 className="mt-4 text-sm font-medium text-foreground">
          {t('loadFailed')}
        </h2>
        <Button
          onClick={load}
          variant="outline"
          size="sm"
          className="mt-3"
        >
          {t('retry')}
        </Button>
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="flex h-64 items-center justify-center">
        <p className="text-sm text-muted-foreground">{t('noData')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('description')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {RANGES.map((r) => (
            <Button
              key={r.value}
              type="button"
              variant={range === r.value ? 'default' : 'outline'}
              size="sm"
              onClick={() => setRange(r.value)}
            >
              {r.label}
            </Button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title={t('projects')}
          value={overview.projects.total}
          subtitle={t('active', { count: overview.projects.active })}
          icon={<Users className="h-5 w-5" />}
        />
        <StatCard
          title={t('tasks')}
          value={overview.tasks.open}
          subtitle={t('overdue', { count: overview.tasks.overdue })}
          icon={<Clock className="h-5 w-5" />}
        />
        <StatCard
          title={t('recordings')}
          value={overview.recordings.submitted}
          subtitle={t('awaitingReview')}
          icon={<Music2 className="h-5 w-5" />}
        />
        <StatCard
          title={t('calendarEvents')}
          value={overview.calendar.today}
          subtitle={t('today')}
          icon={<FileText className="h-5 w-5" />}
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <DetailCard
          title={t('projects')}
          items={[
            { label: t('active'), value: overview.projects.active },
            { label: t('completed'), value: overview.projects.completed },
            { label: t('cancelled'), value: overview.projects.cancelled },
          ]}
        />
        <DetailCard
          title={t('tasks')}
          items={[
            { label: t('open'), value: overview.tasks.open },
            { label: t('completed'), value: overview.tasks.completed },
            { label: t('overdue'), value: overview.tasks.overdue },
          ]}
        />
        <DetailCard
          title={t('recordings')}
          items={[
            { label: t('submitted'), value: overview.recordings.submitted },
            { label: t('approved'), value: overview.recordings.approved },
            { label: t('changesRequested'), value: overview.recordings.changesRequested },
          ]}
        />
        <DetailCard
          title={t('calendar')}
          items={[
            { label: t('scheduled'), value: overview.calendar.scheduled },
            { label: t('today'), value: overview.calendar.today },
            { label: t('cancelled'), value: overview.calendar.cancelled },
          ]}
        />
        <DetailCard
          title={t('notifications')}
          items={[
            { label: t('total'), value: overview.notifications.total },
            { label: t('unread'), value: overview.notifications.unread },
            {
              label: t('byType'),
              value: Object.values(overview.notifications.byType).reduce(
                (a, b) => a + b,
                0,
              ),
            },
          ]}
        />
      </div>

      {overview.generatedAt && (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>{t('generatedAt', { time: overview.generatedAt })}</span>
        </div>
      )}
    </div>
  );
}

function StatCard({
  title,
  value,
  subtitle,
  icon,
}: {
  title: string;
  value: number;
  subtitle: string;
  icon: JSX.Element;
}) {
  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {title}
        </CardTitle>
        <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
          {icon}
        </div>
      </CardHeader>
      <CardContent>
        <div className="flex items-baseline gap-1">
          <span className="text-2xl font-bold text-foreground">
            {value}
          </span>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>
      </CardContent>
    </Card>
  );
}

function DetailCard({
  title,
  items,
}: {
  title: string;
  items: Array<{ label: string; value: number | string }>;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {items.map((item, i) => (
          <div key={i} className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">{item.label}</span>
            <span className="text-foreground font-medium">{item.value}</span>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
