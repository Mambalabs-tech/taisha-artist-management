'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';

/**
 * Chart context shared between an AreaChart/RingChart and its children.
 * Each chart creates its own context so multiple charts on one page
 * don't leak state into each other.
 */
export interface ChartContextValue {
  data: Record<string, unknown>[];
  width: number;
  height: number;
  margin: { top: number; right: number; bottom: number; left: number };
  plotWidth: number;
  plotHeight: number;
  animated: boolean;
  registerSeries: (id: string) => void;
  seriesIds: string[];
}

export const ChartContext = createContext<ChartContextValue | null>(null);

export function useChart() {
  const ctx = useContext(ChartContext);
  if (!ctx) {
    throw new Error('useChart must be used inside a chart component');
  }
  return ctx;
}

export function ChartProvider({
  children,
  value,
}: {
  children: ReactNode;
  value: ChartContextValue;
}) {
  return <ChartContext.Provider value={value}>{children}</ChartContext.Provider>;
}

export function usePlotDimensions({
  width,
  height,
  margin = { top: 20, right: 20, bottom: 30, left: 40 },
}: {
  width: number;
  height: number;
  margin?: { top: number; right: number; bottom: number; left: number };
}) {
  return useMemo(
    () => ({
      width,
      height,
      margin,
      plotWidth: Math.max(0, width - margin.left - margin.right),
      plotHeight: Math.max(0, height - margin.top - margin.bottom),
    }),
    [width, height, margin]
  );
}
