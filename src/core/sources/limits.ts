// Per-source request limits (spec 2026-12-31-proxy-nguon-truyen). Pure: no config access, no clock.
export type SourceLimit = { perSecond: number | null; perMinute: number | null; perHour: number | null };
export type LimitField = keyof SourceLimit;

/** The one default: 5 calls a second, no minute or hour cap. config.json holds only what the user set. */
export const DEFAULT_LIMIT: SourceLimit = { perSecond: 5, perMinute: null, perHour: null };
/** Largest value of each field; the smallest is 1. */
export const LIMIT_MAX: Record<LimitField, number> = { perSecond: 100, perMinute: 6000, perHour: 360000 };

const WINDOW_MS = { perMinute: 60_000, perHour: 3_600_000 } as const;

/**
 * Earliest time the next call may start (<= now: at once). `calls` are start times, ascending; those after `now`
 * are ignored (a clock that went back). `retry`: only perSecond holds the call.
 */
export function nextCallAt(limit: SourceLimit, calls: readonly number[], now: number, retry = false): number {
  const past = calls.filter((c) => c <= now);
  let at = now;
  if (limit.perSecond !== null && past.length > 0) at = Math.max(at, past[past.length - 1]! + Math.ceil(1000 / limit.perSecond));
  if (!retry) {
    for (const f of ["perMinute", "perHour"] as const) {
      const n = limit[f];
      if (n === null || past.length < n) continue;
      at = Math.max(at, past[past.length - n]! + WINDOW_MS[f]);
    }
  }
  return at;
}
