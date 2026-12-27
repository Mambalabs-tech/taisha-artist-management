'use client';

import * as React from 'react';
import {
  createContext,
  useContext,
  useMemo,
  useCallback,
  type ReactNode,
} from 'react';
import { cn } from '@/lib/utils';

export interface LegendItemData {
  label: string;
  value: number;
  maxValue?: number;
  color: string;
}

interface LegendContextValue {
  items: LegendItemData[];
  hoveredIndex: number | null;
  onHoverChange: (index: number | null) => void;
}

export const LegendContext = createContext<LegendContextValue | null>(null);

export function useLegend() {
  const ctx = useContext(LegendContext);
  if (!ctx) {
    throw new Error('useLegend must be used inside a Legend component');
  }
  return ctx;
}

export interface LegendProps {
  items: LegendItemData[];
  hoveredIndex: number | null;
  onHoverChange: (index: number | null) => void;
  title?: string;
  className?: string;
  children: ReactNode;
}

export function Legend({
  items,
  hoveredIndex,
  onHoverChange,
  title,
  className,
  children,
}: LegendProps) {
  const ctx = useMemo<LegendContextValue>(() => ({ items, hoveredIndex, onHoverChange }), [items, hoveredIndex, onHoverChange]);

  return (
    <LegendContext.Provider value={ctx}>
      <div className={cn('flex flex-col gap-2', className)}>
        {title && (
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        )}
        <div className="flex flex-col gap-1.5">
          {React.Children.map(children, (child) => {
            if (!React.isValidElement(child)) return child;
            return React.cloneElement(child as any, { items, hoveredIndex, onHoverChange });
          })}
        </div>
      </div>
    </LegendContext.Provider>
  );
}

export interface LegendItemProps {
  index?: number;
  className?: string;
  children: ReactNode;
}

export function LegendItem({ index = 0, className, children }: LegendItemProps) {
  const { items, hoveredIndex, onHoverChange } = useLegend();
  const item = items[index];
  if (!item) return <div className={cn('flex items-center gap-2', className)}>{children}</div>;

  const isHovered = hoveredIndex === index;
  const opacity = hoveredIndex !== null && hoveredIndex !== index ? 0.4 : 1;

  return (
    <div
      onMouseEnter={() => onHoverChange(index)}
      onMouseLeave={() => onHoverChange(null)}
      style={{ opacity, transition: 'opacity 0.2s ease' }}
      className={cn('flex items-center gap-2 px-1 py-0.5 rounded-lg cursor-pointer transition-opacity duration-200 hover:bg-muted/40', className)}
    >
      {children}
    </div>
  );
}

export interface LegendMarkerProps {
  color?: string;
  className?: string;
}

export function LegendMarker({ color, className }: LegendMarkerProps) {
  const { items } = useLegend();
  const resolvedColor = color ?? 'var(--chart-1)';
  return (
    <span
      className={cn('shrink-0 w-3 h-3 rounded-full border border-border/60', className)}
      style={{ backgroundColor: resolvedColor }}
    />
  );
}

export interface LegendLabelProps {
  className?: string;
}

export function LegendLabel({ className }: LegendLabelProps) {
  return <span className={cn('text-sm text-foreground', className)} />;
}

export interface LegendValueProps {
  showPercentage?: boolean;
  className?: string;
}

export function LegendValue({ showPercentage = false, className }: LegendValueProps) {
  return (
    <span className={cn('text-sm tabular-nums text-foreground font-medium', className)} />
  );
}

export interface LegendProgressProps {
  className?: string;
}

export function LegendProgress({ className }: LegendProgressProps) {
  return (
    <div className={cn('h-1.5 w-full rounded-full bg-muted overflow-hidden', className)} />
  );
}
