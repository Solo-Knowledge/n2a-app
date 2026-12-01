import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { PermanentProviderError, ProviderNotConfigured, TransientProviderError } from "../providers/base";
import { FakeProvider } from "../providers/fake";
import { Busy, InputError } from "./errors";
import { chapterText, type Ctx, makeLibrary, run, textFile } from "./test-helpers";
import { runQueue } from "./worker";

let c: Ctx;
beforeEach(async () => {
  c = await makeLibrary();
});
afterEach(() => c.cleanup());

const LONG = "Một câu khá dài để chia thành nhiều đoạn nhỏ. ".repeat(40);

async function story(n: number, auto = true, name = "Truyện thử", long = false) {
  c.lib.setSettings({ autoJob: auto });
  const s = await c.lib.addStory({ name });
  const ids: number[] = [];
  for (let i = 1; i <= n; i++) {
    ids.push((await c.lib.addChapter(s.slug, { input: await textFile(c.dir, `c${i}-${s.slug}.txt`, chapterText(i, `Mã${i}. ${long ? LONG : ""}`)) })).id);
  }
  return { s, ids };
}

describe("job rules", () => {
  test("a chapter already in an unfinished job is skipped; nothing left = InputError", async () => {
    const { s, ids } = await story(3, false);
    const j1 = c.lib.createJob({ story: s.slug, chapters: [ids[0]!, ids[1]!] });
    const j2 = c.lib.createJob({ story: s.slug });
    expect(j2.chapters).toEqual([ids[2]]);
    expect(j2.skipped.map((x) => x.jobId)).toEqual([j1.jobId, j1.jobId]);
    expect(() => c.lib.createJob({ story: s.slug })).toThrow(InputError);
  });

  test("--missing spans the library", async () => {
    const a = await story(2, false, "Một");
    const b = await story(1, false, "Hai");
    const j = c.lib.createJob({ missing: true });
    expect(j.chapters.sort()).toEqual([...a.ids, ...b.ids].sort());
  });

  test("failure of one chapter: the job goes on, ends xong-co-loi; retry redoes only it; retry-failed makes a new job", async () => {
    const { s, ids } = await story(3);
    const fake = new FakeProvider({ failures: { "Mã2.": [new PermanentProviderError("giọng sai")] } });
    const { summary, events } = await run(c.lib, fake);
    expect(summary).toMatchObject({ done: 2, failed: 1 });
    const jobId = events.find((e) => e.event === "job-started")!.jobId;
    expect(c.lib.getJob(jobId).status).toBe("xong-co-loi");
    expect(c.lib.getJob(jobId).items.map((i) => i.status)).toEqual(["xong", "loi", "xong"]);
    expect(c.lib.getJob(jobId).items[1]!.error).toContain("giọng sai");

    const nf = c.lib.retryFailed(jobId);
    expect(nf.chapters).toEqual([ids[1]]);
    c.lib.cancelJob(nf.jobId);
    const retried = c.lib.retryJob(jobId);
    expect(retried.retried).toBe(1);
    const calls = new FakeProvider();
    const second = await run(c.lib, calls);
    expect(second.summary).toMatchObject({ done: 1, failed: 0 });
    expect(calls.calls.every((t) => t.includes("Mã2."))).toBe(true);
    expect(c.lib.getJob(jobId).status).toBe("xong");
    void s;
  });

  test("job top changes the run order; waiting jobs only", async () => {
    const { s, ids } = await story(2, false);
    const j1 = c.lib.createJob({ story: s.slug, chapters: [ids[0]!] });
    const j2 = c.lib.createJob({ story: s.slug, chapters: [ids[1]!] });
    c.lib.topJob(j2.jobId);
    const { events } = await run(c.lib);
    expect(events.filter((e) => e.event === "job-started").map((e) => (e as { jobId: number }).jobId)).toEqual([j2.jobId, j1.jobId]);
    expect(() => c.lib.topJob(j1.jobId)).toThrow(InputError);
  });

  test("cancel and delete; history keeps the newest 200", async () => {
    const { s, ids } = await story(1, false);
    const j = c.lib.createJob({ story: s.slug, chapters: ids });
    expect(() => c.lib.deleteJob(j.jobId)).toThrow(InputError);
    c.lib.cancelJob(j.jobId);
    expect(c.lib.getJob(j.jobId).status).toBe("da-huy");
    c.lib.deleteJob(j.jobId);
    for (let i = 0; i < 205; i++) {
      const k = c.lib.createJob({ story: s.slug, chapters: ids });
      c.lib.cancelJob(k.jobId);
      c.lib.pruneHistory();
    }
    expect(c.lib.listJobs()).toHaveLength(200);
  });

  test("cancel stops a running job at once and keeps the cache", async () => {
    const { s, ids } = await story(2, false, "Truyện thử", true);
    const j = c.lib.createJob({ story: s.slug });
    let cancelled = false;
    const fake = new FakeProvider({
      maxChunkChars: 60,
      delayMs: 40,
      onCall: () => {
        if (!cancelled && fake.calls.length >= 3) {
          cancelled = true;
          c.lib.cancelJob(j.jobId);
        }
      },
    });
    const { summary } = await run(c.lib, fake);
    expect(cancelled).toBe(true);
    expect(summary.done).toBe(0);
    expect(c.lib.getJob(j.jobId).status).toBe("da-huy");
    expect(existsSync(c.lib.workDir(ids[0]!))).toBe(true);
    expect((await c.lib.cleanCache()).removed).toBeGreaterThan(0);
    expect(existsSync(c.lib.workDir(ids[0]!))).toBe(false);
  });

  test("cache clean keeps chapters that are in an unfinished job", async () => {
    const { s, ids } = await story(1, false);
    c.lib.createJob({ story: s.slug });
    const { mkdir } = await import("node:fs/promises");
    await mkdir(c.lib.workDir(ids[0]!), { recursive: true });
    await mkdir(c.lib.workDir(9999), { recursive: true });
    const r = await c.lib.cleanCache();
    expect(r.removed).toBe(1);
    expect(existsSync(c.lib.workDir(ids[0]!))).toBe(true);
  });

  test("a chapter added while run is going is done in the same run", async () => {
    const { s } = await story(1);
    let added = false;
    const fake = new FakeProvider({
      onCall: () => {
        if (added) return;
        added = true;
        void c.lib.addChapter(s.slug, { input: join(c.dir, "late.txt") });
      },
    });
    await textFile(c.dir, "late.txt", chapterText(9, "Muộn. "));
    const { summary } = await run(c.lib, fake);
    expect(summary.done).toBe(2);
  });
});

