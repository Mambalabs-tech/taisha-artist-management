'use client';

import { useMemo } from 'react';
import { scaleLinear } from 'd3-scale';
import { useChart } from '@/components/charts/shared/chart-context';
import { cn } from '@/lib/utils';

export interface GridProps {
  horizontal?: boolean;
  vertical?: boolean;
  numTicksRows?: number;
  numTicksColumns?: number;
  stroke?: string;
  strokeDasharray?: string;
  className?: string;
}

export function Grid({
  horizontal = true,
  vertical = false,
  numTicksRows = 5,
  numTicksColumns = 10,
  stroke = 'var(--chart-grid)',
  strokeDasharray = '4,4',
  className,
}: GridProps) {
  const ctx = useChart() as any;
  const { scales, plotHeight, plotWidth, data, xDataKey = 'date' } = ctx;
  if (!scales) return null;

  const { yScale, xScale } = scales;

  const yTicks = useMemo(() => {
    const yDomain = yScale.domain();
    const step = (yDomain[1] - yDomain[0]) / (numTicksRows - 1);
    return Array.from({ length: numTicksRows }, (_, i) => yDomain[0] + step * i);
  }, [yScale, numTicksRows]);

  const xTicks = useMemo(() => {
    const xDomain = xScale.domain();
    const step = (xDomain[1].getTime() - xDomain[0].getTime()) / (numTicksColumns - 1);
    return Array.from({ length: numTicksColumns }, (_, i) => new Date(xDomain[0].getTime() + step * i));
  }, [xScale, numTicksColumns]);

  return (
    <g className={cn('chart-grid', className)} stroke={stroke} strokeDasharray={strokeDasharray} strokeWidth={1} fill="none" opacity={0.5}>
      {horizontal && yTicks.map((y, i) => {
        const yPos = yScale(y);
        return (
          <line key={`y-${i}`} x1="0" y1={yPos} x2={plotWidth} y2={yPos} />
        );
      })}
      {vertical && xTicks.map((x, i) => {
        const xPos = xScale(x);
        return (
          <line key={`x-${i}`} x1={xPos} y1="0" x2={xPos} y2={plotHeight} />
        );
      })}
    </g>
  );
}
