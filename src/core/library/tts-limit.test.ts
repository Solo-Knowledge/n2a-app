import { readFileSync, rmSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { DEFAULT_TTS_LIMIT, type TtsLimit } from "../providers/limits";
import { FakeProvider } from "../providers/fake";
import { TtsGate, ttsHistoryFile } from "../providers/rate-gate";
import { chapterText, type Ctx, makeLibrary, run, textFile } from "./test-helpers";
import type { QueueEvent } from "./worker";

let c: Ctx;
beforeEach(async () => {
  rmSync(ttsHistoryFile(), { force: true });
  c = await makeLibrary();
});
afterEach(() => c.cleanup());

const LONG = "Một câu khá dài để chia thành nhiều đoạn nhỏ. ".repeat(40);

async function story(n: number, name = "Truyện thử", provider?: string) {
  c.lib.setSettings({ autoJob: true });
  const s = await c.lib.addStory({ name });
  if (provider) c.lib.setStory(s.slug, { provider, voice: "fake-vi" });
  for (let i = 1; i <= n; i++) {
    await c.lib.addChapter(s.slug, { input: await textFile(c.dir, `c${i}-${s.slug}.txt`, chapterText(i, `Mã${i}. ${LONG}`)) });
  }
  return s;
}

/** Counts the calls that are really in flight (no timers). `onEnd` runs after each call. */
class Counting extends FakeProvider {
  now = 0;
  peak = 0;
  onEnd?: () => void;
  override async synthesize(...a: Parameters<FakeProvider["synthesize"]>) {
    this.peak = Math.max(this.peak, ++this.now);
    try {
      return await super.synthesize(...a);
    } finally {
      this.now--;
      this.onEnd?.();
    }
  }
}

const lim = (o: Partial<TtsLimit>): TtsLimit => ({ ...DEFAULT_TTS_LIMIT, ...o });

describe("TTS limit in the worker", () => {
  test("parallel is the provider's", async () => {
    for (const [parallel, want] of [[4, 4], [undefined, 2]] as const) {
      await story(1, `T${parallel}`);
      const fake = new Counting({ maxChunkChars: 200, delayMs: 30 });
      await run(c.lib, fake, parallel ? { limitFor: () => lim({ parallel }) } : { limitFor: () => DEFAULT_TTS_LIMIT });
      expect(fake.peak).toBe(want);
    }
  });

  test("a changed parallel applies in the middle of a chapter, up and down", async () => {
    await story(1);
    let parallel = 1;
    const fake = new Counting({ maxChunkChars: 200, delayMs: 20 });
    const peaks: number[] = [];
    fake.onEnd = () => {
      if (fake.calls.length < 2) return;
      peaks.push(fake.peak);
      if (peaks.length === 1) parallel = 3;
      if (fake.peak === 3 && parallel === 3) parallel = 1;
      if (parallel === 1 && fake.now === 0) fake.peak = 0; // the old ones are over: from here on one at a time
    };
    const { summary } = await run(c.lib, fake, { limitFor: () => lim({ parallel }) });
    expect(summary.done).toBe(1);
    expect(peaks[0]).toBe(1);
    expect(Math.max(...peaks)).toBe(3);
    expect(peaks.at(-1)).toBe(1);
  });

  test("the total is known while the first chunk still waits", async () => {
    await story(1);
    const { events } = await run(c.lib, { maxChunkChars: 200 });
    const first = events.find((e) => e.event === "progress") as Extract<QueueEvent, { event: "progress" }>;
    expect(first.done).toBe(0);
    expect(first.total).toBeGreaterThan(1);
  });

  test("the limit is the one of the chapter's provider", async () => {
    await story(1, "A");
    const b = await story(1, "B", "c-bbbbbb");
    expect(b.slug).toBeTruthy();
    const asked = new Set<string>();
    await run(c.lib, {}, { providerFor: () => new FakeProvider(), limitFor: (id) => (asked.add(id), DEFAULT_TTS_LIMIT) });
    expect([...asked].sort()).toEqual(["c-bbbbbb", "edge"]);
  });

  test("waiting is not a failure", async () => {
    await story(2);
    const gate = {
      wait: async (_id: string, _s?: AbortSignal, onWait?: (u: number | null) => void) => {
        onWait?.(Date.now() + 60_000);
        await new Promise((r) => setTimeout(r, 50));
        onWait?.(null);
      },
      flush: async () => {},
    } as unknown as TtsGate;
    const { summary, events } = await run(c.lib, { maxChunkChars: 200 }, { gate });
    expect(summary.paused).toBe(false);
    expect(summary.failed).toBe(0);
    expect(events.filter((e) => e.event === "chapter-done")).toHaveLength(2);
    const waits = events.filter((e): e is Extract<QueueEvent, { event: "limit-wait" }> => e.event === "limit-wait");
    expect(typeof waits[0]!.until).toBe("number");
    expect(waits[0]!.provider).toBe("edge");
    expect(waits.some((w) => w.until === null)).toBe(true);
  });

  test("pause while waiting", async () => {
    const s = await story(1);
    const gate = new TtsGate({ limitOf: () => lim({ perHour: 1 }) });
    const t0 = Date.now();
    const { summary } = await run(c.lib, { maxChunkChars: 200 }, {
      gate,
      onEvent: (e) => {
        if (e.event === "limit-wait" && e.until !== null) c.lib.pauseQueue();
      },
    });
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(summary.paused).toBe(true);
    expect(summary.pauseReason).toBe("tay");
    const items = c.lib.db.all("SELECT status FROM job_items");
    expect(items.every((i) => i.status === "cho")).toBe(true);
    expect(c.lib.db.all("SELECT status FROM jobs").map((j) => j.status)).toEqual(["tam-dung"]);
    expect(s.slug).toBeTruthy();
  });

  test("a limit change does not touch the cache or the state", async () => {
    const s = await story(1);
    const first = await run(c.lib, { maxChunkChars: 200 });
    expect(first.provider.calls.length).toBeGreaterThan(1);
    const ch = (await c.lib.showStory(s.slug)).chapterList[0]!;
    expect(ch.state).toBe("co-audio");
    const second = await run(c.lib, { maxChunkChars: 200 }, { limitFor: () => lim({ parallel: 5, perMinute: 100 }) });
    expect((await c.lib.showStory(s.slug)).chapterList[0]!.state).toBe("co-audio");
    expect(second.provider.calls).toHaveLength(0);
    c.lib.createJob({ story: s.slug, chapters: [ch.id] });
    const third = await run(c.lib, { maxChunkChars: 200 }, { limitFor: () => lim({ parallel: 1 }) });
    expect(third.provider.calls).toHaveLength(0);
  });

  test("the history is written when the run ends", async () => {
    await story(1);
    const { provider } = await run(c.lib, { maxChunkChars: 200 });
    const saved = JSON.parse(readFileSync(ttsHistoryFile(), "utf8")) as { calls: Record<string, number[]> };
    expect(saved.calls.edge).toHaveLength(provider.calls.length);
  });
});
