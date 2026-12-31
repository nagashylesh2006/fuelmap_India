export function FuelGauge({
  levelPct,
  unitLabel,
  estimatedRangeKm,
  source,
  compact = false,
}: {
  levelPct: number;
  unitLabel: string;
  estimatedRangeKm: number;
  source: string;
  compact?: boolean;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(levelPct)));
  let barColor = 'bg-signal';
  let statusText = 'High';
  let textColor = 'text-emerald-700 dark:text-emerald-400';

  if (clamped < 10) {
    barColor = 'bg-red-600';
    statusText = 'Critical';
    textColor = 'text-red-700 dark:text-red-400';
  } else if (clamped < 20) {
    barColor = 'bg-orange-600';
    statusText = 'Low';
    textColor = 'text-orange-700 dark:text-orange-400';
  } else if (clamped < 40) {
    barColor = 'bg-amber-500';
    statusText = 'Refuel soon';
    textColor = 'text-amber-700 dark:text-amber-400';
  } else if (clamped < 75) {
    barColor = 'bg-sky-600';
    statusText = 'Normal';
    textColor = 'text-sky-700 dark:text-sky-400';
  }

  return (
    <div className="w-full">
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <span className={`font-mono font-semibold tabular-nums ${compact ? 'text-lg' : 'text-2xl'}`}>
            {clamped}%
          </span>
          <span className={`text-xs font-medium uppercase tracking-wide ${textColor}`}>
            {statusText}
          </span>
        </div>
        <span className="font-mono text-xs text-ink-muted tabular-nums">
          ~{Math.round(estimatedRangeKm)} km · {unitLabel}
        </span>
      </div>

      {/* Instrument-grade fuel bar with hairline ticks */}
      <div className="relative h-3 w-full overflow-hidden rounded-sm border border-line bg-surface-subtle">
        <div
          className={`h-full transition-all duration-300 ${barColor}`}
          style={{ width: `${clamped}%` }}
        />
        <span className="pointer-events-none absolute inset-y-0 left-1/4 w-px bg-white/60 dark:bg-navy-950/60" />
        <span className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-white/60 dark:bg-navy-950/60" />
        <span className="pointer-events-none absolute inset-y-0 left-3/4 w-px bg-white/60 dark:bg-navy-950/60" />
      </div>

      {!compact && (
        <div className="mt-1.5 flex items-center justify-between text-[11px] text-ink-faint">
          <span>E</span>
          <span className="font-mono uppercase tracking-wider">
            Source: {source.replace('_', ' ')}
          </span>
          <span>F</span>
        </div>
      )}
    </div>
  );
}
