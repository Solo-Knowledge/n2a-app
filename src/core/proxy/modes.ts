// The three ways a source picks a proxy line. Pure: no I/O and no clock (the caller passes `now`).
import type { ProxyMode } from "../sources/config";

export type ModeLine = { id: string; ip: string; state: "ok" | "unchecked" | "fault"; freeAt: number; /** Could not be reached lately: perRequest takes it last. */ shaky?: boolean };
const SHORT_WAIT_MS = 1000;
export type ModeInput = { mode: ProxyMode; lines: ModeLine[]; fixed: string | null; bound: string | null; last: string | null; now: number };
export type Pick =
  | { kind: "use"; id: string }
  | { kind: "wait"; until: number }
  | { kind: "check" }
  | { kind: "none"; reason: "empty" | "not-chosen" | "all-fault" };

/** Lines in circle order starting right after `from` (or at the first line when `from` is not in the list); `from` comes last. */
function circle(lines: ModeLine[], from: string | null): ModeLine[] {
  const at = from === null ? -1 : lines.findIndex((l) => l.id === from);
  if (at < 0) return lines;
  return [...lines.slice(at + 1), ...lines.slice(0, at + 1)];
}

/**
 * The next ok line after `from` in a circle; null when there is none. Leaving a line that still works (the user asked for
 * another one) needs another exit IP. Leaving one that is out does not: a blocked IP already takes every line behind it
 * out, and a wrong login or a failed check says nothing about the other lines of that IP.
 */
export function nextLine(lines: ModeLine[], from: string | null): string | null {
  const left = lines.find((l) => l.id === from);
  const ip = left?.state === "ok" ? left.ip : null;
  return circle(lines, from).find((l) => l.state === "ok" && l.id !== from && (ip === null || l.ip !== ip))?.id ?? null;
}

const useOrWait = (l: ModeLine, now: number): Pick => (l.freeAt > now ? { kind: "wait", until: l.freeAt } : { kind: "use", id: l.id });

/** Nothing can be used: ask for a check when some line has not been checked, else every line is at fault. */
const dead = (lines: ModeLine[]): Pick => (lines.some((l) => l.state === "unchecked") ? { kind: "check" } : { kind: "none", reason: "all-fault" });

export function pickLine(i: ModeInput): Pick {
  const { lines, now } = i;
  if (lines.length === 0) return { kind: "none", reason: "empty" };
  if (i.mode === "fixed") {
    const line = i.fixed === null ? undefined : lines.find((l) => l.id === i.fixed);
    if (!line) return { kind: "none", reason: "not-chosen" };
    if (line.state === "unchecked") return { kind: "check" };
    return line.state === "fault" ? { kind: "none", reason: "all-fault" } : useOrWait(line, now);
  }
  if (i.mode === "sequential") {
    const bound = i.bound === null ? undefined : lines.find((l) => l.id === i.bound);
    if (bound?.state === "ok") return useOrWait(bound, now);
    // Not bound yet, gone, or at fault: the first ok line after it (the first ok line when there is no bound).
    const id = bound ? nextLine(lines, bound.id) : (lines.find((l) => l.state === "ok")?.id ?? null);
    const next = lines.find((l) => l.id === id);
    return next ? useOrWait(next, now) : dead(lines);
  }
  const ok = circle(lines, i.last).filter((l) => l.state === "ok");
  if (ok.length === 0) return dead(lines);
  const free = ok.filter((l) => l.freeAt <= now);
  const good = free.find((l) => !l.shaky);
  if (good) return { kind: "use", id: good.id };
  // Only lines that just failed are free: a short wait for one that works beats another try at them (5 s to connect).
  const soon = Math.min(...ok.filter((l) => !l.shaky).map((l) => l.freeAt));
  if (free[0]) return soon - now <= SHORT_WAIT_MS ? { kind: "wait", until: soon } : { kind: "use", id: free[0].id };
  return { kind: "wait", until: Math.min(...ok.map((l) => l.freeAt)) };
}
