import { DEFAULTS, type Config } from './verdict'

const num = (v: unknown, fallback?: number) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) ? n : fallback
}

// Claude and OpenCode have different entrypoints but the same option meanings.
export const readConfig = (o: Readonly<Record<string, unknown>>): Config => ({
  amberPct: num(o.amberPct, DEFAULTS.amberPct)!,
  redPct: num(o.redPct, DEFAULTS.redPct)!,
  compactAmberPct: num(o.compactAmberPct, DEFAULTS.compactAmberPct)!,
  compactRedPct: num(o.compactRedPct, DEFAULTS.compactRedPct)!,
  dailyBudgetUsd: num(o.dailyBudgetUsd),
  alerts: o.alerts === 'off' || o.alerts === 'every' ? o.alerts : DEFAULTS.alerts,
  cacheTtlMin: num(o.cacheTtlMin),
})
