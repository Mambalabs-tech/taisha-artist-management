'use client';

import { useMemo } from 'react';
import { useChart } from '@/components/charts/shared/chart-context';
import { cn } from '@/lib/utils';

export interface XAxisProps {
  numTicks?: number;
  tickMode?: 'data' | 'domain';
  labels?: string[];
  className?: string;
  tickFormat?: (date: Date) => string;
}

export function XAxis({
  numTicks = 5,
  tickMode = 'domain',
  labels,
  className,
  tickFormat,
}: XAxisProps) {
  const ctx = useChart() as any;
  const { scales, plotWidth, plotHeight, data, xDataKey = 'date' } = ctx;
  if (!scales) return null;

  const { xScale } = scales;

  const ticks = useMemo(() => {
    if (tickMode === 'data' && labels) {
      return data.map((_row: Record<string, unknown>, i: number) => ({
        index: i,
        label: labels[i] ?? String(i),
        value: new Date(String(_row[xDataKey])),
      }));
    }
    const xDomain = xScale.domain();
    const step = (xDomain[1].getTime() - xDomain[0].getTime()) / (numTicks - 1);
    return Array.from({ length: numTicks }, (_, i: number) => {
      const date = new Date(xDomain[0].getTime() + step * i);
      return {
        index: i,
        label: tickFormat ? tickFormat(date) : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        value: date,
      };
    });
  }, [xScale, numTicks, tickMode, labels, data, xDataKey, tickFormat]);

  return (
    <g className={cn('chart-x-axis', className)} transform={`translate(0,${plotHeight})`}>
      {ticks.map((t: { index: number; label: string; value: Date }) => {
        const xPos = xScale(t.value);
        return (
          <g key={`x-tick-${t.index}`} transform={`translate(${xPos},0)`}>
            <line x1="0" y1="0" x2="0" y2={6} stroke="var(--muted-foreground)" strokeWidth={1} opacity={0.6} />
            <text
              x="0"
              y={20}
              textAnchor="middle"
              fill="var(--muted-foreground)"
              fontSize="11"
              fillOpacity={0.7}
            >
              {t.label}
            </text>
          </g>
        );
      })}
    </g>
  );
}