describe("edge blocked, pause, resume", () => {
  test("two transient chunk failures in a row pause the queue (reason edge); resume continues from cache", async () => {
    const { s } = await story(1, true, "Truyện thử", true);
    const fake = new FakeProvider({
      maxChunkChars: 60,
      failures: { a: Array.from({ length: 40 }, () => new TransientProviderError("mạng")) },
    });
    const conv = { backoffMs: 0, sleep: async () => {}, maxRetries: 0, concurrency: 1 };
    const first = await run(c.lib, fake, { convert: conv });
    expect(first.summary).toMatchObject({ paused: true, pauseReason: "edge", edgeBlocked: true, failed: 0, done: 0 });
    expect(c.lib.queueInfo()).toMatchObject({ paused: true, pauseReason: "edge" });
    const item = c.lib.getJob(c.lib.listJobs()[0]!.id).items[0]!;
    expect(item.status).toBe("cho");
    const idle = new FakeProvider();
    const stillPaused = await run(c.lib, idle);
    expect(stillPaused.summary.paused).toBe(true);
    expect(idle.calls).toHaveLength(0);
    c.lib.resumeQueue();
    const after = await run(c.lib, new FakeProvider({ maxChunkChars: 60 }));
    expect(after.summary).toMatchObject({ done: 1, paused: false });
    expect((await readdir(c.lib.outDir(s.slug))).length).toBe(2);
  });

  test("pause stops now, run does nothing while paused, resume goes on", async () => {
    const { s } = await story(2, true, "Truyện thử", true);
    let paused = false;
    const fake = new FakeProvider({
      maxChunkChars: 60,
      delayMs: 40,
      onCall: () => {
        if (!paused && fake.calls.length >= 3) {
          paused = true;
          c.lib.pauseQueue();
        }
      },
    });
    const first = await run(c.lib, fake);
    expect(first.summary).toMatchObject({ paused: true, pauseReason: "tay", done: 0 });
    const job = c.lib.listJobs()[0]!;
    expect(job.status).toBe("tam-dung");
    expect(c.lib.getJob(job.id).items.every((i) => i.status === "cho")).toBe(true);
    expect(c.lib.queueInfo().worker).toBeNull();
    const idle = new FakeProvider();
    const again = await run(c.lib, idle);
    expect(again.summary.paused).toBe(true);
    expect(idle.calls).toHaveLength(0);
    c.lib.resumeQueue();
    const resumed = new FakeProvider({ maxChunkChars: 60 });
    const done = await run(c.lib, resumed);
    expect(done.summary).toMatchObject({ done: 2, paused: false });
    expect((await readdir(c.lib.outDir(s.slug))).length).toBe(4);
  });

  test("Ctrl+C (abort) puts the chapter back; the next run continues from cache", async () => {
    await story(1, true, "Truyện thử", true);
    const ac = new AbortController();
    const fake = new FakeProvider({ maxChunkChars: 50, delayMs: 20, onCall: () => { if (fake.calls.length === 2) ac.abort(); } });
    const first = await run(c.lib, fake, { signal: ac.signal, convert: { backoffMs: 0, concurrency: 1 } });
    expect(first.summary.interrupted).toBe(true);
    expect(c.lib.queueInfo().paused).toBe(false);
    expect(c.lib.queueInfo().worker).toBeNull();
    const second = new FakeProvider({ maxChunkChars: 50 });
    const r = await run(c.lib, second, { convert: { backoffMs: 0, concurrency: 1 } });
    expect(r.summary.done).toBe(1);
    // chunks read before the interrupt are not read again
    expect(second.calls.length).toBeLessThan(fake.calls.length + second.calls.length);
    expect(second.calls.some((t) => fake.calls.slice(0, 1).includes(t))).toBe(false);
  });
});

