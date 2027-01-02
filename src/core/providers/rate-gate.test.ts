import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { DEFAULT_TTS_LIMIT, type TtsLimit } from "./limits";
import { TtsGate, ttsHistoryFile } from "./rate-gate";

function make(limit: Partial<TtsLimit> | ((id: string) => Partial<TtsLimit>), o: { file?: string | null; start?: number; afterSleep?: () => void } = {}) {
  const clock = { now: o.start ?? 0 };
  const lim = { cur: limit };
  const g = new TtsGate({
    limitOf: (id) => ({ ...DEFAULT_TTS_LIMIT, ...(typeof lim.cur === "function" ? lim.cur(id) : lim.cur) }),
    file: o.file,
    now: () => clock.now,
    sleep: async (ms, signal) => {
      if (signal?.aborted) throw new Error("abort");
      clock.now += ms;
      o.afterSleep?.();
    },
    saveDelayMs: 5,
  });
  // The gate records each grant time; reading it back avoids racing the shared fake clock.
  const recorded = (id = "p"): number[] => [...((g as unknown as { calls: Map<string, number[]> }).calls.get(id) ?? [])];
  const starts = async (n: number, id = "p") => {
    const before = recorded(id).length;
    await Promise.all(Array.from({ length: n }, () => g.wait(id)));
    return recorded(id).slice(before);
  };
  return { g, clock, lim, starts, recorded };
}

describe("TtsGate", () => {
  test("no limit: every call starts at once", async () => expect(await make({}).starts(5)).toEqual([0, 0, 0, 0, 0]));
  test("perSecond spreads the calls", async () => expect(await make({ perSecond: 5 }).starts(4)).toEqual([0, 200, 400, 600]));
  test("perMinute is a sliding window", async () => expect(await make({ perMinute: 2 }).starts(5)).toEqual([0, 0, 60_000, 60_000, 120_000]));
  test("with several boxes the longest wait wins", async () => expect(await make({ perSecond: 1, perMinute: 2 }).starts(3)).toEqual([0, 1000, 60_000]));
  test("perHour: the second call waits an hour", async () => expect(await make({ perHour: 1 }).starts(2)).toEqual([0, 3_600_000]));

  test("another provider is not held back", async () => {
    const t = make((id) => (id === "a" ? { perMinute: 1 } : {}));
    await t.g.wait("a");
    const slow = t.g.wait("a");
    await t.g.wait("b");
    // the fake clock is shared, so "a" may have slept a slice; "b" must not wait for the minute
    expect(t.recorded("b")[0]).toBeLessThan(60_000);
    expect(t.recorded("a")).toEqual([0]);
    await slow;
    expect(t.recorded("a")).toEqual([0, 60_000]);
  });

  test("a limit lifted while waiting takes effect at the next slice", async () => {
    const t = make({ perHour: 1 }, { afterSleep: () => (t.lim.cur = {}) });
    expect(await t.starts(2)).toEqual([0, 1000]);
  });

  test("cancelling the waiting head lets the next go, and leaves no record", async () => {
    const t = make({ perMinute: 1 });
    await t.g.wait("p");
    const ac = new AbortController();
    const second = t.g.wait("p", ac.signal).then(() => "ok", () => "abort");
    const third = t.g.wait("p");
    await Promise.resolve();
    ac.abort();
    expect(await second).toBe("abort");
    await third;
    expect(t.recorded()).toEqual([0, 60_000]);
  });

  test("cancelling a waiter still in line does not free the head's turn early", async () => {
    const t = make({ perMinute: 1 });
    await t.g.wait("p");
    const head = t.g.wait("p");
    const ac = new AbortController();
    const mid = t.g.wait("p", ac.signal).then(() => "ok", () => "abort");
    const last = t.g.wait("p");
    ac.abort();
    expect(await mid).toBe("abort");
    await Promise.all([head, last]);
    expect(t.recorded()).toEqual([0, 60_000, 120_000]);
  });

  test("a signal already aborted throws and records nothing", async () => {
    const t = make({ perMinute: 1 });
    const ac = new AbortController();
    ac.abort();
    await expect(t.g.wait("p", ac.signal)).rejects.toThrow();
    expect(await t.starts(1)).toEqual([0]);
    expect(await t.starts(1)).toEqual([60_000]);
  });

  test("onWait gets the time, then null; never for short waits", async () => {
    const seen: (number | null)[] = [];
    const t = make({ perMinute: 1 });
    await t.g.wait("p");
    await t.g.wait("p", undefined, (u) => seen.push(u));
    expect(seen).toEqual([60_000, null]);
    const s2: (number | null)[] = [];
    const u = make({ perSecond: 5 });
    await u.g.wait("p");
    await u.g.wait("p", undefined, (x) => s2.push(x));
    expect(s2).toEqual([]);
  });

  test("onWait(null) also comes when the wait is cancelled", async () => {
    const seen: (number | null)[] = [];
    const t = make({ perHour: 1 });
    await t.g.wait("p");
    const ac = new AbortController();
    const w = t.g.wait("p", ac.signal, (u) => seen.push(u)).catch(() => "abort");
    await Promise.resolve();
    await Promise.resolve();
    ac.abort();
    expect(await w).toBe("abort");
    expect(seen).toEqual([3_600_000, null]);
  });

  describe("file", () => {
    const dir = () => mkdtempSync(join(tmpdir(), "n2a-ttsgate-"));

    test("a clock set back does not stall the queue", async () => {
      const file = join(dir(), "h.json");
      writeFileSync(file, JSON.stringify({ v: 1, calls: { p: [10 * 60_000] } }));
      const t = make({ perMinute: 1 }, { file, start: 0 });
      await t.g.wait("p");
      expect(t.clock.now).toBe(0);
    });

    test("remembered across runs", async () => {
      const file = join(dir(), "h.json");
      const a = make({ perMinute: 1 }, { file });
      await a.g.wait("p");
      await a.g.flush();
      const b = make({ perMinute: 1 }, { file });
      expect(await b.starts(1)).toEqual([60_000]);
    });

    test.each(["{", '{"calls":{"edge":"x"}}', ""])("bad file %j counts as no calls", async (text) => {
      const file = join(dir(), "h.json");
      writeFileSync(file, text);
      expect(await make({ perMinute: 1 }, { file }).starts(1)).toEqual([0]);
    });

    test("missing file is fine", async () => {
      expect(await make({ perMinute: 1 }, { file: join(dir(), "none.json") }).starts(1)).toEqual([0]);
    });

    test("an unwritable folder never throws", async () => {
      const d = dir();
      const blocker = join(d, "f");
      writeFileSync(blocker, "x");
      const t = make({}, { file: join(blocker, "h.json") });
      await t.g.wait("p");
      await expect(t.g.flush()).resolves.toBeUndefined();
    });

    test("written through a temp file: none left", async () => {
      const d = dir();
      const file = join(d, "h.json");
      const t = make({}, { file });
      await t.g.wait("p");
      await t.g.flush();
      expect(readdirSync(d)).toEqual(["h.json"]);
      expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ v: 1, calls: { p: [0] } });
    });

    test("old calls are dropped on load", async () => {
      const file = join(dir(), "h.json");
      writeFileSync(file, JSON.stringify({ v: 1, calls: { p: [-3_700_000] } }));
      const t = make({ perHour: 1 }, { file, start: 0 });
      expect(await t.starts(1)).toEqual([0]);
    });
  });

  test("ttsHistoryFile lives in the config folder", () => {
    expect(ttsHistoryFile({ N2A_CONFIG_DIR: "/x" })).toBe(join("/x", "tts-history.json"));
  });
});
