import React from 'react';
import { cn } from '../../lib/utils';

export interface ChartTooltipPayloadItem {
  name?: string;
  dataKey?: string | number;
  value?: number | string;
  color?: string;
  payload?: Record<string, unknown>;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: ChartTooltipPayloadItem[];
  label?: string | number;
  isDark: boolean;
  labelFormatter?: (label: string | number | undefined, payload: ChartTooltipPayloadItem[]) => string;
  valueSuffix?: string;
  showTotal?: boolean;
}

export function ChartTooltip({
  active,
  payload,
  label,
  isDark,
  labelFormatter,
  valueSuffix = '',
  showTotal = false,
}: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  const formattedLabel = labelFormatter ? labelFormatter(label, payload) : label;
  const numericTotal = showTotal
    ? payload.reduce((sum, entry) => sum + (typeof entry.value === 'number' ? entry.value : 0), 0)
    : 0;

  return (
    <div
      className={cn(
        'min-w-[148px] rounded-lg border px-3 py-2 text-xs shadow-lg backdrop-blur-sm pointer-events-none',
        isDark
          ? 'bg-[#0D1017]/95 border-[#232838] text-slate-100'
          : 'bg-white/95 border-slate-200 text-slate-900'
      )}
    >
      {formattedLabel !== undefined && formattedLabel !== '' && (
        <div
          className={cn(
            'mb-1.5 border-b pb-1 font-display text-[11px] font-semibold tracking-tight',
            isDark ? 'border-[#232838] text-slate-200' : 'border-slate-100 text-slate-800'
          )}
        >
          {formattedLabel}
        </div>
      )}
      <div className="space-y-1">
        {payload.map((entry, idx) => {
          const itemColor =
            (typeof entry.payload?.color === 'string' ? entry.payload.color : undefined) ||
            entry.color ||
            '#6366F1';
          const displayName = entry.name || String(entry.dataKey || 'Value');
          return (
            <div key={`${displayName}-${idx}`} className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: itemColor }}
                />
                <span className="truncate">{displayName}</span>
              </span>
              <span
                className={cn(
                  'font-mono text-[11px] font-semibold tabular-nums',
                  isDark ? 'text-slate-100' : 'text-slate-900'
                )}
              >
                {entry.value}
                {valueSuffix}
              </span>
            </div>
          );
        })}
        {showTotal && payload.length > 1 && (
          <div
            className={cn(
              'mt-1 flex items-center justify-between gap-4 border-t pt-1',
              isDark ? 'border-[#232838]' : 'border-slate-100'
            )}
          >
            <span className="text-[11px] text-slate-400">Total</span>
            <span
              className={cn(
                'font-mono text-[11px] font-semibold tabular-nums',
                isDark ? 'text-slate-100' : 'text-slate-900'
              )}
            >
              {numericTotal}
              {valueSuffix}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export function getBarHoverCursor(isDark: boolean) {
  return {
    fill: isDark ? 'rgba(99, 102, 241, 0.08)' : 'rgba(79, 70, 229, 0.06)',
    radius: 6,
  };
}

export function getAreaHoverCursor(isDark: boolean) {
  return {
    stroke: isDark ? 'rgba(129, 140, 248, 0.55)' : 'rgba(79, 70, 229, 0.45)',
    strokeWidth: 1,
    strokeDasharray: '4 4',
  };
}
