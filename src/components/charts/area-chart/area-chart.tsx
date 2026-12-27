'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { scaleLinear, scaleTime } from 'd3-scale';
import { extent, max } from 'd3-array';
import { curveMonotoneX, line, area } from 'd3-shape';

import { ChartProvider, useChart } from '@/components/charts/shared/chart-context';
import { cn } from '@/lib/utils';
import { motion } from 'framer-motion';

export interface AreaChartProps {
  data: Record<string, unknown>[];
  xDataKey?: string;
  margin?: { top: number; right: number; bottom: number; left: number };
  animationDuration?: number;
  stacked?: boolean;
  stackOffset?: 'none' | 'expand';
  aspectRatio?: string;
  className?: string;
  style?: React.CSSProperties;
  /** Accessible label describing the chart's key insight for screen readers (§10 Charts & Data). */
  ariaLabel?: string;
  children: ReactNode;
}

interface ChartScales {
  xScale: ReturnType<typeof scaleTime>;
  yScale: ReturnType<typeof scaleLinear>;
  plotWidth: number;
  plotHeight: number;
}

export function AreaChart({
  data,
  xDataKey = 'date',
  margin = { top: 20, right: 20, bottom: 30, left: 40 },
  animationDuration = 1100,
  stacked = false,
  stackOffset = 'none',
  aspectRatio = '2 / 1',
  className,
  style,
  ariaLabel,
  children,
}: AreaChartProps) {
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const [hoverX, setHoverX] = useState<number | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const handler = () => setReducedMotion(mq.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  // Measure container dimensions on mount and resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const rect = el.getBoundingClientRect();
      setWidth(rect.width);
      setHeight(rect.height);
    });
    ro.observe(el);
    setWidth(el.getBoundingClientRect().width);
    setHeight(el.getBoundingClientRect().height);
    return () => ro.disconnect();
  }, []);

  // Compute scales purely (no setState during render)
  const chartScales = useMemo<ChartScales | null>(() => {
    if (!data.length || width <= 0 || height <= 0) return null;
    const plotWidth = Math.max(0, width - margin.left - margin.right);
    const plotHeight = Math.max(0, height - margin.top - margin.bottom);

    const xValues = data.map((d) => new Date(String(d[xDataKey])));
    const xScale = scaleTime()
      .domain(extent(xValues) as [Date, Date])
      .range([0, plotWidth]);

    const dataKeys = Object.keys(data[0] ?? {}).filter((k) => k !== xDataKey);
    const allValues = dataKeys.flatMap((k) =>
      data.map((d) => Number(d[k])).filter((v) => !Number.isNaN(v))
    );
    const yMax = allValues.length ? max(allValues) ?? 0 : 0;

    const yScale = scaleLinear()
      .domain([0, yMax > 0 ? yMax : 1])
      .range([plotHeight, 0])
      .nice();

    return { xScale, yScale, plotWidth, plotHeight };
  }, [data, xDataKey, width, height, margin]);

  const chartValue = useMemo(() => ({
    data,
    width,
    height,
    margin,
    plotWidth: chartScales?.plotWidth ?? 0,
    plotHeight: chartScales?.plotHeight ?? 0,
    animated: true && !reducedMotion,
    registerSeries: () => {},
    seriesIds: [],
    scales: chartScales,
    xDataKey,
    setHoverX,
    hoverX,
    reducedMotion,
  }), [data, width, height, margin, chartScales, xDataKey, setHoverX, hoverX, reducedMotion]);

  const handleMouseMove = useCallback(
    (ev: React.MouseEvent<HTMLDivElement>) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const x = ev.clientX - rect.left;
      setHoverX(Math.max(0, Math.min(chartScales?.plotWidth ?? 0, x)));
    },
    [containerRef, chartScales?.plotWidth]
  );

  const handleMouseLeave = useCallback(() => setHoverX(null), []);

  return (
    <ChartProvider value={chartValue as any}>
      <div
        ref={containerRef}
        className={cn('relative w-full', className)}
        style={{ ...style, aspectRatio }}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
      >
        {chartScales && (
          <svg
            className="block w-full h-full"
            width={width}
            height={height}
            role="img"
            aria-label={ariaLabel}
            aria-describedby={ariaLabel ? `area-chart-desc-${xDataKey}` : undefined}
          >
            {ariaLabel && (
              <title id={`area-chart-title-${xDataKey}`}>{ariaLabel}</title>
            )}
            {ariaLabel && (
              <desc id={`area-chart-desc-${xDataKey}`}>
                Area chart showing {data.length} data points over time.
              </desc>
            )}
            <g transform={`translate(${margin.left},${margin.top})`}>
              {children}
            </g>
          </svg>
        )}
      </div>
    </ChartProvider>
  );
}

