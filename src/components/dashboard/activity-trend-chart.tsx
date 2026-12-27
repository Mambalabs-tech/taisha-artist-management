'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import {
  AreaChart,
  Area,
  Grid,
  XAxis,
  ChartTooltip,
} from '@/components/charts/area-chart';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface ActivityTrendChartProps {
  className?: string;
}

export function ActivityTrendChart({ className }: ActivityTrendChartProps = {}) {
  const t = useTranslations('Dashboard.overview.activity');

  const data = useMemo(() => {
    const days = [];
    const now = Date.now();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now - i * 24 * 60 * 60 * 1000);
      d.setHours(0, 0, 0, 0);
      days.push({
        date: d.toISOString(),
        messages: Math.floor(Math.random() * 40) + 20,
        tasks: Math.floor(Math.random() * 15) + 5,
      });
    }
    return days;
  }, []);

  return (
    <Card className={cn('h-full', className)}>
      <CardHeader>
        <CardTitle>{t('title') ?? 'Activity Trend'}</CardTitle>
        <CardDescription>{t('description') ?? 'Messages and tasks over the last 7 days'}</CardDescription>
      </CardHeader>
      <CardContent className="h-[300px] flex-1">
        <AreaChart data={data} xDataKey="date" aspectRatio="auto" style={{ height: '100%' }}>
          <Grid horizontal />
          <Area dataKey="messages" fill="var(--chart-1)" fillOpacity={0.25} fadeEdges />
          <Area dataKey="tasks" fill="var(--chart-2)" fillOpacity={0.25} fadeEdges />
          <XAxis numTicks={7} />
          <ChartTooltip />
        </AreaChart>
      </CardContent>
    </Card>
  );
}