describe("worker lock", () => {
  async function deadPid(): Promise<number> {
    const child = spawn(process.execPath, ["-e", ""]);
    await new Promise((r) => child.on("close", r));
    return child.pid!;
  }
  const seed = (pid: number, heartbeatAgoMs: number, token = "other") =>
    c.lib.db.run(
      "INSERT OR REPLACE INTO worker (id, token, pid, start_id, name, started_at, heartbeat_at) VALUES (1, ?, ?, NULL, 'cli', ?, ?)",
      token, pid, Date.now() - 1000, Date.now() - heartbeatAgoMs,
    );

  test("a live owner makes run fail with Busy", async () => {
    await story(1);
    seed(process.ppid, 1000);
    await expect(run(c.lib)).rejects.toBeInstanceOf(Busy);
  });

  test("a dead pid is taken over at once; the half-done chapter is back to cho", async () => {
    const { ids } = await story(1);
    c.lib.db.run("UPDATE job_items SET status = 'dang-lam'");
    c.lib.db.run("UPDATE jobs SET status = 'dang-chay', closed = 1");
    seed(await deadPid(), 0);
    const { summary } = await run(c.lib);
    expect(summary.done).toBe(1);
    void ids;
  });

  test("a live owner whose heartbeat is older than 60 s loses the lock", async () => {
    await story(1);
    seed(process.ppid, 61_000);
    expect((await run(c.lib)).summary.done).toBe(1);
  });

  test("an old worker that lost the lock writes nothing", async () => {
    const { s } = await story(1);
    let stolen = false;
    const fake = new FakeProvider({
      maxChunkChars: 60,
      delayMs: 20,
      onCall: () => {
        if (!stolen && fake.calls.length >= 2) {
          stolen = true;
          c.lib.db.run("UPDATE worker SET token = 'someone-else', pid = 1 WHERE id = 1");
        }
      },
    });
    const { summary } = await run(c.lib, fake);
    expect(summary.lostLock).toBe(true);
    expect(await readdir(c.lib.outDir(s.slug))).toEqual([]);
    expect(c.lib.db.get("SELECT status FROM chapters c JOIN job_items j ON j.chapter_id = c.id")!.status).toBe("dang-lam");
  });

  test("two runs at once: the second gets Busy", async () => {
    await story(1);
    const fake = new FakeProvider({ delayMs: 300 });
    const first = run(c.lib, fake);
    await new Promise((r) => setTimeout(r, 100));
    const other = (await import("./library")).openLibrary(c.lib.root, c.lib.opts);
    await expect(runQueue(other, { provider: new FakeProvider(), tools: { ffmpeg: "x", ffprobe: "x" } })).rejects.toBeInstanceOf(Busy);
    other.close();
    expect((await first).summary.done).toBe(1);
  });
});

