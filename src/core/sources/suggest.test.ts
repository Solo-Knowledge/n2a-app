import { describe, expect, test } from "vitest";
import type { BlockRecord } from "./history";
import type { SourceLimit } from "./limits";
import { openSuggestion, suggest, type SuggestInput } from "./suggest";

const lim = (s: number | null, m: number | null = null, h: number | null = null): SourceLimit => ({ perSecond: s, perMinute: m, perHour: h });
const base = (o: Partial<SuggestInput>): SuggestInput => ({
  status: 429, limit: lim(5), m: 0, h: 0, last10: 0, otherBestHour: 0, crowd: { blockedEarly: 0, lastMinute: 0 }, usableIps: 1, ...o,
});

describe("suggest", () => {
  test.each([
    ["20/20", { m: 20, h: 20 }, { kind: "set", field: "perMinute", value: 16, wholeSource: false }],
    ["12/20", { m: 12, h: 20 }, { kind: "set", field: "perMinute", value: 9, wholeSource: false }],
    ["burst", { m: 28, h: 28, last10: 28, limit: lim(5, 60) }, { kind: "set", field: "perSecond", value: 2, wholeSource: false }],
    ["hour", { m: 16, h: 60, limit: lim(5, 16) }, { kind: "set", field: "perHour", value: 48, wholeSource: false }],
    ["second is 0", { m: 10, h: 10, last10: 10, limit: lim(5, 60) }, { kind: "set", field: "perMinute", value: 8, wholeSource: false }],
    ["second not lower", { m: 28, h: 28, last10: 28, limit: lim(2, 60) }, { kind: "keep", reason: "lowest" }],
    ["few calls", { m: 2, h: 2 }, { kind: "keep", reason: "few-calls" }],
    ["403", { m: 20, h: 20, status: 403 }, { kind: "keep", reason: "refused" }],
    ["401", { m: 20, h: 20, status: 401 }, { kind: "keep", reason: "refused" }],
    ["shared 30", { m: 20, h: 20, otherBestHour: 30 }, { kind: "keep", reason: "shared-ip" }],
    ["shared 29", { m: 20, h: 20, otherBestHour: 29 }, { kind: "set", field: "perMinute", value: 16, wholeSource: false }],
    ["whole source", { m: 1, h: 1, crowd: { blockedEarly: 3, lastMinute: 40 }, usableIps: 4 }, { kind: "set", field: "perMinute", value: 8, wholeSource: true }],
    ["lowest", { m: 5, h: 5, limit: lim(5, 1) }, { kind: "keep", reason: "lowest" }],
  ])("%s", (_n, o, want) => {
    expect(suggest(base(o as Partial<SuggestInput>))).toEqual(want);
  });
});

describe("openSuggestion", () => {
  const rec = (o: Partial<BlockRecord>): BlockRecord => ({
    source: "s", host: "h", ip: "1.1.1.1", status: 429, at: 1, m: 20, h: 20,
    suggestion: { kind: "set", field: "perMinute", value: 16, wholeSource: false }, dismissed: false, ...o,
  });
  test("null without a record or when dismissed", () => {
    expect(openSuggestion(null, lim(5))).toBeNull();
    expect(openSuggestion(rec({ dismissed: true }), lim(5))).toBeNull();
  });
  test("null once the limit is at or below the value", () => {
    expect(openSuggestion(rec({}), lim(5, 16))).toBeNull();
    expect(openSuggestion(rec({}), lim(5, 10))).toBeNull();
    expect(openSuggestion(rec({}), lim(5, 17))).not.toBeNull();
    expect(openSuggestion(rec({}), lim(5))).not.toBeNull();
  });
  test("keep is returned", () => {
    const s = { kind: "keep", reason: "refused" } as const;
    expect(openSuggestion(rec({ suggestion: s }), lim(5))).toEqual(s);
  });
});