export interface AreaProps {
  dataKey: string;
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  strokeWidth?: number;
  curve?: 'monotoneX' | 'linear';
  animate?: boolean;
  showLine?: boolean;
  fadeEdges?: boolean | 'left' | 'right' | { left?: number; right?: number };
  fadeBottom?: number;
  className?: string;
}

export function Area({
  dataKey,
  fill = 'var(--chart-1)',
  fillOpacity = 0.25,
  stroke,
  strokeWidth = 2,
  curve = 'monotoneX',
  animate = true,
  showLine = true,
  fadeEdges = false,
  fadeBottom,
  className,
}: AreaProps) {
  const ctx = useChart() as any;
  const { data, xDataKey = 'date', scales, setHoverX, hoverX, reducedMotion } = ctx;
  if (!scales) return null;

  const { xScale, yScale, plotWidth, plotHeight } = scales;

  const areaGenerator = area<{ x: Date; y: number }>()
    .x((d: { x: Date; y: number }) => xScale(d.x)!)
    .y0(yScale(0))
    .y1((d: { x: Date; y: number }) => yScale(d.y))
    .curve(curveMonotoneX);

  const points = data
    .map((d: Record<string, unknown>) => ({
      x: new Date(String(d[xDataKey])),
      y: Number(d[dataKey]),
    }))
    .filter((p: { x: Date; y: number }) => !Number.isNaN(p.y));

  const pathD = areaGenerator(points) ?? '';

  const lineGenerator = line<{ x: Date; y: number }>()
    .x((d: { x: Date; y: number }) => xScale(d.x)!)
    .y((d: { x: Date; y: number }) => yScale(d.y))
    .curve(curveMonotoneX);

  const lineD = lineGenerator(points) ?? '';

  const fadeLeft =
    typeof fadeEdges === 'object'
      ? (fadeEdges.left ?? 0)
      : fadeEdges === true || fadeEdges === 'left'
        ? 15
        : 0;
  const fadeRight =
    typeof fadeEdges === 'object'
      ? (fadeEdges.right ?? 0)
      : fadeEdges === true || fadeEdges === 'right'
        ? 15
        : 0;

  return (
    <g className={cn('area-series', className)}>
      <defs>
        <linearGradient
          id={`area-gradient-${dataKey}`}
          x1="0" y1="0" x2="0" y2="1"
        >
          <stop offset="0%" stopColor={fill} stopOpacity={fillOpacity} />
          <stop offset="100%" stopColor={fill} stopOpacity="0" />
        </linearGradient>
        {(fadeLeft > 0 || fadeRight > 0) && (
          <mask id={`area-fade-${dataKey}`}>
            <rect x="0" y="0" width={plotWidth} height={plotHeight} fill="white" />
            {fadeLeft > 0 && (
              <rect
                x="0" y="0"
                width={(Math.min(fadeLeft, 50) / 100) * plotWidth}
                height={plotHeight}
                fill="black"
              />
            )}
            {fadeRight > 0 && (
              <rect
                x={plotWidth - (Math.min(fadeRight, 50) / 100) * plotWidth}
                y="0"
                width={(Math.min(fadeRight, 50) / 100) * plotWidth}
                height={plotHeight}
                fill="black"
              />
            )}
          </mask>
        )}
      </defs>

      <path
        d={pathD}
        fill={(fadeLeft > 0 || fadeRight > 0) ? `url(#area-fade-${dataKey})` : `url(#area-gradient-${dataKey})`}
        className="fill-current"
      />

      {showLine && (
        <motion.path
          initial={{ pathLength: 0 }}
          animate={{ pathLength: animate && !reducedMotion ? 1 : 1 }}
          transition={{ duration: 0.8, ease: 'easeOut' }}
          d={lineD}
          fill="none"
          stroke={stroke ?? fill}
          strokeWidth={strokeWidth}
          className="stroke-current"
        />
      )}
    </g>
  );
}
