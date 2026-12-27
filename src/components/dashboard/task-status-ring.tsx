'use client';

import { useState, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import {
  RingChart,
  Ring,
  RingCenter,
} from '@/components/charts/ring-chart';
import {
  Legend,
  LegendItemComponent,
  LegendMarker,
  LegendLabel,
  LegendValue,
  LegendProgress,
} from '@/components/charts/legend';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface TaskStatusRingProps {
  completed: number;
  pending: number;
  overdue: number;
  className?: string;
}

export function TaskStatusRing({
  completed,
  pending,
  overdue,
  className,
}: TaskStatusRingProps) {
  const t = useTranslations('Dashboard.overview.tasks');

  const total = completed + pending + overdue;
  const data = useMemo(
    () => [
      {
        label: t('completed') ?? 'Completed',
        value: completed,
        maxValue: total,
        color: 'var(--chart-1)',
      },
      {
        label: t('pending') ?? 'Pending',
        value: pending,
        maxValue: total,
        color: 'var(--chart-2)',
      },
      {
        label: t('overdue') ?? 'Overdue',
        value: overdue,
        maxValue: total,
        color: 'var(--chart-5)',
      },
    ],
    [completed, pending, overdue, total, t]
  );

  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  return (
    <Card className={cn('h-full', className)}>
      <CardHeader>
        <CardTitle>{t('title') ?? 'Task Status'}</CardTitle>
        <CardDescription>{t('description') ?? 'Task completion breakdown'}</CardDescription>
      </CardHeader>
      <CardContent className="h-[300px] flex-1 flex items-center justify-center">
        <div className="flex items-center gap-8">
          <RingChart
            data={data}
            size={240}
            strokeWidth={14}
            ringGap={8}
            hoveredIndex={hoveredIndex}
            onHoverChange={setHoveredIndex}
          >
            {data.map((item, index) => (
              <Ring key={item.label} index={index} />
            ))}
            <RingCenter defaultLabel="Tasks" />
          </RingChart>
          <Legend
            items={data}
            hoveredIndex={hoveredIndex}
            onHoverChange={setHoveredIndex}
            title={t('legendTitle') ?? 'Task Status'}
          >
            <LegendItemComponent className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3">
              <LegendMarker />
              <LegendLabel />
              <LegendValue showPercentage />
              <div className="col-span-full">
                <LegendProgress />
              </div>
            </LegendItemComponent>
          </Legend>
        </div>
      </CardContent>
    </Card>
  );
}
