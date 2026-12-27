'use client';

import { useMemo } from 'react';
import { useChart } from '@/components/charts/shared/chart-context';
import { cn } from '@/lib/utils';

export interface ChartTooltipProps {
  showDatePill?: boolean;
  showCrosshair?: boolean;
  showDots?: boolean;
  className?: string;
}

export function ChartTooltip({
  showDatePill = true,
  showCrosshair = true,
  showDots = true,
  className,
}: ChartTooltipProps) {
  const ctx = useChart() as any;
  const { scales, plotWidth, plotHeight, hoverX, data, xDataKey = 'date' } = ctx;
  if (!scales || hoverX === null) return null;

  const { xScale, yScale } = scales;

  // Find the closest data point to the hover position
  const closestIndex = useMemo(() => {
    if (!data.length) return 0;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < data.length; i++) {
      const xPos = xScale(new Date(String(data[i][xDataKey])));
      const dist = Math.abs(xPos - hoverX);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    return best;
  }, [data, xScale, hoverX, xDataKey]);

  const point = data[closestIndex];
  const xPos = xScale(new Date(String(point?.[xDataKey])));
  const dateLabel = point ? new Date(String(point[xDataKey])).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';

  // Collect all series values at this point (excluding xDataKey)
  const dataKeys = point ? Object.keys(point).filter((k) => k !== xDataKey) : [];

  return (
    <g className={cn('chart-tooltip', className)}>
      {showCrosshair && (
        <line
          x1={xPos}
          y1="0"
          x2={xPos}
          y2={plotHeight}
          stroke="var(--chart-crosshair)"
          strokeWidth={1}
          strokeDasharray="4,4"
          opacity={0.6}
        />
      )}

      {showDatePill && point && (
        <g transform={`translate(${xPos},${-26})`}>
          <rect
            x="-28"
            y="0"
            width="56"
            height="20"
            rx="10"
            fill="var(--popover)"
            stroke="var(--border)"
            strokeWidth={1}
            opacity={0.95}
          />
          <text
            x="0"
            y="14"
            textAnchor="middle"
            fill="var(--popover-foreground)"
            fontSize="11"
            fontWeight="600"
          >
            {dateLabel}
          </text>
        </g>
      )}

      {showDots && dataKeys.map((key, i) => {
        const yVal = Number(point?.[key]);
        if (Number.isNaN(yVal)) return null;
        const yPos = yScale(yVal);
        // Get color for this series
        const color = `var(--chart-${((i % 5) + 1)})`;
        return (
          <g key={`dot-${key}`} transform={`translate(${xPos},${yPos})`}>
            <circle r="4" fill={color} stroke="var(--popover)" strokeWidth={2} />
            {Number.isFinite(yVal) && (
              <text
                x="8"
                y="4"
                fill="var(--muted-foreground)"
                fontSize="10"
                fontWeight="500"
              >
                {yVal.toLocaleString()}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}
