export const FUEL_META: Record<string, { label: string; short: string; hex: string; cls: string }> = {
  petrol: { label: 'Petrol', short: 'P', hex: '#D97706', cls: 'bg-amber-600/10 text-amber-800 border-amber-600/25 dark:text-amber-300' },
  diesel: { label: 'Diesel', short: 'D', hex: '#334155', cls: 'bg-slate-600/10 text-slate-800 border-slate-600/25 dark:text-slate-300' },
  ev: { label: 'EV Charging', short: 'EV', hex: '#059669', cls: 'bg-emerald-600/10 text-emerald-800 border-emerald-600/25 dark:text-emerald-300' },
  cng: { label: 'CNG', short: 'C', hex: '#0284C7', cls: 'bg-sky-600/10 text-sky-800 border-sky-600/25 dark:text-sky-300' },
  hydrogen: { label: 'Hydrogen', short: 'H₂', hex: '#0D9488', cls: 'bg-teal-600/10 text-teal-800 border-teal-600/25 dark:text-teal-300' },
};

export function AvailabilityDot({ status }: { status: string }) {
  const map: Record<string, { dot: string; label: string; txt: string }> = {
    available: { dot: 'bg-emerald-600', label: 'Available', txt: 'text-emerald-700 dark:text-emerald-400' },
    limited: { dot: 'bg-amber-500', label: 'Limited', txt: 'text-amber-700 dark:text-amber-400' },
    unavailable: { dot: 'bg-red-600', label: 'Unavailable', txt: 'text-red-700 dark:text-red-400' },
    unknown: { dot: 'bg-slate-400', label: 'Unknown / Unverified', txt: 'text-ink-muted' },
  };
  const info = map[status] || map.unknown;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${info.txt}`}>
      <span className={`h-2 w-2 rounded-full ${info.dot}`} />
      {info.label}
    </span>
  );
}

export function VerificationLabel({ status }: { status: string }) {
  const labels: Record<string, string> = {
    verified_live: 'Verified live',
    recently_confirmed: 'Recently confirmed',
    operator_reported: 'Operator reported',
    user_reported: 'User reported',
    stale: 'Stale info',
    unverified: 'Unverified',
  };
  const isWeak = status === 'stale' || status === 'unverified';
  return (
    <span
      className={`inline-flex items-center rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider ${
        isWeak
          ? 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300'
          : 'border-line bg-surface-subtle text-ink-muted'
      }`}
    >
      {labels[status] || status}
    </span>
  );
}

export function FuelTag({ type }: { type: string }) {
  const m = FUEL_META[type] || { label: type, cls: 'bg-surface-subtle text-ink-muted border-line' };
  return (
    <span className={`inline-flex items-center rounded-sm border px-1.5 py-0.5 text-[11px] font-medium ${m.cls}`}>
      {m.label}
    </span>
  );
}
