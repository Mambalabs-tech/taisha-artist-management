'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { arc as d3Arc } from 'd3-shape';
import { motion } from 'framer-motion';

import { ChartProvider, useChart } from '@/components/charts/shared/chart-context';
import { cn } from '@/lib/utils';

export interface RingData {
  label: string;
  value: number;
  maxValue: number;
  color?: string;
}

export interface RingChartProps {
  data: RingData[];
  size?: number;
  strokeWidth?: number;
  ringGap?: number;
  baseInnerRadius?: number;
  startAngle?: number;
  endAngle?: number;
  padding?: number;
  hoveredIndex: number | null;
  onHoverChange: (index: number | null) => void;
  className?: string;
  /** Accessible label describing the chart's key insight for screen readers (§10 Charts & Data). */
  ariaLabel?: string;
  children: ReactNode;
}

export function RingChart({
  data,
  size = 320,
  strokeWidth = 12,
  ringGap = 6,
  baseInnerRadius = 60,
  startAngle = -Math.PI / 2,
  endAngle = (3 * Math.PI) / 2,
  padding = 8,
  hoveredIndex,
  onHoverChange,
  className,
  ariaLabel,
  children,
}: RingChartProps) {
  const totalArc = endAngle - startAngle;
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const handler = () => setReducedMotion(mq.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  // Compute each ring's percentage and arc end angle
  const rings = useMemo(
    () =>
      data.map((d, i) => {
        const pct = d.maxValue > 0 ? Math.min(1, Math.max(0, d.value / d.maxValue)) : 0;
        const arcEnd = startAngle + pct * totalArc;
        return { ...d, index: i, pct, arcEnd, color: d.color ?? `var(--chart-${((i % 5) + 1)})` };
      }),
    [data, startAngle, totalArc]
  );

  // Compute ring radii: innermost ring has baseInnerRadius, each subsequent
  // ring is strokeWidth + ringGap further out.
  const ringRadius = useMemo(() => {
    const radii: number[] = [];
    let r = baseInnerRadius;
    for (let i = 0; i < data.length; i++) {
      radii.push(r);
      r += strokeWidth + ringGap;
    }
    return radii;
  }, [data.length, strokeWidth, ringGap, baseInnerRadius]);

  const chartValue = useMemo(
    () => ({
      data: rings as unknown as Record<string, unknown>[],
      width: size,
      height: size,
      margin: { top: 0, right: 0, bottom: 0, left: 0 },
      plotWidth: size,
      plotHeight: size,
      animated: true && !reducedMotion,
      registerSeries: () => {},
      seriesIds: [],
      rings,
      ringRadius,
      strokeWidth,
      ringGap,
      baseInnerRadius,
      startAngle,
      endAngle,
      totalArc,
      hoveredIndex,
      onHoverChange,
      reducedMotion,
      ariaLabel,
    }),
    [
      rings,
      ringRadius,
      size,
      strokeWidth,
      ringGap,
      baseInnerRadius,
      startAngle,
      endAngle,
      totalArc,
      hoveredIndex,
      onHoverChange,
      reducedMotion,
      ariaLabel,
    ]
  );

  return (
    <ChartProvider value={chartValue as any}>
      <div
        className={cn('relative w-full', className)}
        style={{ width: size, height: size, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      >
        <svg width={size} height={size} role="img" aria-label={ariaLabel}>
          {ariaLabel && <title>{ariaLabel}</title>}
          {ariaLabel && (
            <desc>
              Ring chart with {data.length} rings showing progress toward goals.
            </desc>
          )}
          <g transform={`translate(${size / 2},${size / 2})`}>
            {children}
          </g>
        </svg>
      </div>
    </ChartProvider>
  );
}

export interface RingProps {
  index: number;
  color?: string;
  fill?: string;
  animate?: boolean;
  showGlow?: boolean;
  lineCap?: 'round' | 'butt';
  className?: string;
}

export function Ring({
  index,
  color,
  fill,
  animate = true,
  showGlow = true,
  lineCap = 'round',
  className,
}: RingProps) {
  const ctx = useChart() as any;
  const { rings, ringRadius, strokeWidth, startAngle, endAngle, totalArc, hoveredIndex, onHoverChange, reducedMotion } = ctx;
  if (!rings || index >= rings.length) return null;

  const ring = rings[index];
  const r = ringRadius[index];
  const outerR = r + strokeWidth / 2;
  const innerR = r - strokeWidth / 2;

  const ringColor: string = fill ?? color ?? ring.color ?? `var(--chart-${((index % 5) + 1)})`;

  // Background track (faint)
  const trackArc = d3Arc<{ innerRadius: number; outerRadius: number; startAngle: number; endAngle: number }>()({
    innerRadius: innerR,
    outerRadius: outerR,
    startAngle,
    endAngle,
  });

  // Progress arc
  const progressArc = d3Arc<{ innerRadius: number; outerRadius: number; startAngle: number; endAngle: number }>()({
    innerRadius: innerR,
    outerRadius: outerR,
    startAngle,
    endAngle: ring.arcEnd,
  });

  const isHovered = hoveredIndex === index;

  const handleMouseEnter = useCallback(() => onHoverChange(index), [onHoverChange, index]);
  const handleMouseLeave = useCallback(() => onHoverChange(null), [onHoverChange]);

  const opacity = isHovered ? 1 : hoveredIndex !== null ? 0.35 : 1;

  return (
    <g
      className={cn('ring-series', className)}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      style={{ opacity, transition: 'opacity 0.2s ease' }}
    >
      {/* Background track */}
      <path d={trackArc ?? ''} fill="none" stroke="var(--border)" strokeWidth={strokeWidth} strokeLinecap={lineCap as any} opacity={0.25} />

      {/* Progress arc */}
      <motion.path
        d={animate && !reducedMotion ? (progressArc ?? '') : (progressArc ?? '')}
        initial={{ pathLength: 0 }}
        animate={animate && !reducedMotion ? { pathLength: 1 } : { pathLength: 1 }}
        transition={{ duration: 0.8, ease: 'easeOut' }}
        fill="none"
        stroke={ringColor}
        strokeWidth={strokeWidth}
        strokeLinecap={lineCap}
        style={{
          filter: showGlow && isHovered ? `drop-shadow(0 0 8px ${ringColor})` : 'none',
          transition: 'filter 0.2s ease',
        }}
      />
    </g>
  );
}

export interface RingCenterProps {
  defaultLabel?: string;
  formatValue?: (value: number) => string;
  children?: (props: { total: number; average: number }) => ReactNode;
  className?: string;
}

export function RingCenter({
  defaultLabel = 'Total',
  formatValue = (v) => v.toLocaleString(),
  children,
  className,
}: RingCenterProps) {
  const ctx = useChart() as any;
  const { rings, hoveredIndex } = ctx;

  const total = rings.reduce((sum: number, r: { value: number }) => sum + r.value, 0);
  const average = rings.length > 0 ? total / rings.length : 0;
  const hovered = hoveredIndex !== null ? rings[hoveredIndex] : null;

  const label = hovered
    ? `${formatValue(hovered.value)} / ${formatValue(hovered.maxValue)}`
    : `${formatValue(total)}`;
  const subLabel = hovered ? hovered.label : defaultLabel;

  return (
    <g className={cn('ring-center', className)}>
      <text
        x="0"
        y="4"
        textAnchor="middle"
        fill="var(--foreground)"
        fontSize="14"
        fontWeight="600"
        letterSpacing="-0.02em"
      >
        {label}
      </text>
      <text
        x="0"
        y="20"
        textAnchor="middle"
        fill="var(--muted-foreground)"
        fontSize="11"
        fontWeight="500"
      >
        {subLabel}
      </text>
    </g>
  );
}
