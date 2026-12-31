import type { LimitField } from "./limits";

/** What to tell the user after a block (computed in Task 4). */
export type Suggestion =
  | { kind: "set"; field: LimitField; value: number; wholeSource: boolean }
  | { kind: "keep"; reason: "refused" | "few-calls" | "shared-ip" | "lowest" };

import type { BlockRecord } from "./history";
import type { SourceLimit } from "./limits";

export type SuggestInput = {
  status: number; limit: SourceLimit;
  m: number; h: number; last10: number; otherBestHour: number;
  crowd: { blockedEarly: number; lastMinute: number }; usableIps: number;
};

const LOWEST: Suggestion = { kind: "keep", reason: "lowest" };

/** 80% rounded down, at least 1; "lowest" unless strictly under the current cap (null = no cap). */
function setField(field: LimitField, raw: number, cur: number | null, wholeSource = false): Suggestion {
  const value = Math.max(1, Math.floor(raw));
  return cur !== null && value >= cur ? LOWEST : { kind: "set", field, value, wholeSource };
}

/** Rows of the spec table "Cách tính đề xuất", first match wins. */
export function suggest(i: SuggestInput): Suggestion {
  if (i.status === 401 || i.status === 403) return { kind: "keep", reason: "refused" };
  if (i.crowd.blockedEarly >= 3) return setField("perMinute", (0.8 * i.crowd.lastMinute) / Math.max(1, i.usableIps), i.limit.perMinute, true);
  if (i.h < 4) return { kind: "keep", reason: "few-calls" };
  if (i.otherBestHour >= 1.5 * i.h) return { kind: "keep", reason: "shared-ip" };
  const cap = i.limit.perMinute;
  if (cap !== null && i.m < 0.8 * cap && i.last10 >= 0.8 * i.m) {
    const sec = Math.floor((0.8 * i.last10) / 10);
    if (sec >= 1) return setField("perSecond", sec, i.limit.perSecond);
  }
  if (cap === null || i.m >= 0.8 * i.h) return setField("perMinute", 0.8 * i.m, cap);
  return setField("perHour", 0.8 * i.h, i.limit.perHour);
}

/** What Settings and the notice show; null once dismissed, or once the limit is at or below the suggested value. */
export function openSuggestion(b: BlockRecord | null, limit: SourceLimit): Suggestion | null {
  if (!b || b.dismissed) return null;
  const s = b.suggestion;
  if (s.kind === "set") {
    const cur = limit[s.field];
    if (cur !== null && cur <= s.value) return null;
  }
  return s;
}