describe("the provider is chosen per chapter", () => {
  const NOT_CONFIGURED = "Chưa cấu hình provider Google Cloud TTS. Vào Cài đặt › Provider để nhập key.";
  async function oneChapter(name: string, pin?: { provider: string; voice: string }) {
    const s = await c.lib.addStory({ name, ...pin });
    const f = await textFile(c.dir, `${s.slug}.txt`, chapterText(1, `Mã-${s.slug}. `));
    await c.lib.addChapter(s.slug, { input: f });
    return s;
  }

  test("providerFor per story: an unconfigured provider fails only its chapters, the queue goes on", async () => {
    // b (google) comes first, so a (edge) proves that the next chapter still runs
    const b = await oneChapter("B", { provider: "google", voice: "fake-vi" });
    const a = await oneChapter("A");
    const asked: string[] = [];
    const providerFor = (n: string) => {
      asked.push(n);
      if (n === "google") throw new ProviderNotConfigured(NOT_CONFIGURED);
      return new FakeProvider();
    };
    const { summary, events } = await run(c.lib, {}, { providerFor });
    expect(summary).toMatchObject({ done: 1, failed: 1, paused: false, pauseReason: null, edgeBlocked: false });
    expect(asked).toEqual(["google", "edge"]);
    const job = c.lib.getJob(events.find((e) => e.event === "job-started")!.jobId);
    expect(job.items.map((i) => [i.status, i.error ?? null])).toEqual([["loi", NOT_CONFIGURED], ["xong", null]]);
    expect(events.find((e) => e.event === "chapter-failed")).toMatchObject({ error: NOT_CONFIGURED });
    expect((await c.lib.showStory(b.slug)).chapterList[0]!.state).toBe("chua-co-video");
    expect((await c.lib.showStory(a.slug)).chapterList[0]!.state).toBe("co-video");
    expect(c.lib.queueInfo().paused).toBe(false);
  });

  test("providerFor is asked for every chapter, so a key saved meanwhile applies at once", async () => {
    await oneChapter("A");
    await oneChapter("B");
    let configured = false;
    const providerFor = (): FakeProvider => {
      if (!configured) {
        configured = true;
        throw new ProviderNotConfigured(NOT_CONFIGURED);
      }
      return new FakeProvider();
    };
    const { summary } = await run(c.lib, {}, { providerFor });
    expect(summary).toMatchObject({ done: 1, failed: 1 });
  });

  test("override records effective provider: a video made through the fake provider is still the story's pair", async () => {
    const s = await oneChapter("A", { provider: "azure", voice: "fake-vi" });
    await run(c.lib, new FakeProvider());
    expect(c.lib.db.get("SELECT video_provider AS p, video_voice AS v FROM chapters")).toEqual({ p: "azure", v: "fake-vi" });
    expect((await c.lib.showStory(s.slug)).chapterList[0]).toMatchObject({ state: "co-video", reasons: [] });
  });

  test("pause reason is provider name", async () => {
    const s = await c.lib.addStory({ name: "Truyện thử", provider: "azure", voice: "fake-vi" });
    await c.lib.addChapter(s.slug, { input: await textFile(c.dir, "long.txt", chapterText(1, LONG)) });
    const fake = new FakeProvider({ maxChunkChars: 60, failures: { a: Array.from({ length: 40 }, () => new TransientProviderError("mạng")) } });
    const conv = { backoffMs: 0, sleep: async () => {}, maxRetries: 0, concurrency: 1 };
    const { summary, events } = await run(c.lib, {}, { providerFor: () => fake, convert: conv });
    expect(summary).toMatchObject({ paused: true, pauseReason: "azure", edgeBlocked: true, failed: 0, done: 0 });
    expect(events.find((e) => e.event === "queue-paused")).toMatchObject({ reason: "azure" });
    expect(c.lib.queueInfo()).toMatchObject({ paused: true, pauseReason: "azure" });
  });

  test("one provider playing all still pauses under the name of the provider each chapter wanted", async () => {
    const s = await c.lib.addStory({ name: "Truyện thử", provider: "google", voice: "fake-vi" });
    await c.lib.addChapter(s.slug, { input: await textFile(c.dir, "long2.txt", chapterText(1, LONG)) });
    const fake = new FakeProvider({ maxChunkChars: 60, failures: { a: Array.from({ length: 40 }, () => new TransientProviderError("mạng")) } });
    const { summary } = await run(c.lib, fake, { convert: { backoffMs: 0, sleep: async () => {}, maxRetries: 0, concurrency: 1 } });
    expect(summary).toMatchObject({ paused: true, pauseReason: "google" });
  });

  // The chapter's heading is a chunk of its own and a good one resets the count, so a run that spans chapters needs the
  // last chunk of one chapter (its body) and the first chunk of the next (its heading) to fail.
  const flaky = () =>
    new FakeProvider({
      failures: {
        "Mã-a.": Array.from({ length: 5 }, () => new TransientProviderError("mạng")),
        "Chương 2": Array.from({ length: 5 }, () => new TransientProviderError("mạng")),
      },
    });
  const conv = { backoffMs: 0, sleep: async () => {}, maxRetries: 0, concurrency: 1 };
  async function secondChapter(pin?: { provider: string; voice: string }) {
    const s = await c.lib.addStory({ name: "B", ...pin });
    await c.lib.addChapter(s.slug, { input: await textFile(c.dir, "b2.txt", chapterText(2, "Mã-b. ")) });
  }

  test("failures in a row across chapters of the same provider pause the queue", async () => {
    await oneChapter("A");
    await secondChapter();
    const { summary } = await run(c.lib, {}, { providerFor: flaky, convert: conv });
    expect(summary).toMatchObject({ paused: true, pauseReason: "edge", edgeBlocked: true, failed: 1, done: 0 });
  });

  test("the failure count restarts when the next chapter uses another provider", async () => {
    await oneChapter("A");
    await secondChapter({ provider: "azure", voice: "fake-vi" });
    const { summary } = await run(c.lib, {}, { providerFor: flaky, convert: conv });
    expect(summary).toMatchObject({ paused: false, failed: 2, done: 0, edgeBlocked: false });
  });
});
