import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join, sep } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { PermanentProviderError, ProviderNotConfigured, TransientProviderError } from "../providers/base";
import { FakeProvider } from "../providers/fake";
import { Busy, InputError } from "./errors";
import { type LibraryOptions, openLibrary } from "./library";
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

describe("range jobs", () => {
  /** A 5-chapter story with no auto job where only chapter 3 has audio (`co-audio`). */
  async function rangeStory() {
    const { s, ids } = await story(5, false);
    c.lib.createJob({ story: s.slug, chapters: [ids[2]!] });
    await run(c.lib);
    expect((await c.lib.showStory(s.slug)).chapterList.map((x) => x.state)).toEqual(["chua-co-audio", "chua-co-audio", "co-audio", "chua-co-audio", "chua-co-audio"]);
    return { s, ids };
  }

  test("range job 2–5 takes 2, 4, 5 and reports alreadyDone 1", async () => {
    const { s, ids } = await rangeStory();
    const j = c.lib.createJob({ story: s.slug, range: { from: 2, to: 5 } });
    expect(j.chapters).toEqual([ids[1], ids[3], ids[4]]);
    expect(j.alreadyDone).toBe(1);
    expect(j.skipped).toEqual([]);
  });

  test("range job includes lech and mat-file chapters in the range", async () => {
    const { s, ids } = await story(3, false);
    c.lib.createJob({ story: s.slug });
    await run(c.lib);
    await c.lib.updateChapter(ids[0]!, await textFile(c.dir, "moi.txt", chapterText(1, "Thêm chữ. ")));
    const name = String(c.lib.db.get("SELECT audio_file FROM chapters WHERE id = ?", ids[1]!)!.audio_file);
    const { rm } = await import("node:fs/promises");
    await rm(join(c.lib.outDir(s.slug), `${name}.mp3`));
    expect((await c.lib.showStory(s.slug)).chapterList.map((x) => x.state)).toEqual(["lech", "mat-file", "co-audio"]);
    const j = c.lib.createJob({ story: s.slug, range: { from: 1, to: 3 } });
    expect(j.chapters).toEqual([ids[0], ids[1]]);
    expect(j.alreadyDone).toBe(1);
  });

  test("range job whose chapters all have audio is an InputError \"Các chương 3–3 đều đã có audio.\"", async () => {
    const { s } = await rangeStory();
    expect(() => c.lib.createJob({ story: s.slug, range: { from: 3, to: 3 } })).toThrow(new InputError("Các chương 3–3 đều đã có audio."));
  });

  test.each([[0, 2], [3, 2], [1, 6], [1.5, 2], [Number.NaN, 2]])("range job rejects bad ranges (%s–%s)", async (from, to) => {
    const { s } = await story(5, false);
    expect(() => c.lib.createJob({ story: s.slug, range: { from, to } })).toThrow(new InputError(`Khoảng chương không hợp lệ: ${from}–${to} (truyện có 5 chương).`));
    expect(c.lib.listJobs()).toHaveLength(0);
  });

  test("range job needs a story", () => {
    expect(() => c.lib.createJob({ range: { from: 1, to: 2 } })).toThrow(InputError);
  });

  test("range job skips chapters already in another unfinished job", async () => {
    const { s, ids } = await rangeStory();
    const j1 = c.lib.createJob({ story: s.slug, chapters: [ids[3]!] });
    const j = c.lib.createJob({ story: s.slug, range: { from: 1, to: 5 } });
    expect(j.chapters).toEqual([ids[0], ids[1], ids[4]]);
    expect(j.skipped).toEqual([{ chapterId: ids[3], jobId: j1.jobId, reason: `chương ${ids[3]} đã có trong job #${j1.jobId}` }]);
    expect(j.alreadyDone).toBe(1);
  });

  test("range job counts alreadyDone at creation time only", async () => {
    const { s, ids } = await rangeStory();
    const j = c.lib.createJob({ story: s.slug, range: { from: 1, to: 5 } });
    expect(j.alreadyDone).toBe(1);
    await c.lib.setStory(s.slug, { rate: 1.2 });
    const fake = new FakeProvider();
    const { summary } = await run(c.lib, fake);
    expect(summary).toMatchObject({ done: 4, failed: 0 });
    expect(c.lib.getJob(j.jobId).items.map((i) => i.chapterId)).toEqual([ids[0], ids[1], ids[3], ids[4]]);
    expect(fake.calls.some((t) => t.includes("Mã3."))).toBe(false);
    expect((await c.lib.showStory(s.slug)).chapterList.map((x) => x.state)).toEqual(["co-audio", "co-audio", "lech", "co-audio", "co-audio"]);
  });

  test("other createJob modes report alreadyDone 0", async () => {
    const { s, ids } = await story(2, false);
    expect(c.lib.createJob({ story: s.slug, chapters: [ids[0]!] }).alreadyDone).toBe(0);
    expect(c.lib.createJob({ story: s.slug }).alreadyDone).toBe(0);
  });
});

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

  test("createJob missing picks chua-co-audio and mat-file (.mp3 deleted)", async () => {
    const { s, ids } = await story(3);
    await run(c.lib);
    c.lib.setSettings({ autoJob: false });
    const [fresh] = (await Promise.all([c.lib.addChapter(s.slug, { input: await textFile(c.dir, "c4.txt", chapterText(4, "Mã4. ")) })])).map((r) => r.id);
    const name = String(c.lib.db.get("SELECT audio_file FROM chapters WHERE id = ?", ids[1]!)!.audio_file);
    const { rm } = await import("node:fs/promises");
    await rm(join(c.lib.outDir(s.slug), `${name}.mp3`));
    const states = (await c.lib.showStory(s.slug)).chapterList.map((x) => x.state);
    expect(states).toEqual(["co-audio", "mat-file", "co-audio", "chua-co-audio"]);
    const j = c.lib.createJob({ missing: true });
    expect([...j.chapters].sort()).toEqual([ids[1]!, fresh!].sort());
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

let bad = 0;

describe("cache sweep and clean (spec 2026-12-04-file-tam-giu-lai)", () => {
  const H = 3_600_000;
  const T0 = 1_000 * H;
  let t = T0;
  /** A library on a fake clock, optionally with failing file operations. */
  async function clocked(fsOps?: LibraryOptions["fsOps"]) {
    await c.cleanup();
    t = T0;
    c = await makeLibrary({ now: () => t, fsOps });
  }
  async function mkWork(id: number | string, usedAgoH?: number) {
    const { mkdir, writeFile } = await import("node:fs/promises");
    const dir = join(c.lib.root, ".work", String(id));
    await mkdir(join(dir, "abc"), { recursive: true });
    await writeFile(join(dir, "abc", "0.mp3"), "x".repeat(100));
    if (typeof id === "number" && usedAgoH !== undefined) c.lib.db.run("UPDATE chapters SET work_used_at = ? WHERE id = ?", t - usedAgoH * H, id);
    return dir;
  }
  const trash = () => join(c.lib.root, ".work", ".trash");

  test("sweep removes only chapters whose last use is older than the keep hours", async () => {
    await clocked();
    const { ids } = await story(2, false);
    const oldDir = await mkWork(ids[0]!, 49);
    const newDir = await mkWork(ids[1]!, 47);
    const r = await c.lib.sweepWork();
    expect(r).toMatchObject({ removed: 1, skipped: 0 });
    expect(r.freedBytes).toBe(100);
    expect(existsSync(oldDir)).toBe(false);
    expect(existsSync(newDir)).toBe(true);
    expect(c.lib.chapterRow(ids[0]!)).toMatchObject({ work_complete: 0, work_used_at: null });
    expect(c.lib.chapterRow(ids[1]!).work_used_at).toBe(t - 47 * H);
  });

  test("sweep never touches a chapter in an unfinished job, and clean keeps it too", async () => {
    await clocked();
    for (const status of ["cho", "dang-chay", "tam-dung"]) {
      const { s, ids } = await story(1, false, `Truyện ${status}`);
      const j = c.lib.createJob({ story: s.slug });
      c.lib.db.run("UPDATE jobs SET status = ? WHERE id = ?", status, j.jobId);
      const dir = await mkWork(ids[0]!, 500);
      expect((await c.lib.sweepWork()).removed).toBe(0);
      expect(existsSync(dir)).toBe(true);
      expect(await c.lib.cleanCache()).toMatchObject({ removed: 0, active: 1 });
      expect(existsSync(dir)).toBe(true);
      expect(await c.lib.cacheInfo()).toMatchObject({ removable: 0, active: 1 });
      c.lib.cancelJob(j.jobId);
      await (await import("node:fs/promises")).rm(dir, { recursive: true });
    }
  });

  test("keep hours boundary: exactly 48 h is kept, one ms more is removed", async () => {
    await clocked();
    const { ids } = await story(2, false);
    const exact = await mkWork(ids[0]!, 48);
    const over = await mkWork(ids[1]!, 48);
    c.lib.db.run("UPDATE chapters SET work_used_at = ? WHERE id = ?", t - 48 * H - 1, ids[1]!);
    expect((await c.lib.sweepWork()).removed).toBe(1);
    expect(existsSync(exact)).toBe(true);
    expect(existsSync(over)).toBe(false);
  });

  test("sweepWork with an aborted signal removes nothing; aborting midway stops without throwing", async () => {
    await clocked();
    const { ids } = await story(3, false);
    const dirs = [await mkWork(ids[0]!, 500), await mkWork(ids[1]!, 500), await mkWork(ids[2]!, 500)];
    const done = new AbortController();
    done.abort();
    expect((await c.lib.sweepWork({ signal: done.signal })).removed).toBe(0);
    expect(dirs.every((d) => existsSync(d))).toBe(true);
    const mid = new AbortController();
    const { rm } = await import("node:fs/promises");
    await clocked({ rm: async (p) => { mid.abort(); await rm(p, { recursive: true, force: true }); } });
    const again = await story(3, false);
    for (const id of again.ids) await mkWork(id, 500);
    const r = await c.lib.sweepWork({ signal: mid.signal });
    expect(r.removed).toBeGreaterThan(0);
    expect(r.removed).toBeLessThan(3);
  });

  test("a job added between mkdir(.trash) and the rename stops the removal (sweep and clean)", async () => {
    for (const mode of ["sweep", "clean"] as const) {
      let hook: (() => void) | undefined;
      const { mkdir } = await import("node:fs/promises");
      await clocked({ mkdir: async (p) => { hook?.(); await mkdir(p, { recursive: true }); } });
      const { s, ids } = await story(1, false, `Truyện ${mode}`);
      const dir = await mkWork(ids[0]!, 500);
      hook = () => {
        hook = undefined;
        c.lib.createJob({ story: s.slug });
      };
      if (mode === "sweep") expect((await c.lib.sweepWork()).removed).toBe(0);
      else expect(await c.lib.cleanCache()).toMatchObject({ removed: 0, active: 1 });
      expect(existsSync(dir)).toBe(true);
      expect(existsSync(trash()) ? readdirSync(trash()) : []).toEqual([]);
    }
  });

  test("a job added after the check but before the rename only costs a re-synthesis", async () => {
    let hook: (() => void) | undefined;
    const { rename } = await import("node:fs/promises");
    await clocked({ rename: async (a, b) => { hook?.(); await rename(a, b); } });
    const { s, ids } = await story(1, false);
    await mkWork(ids[0]!, 500);
    hook = () => {
      hook = undefined;
      c.lib.createJob({ story: s.slug });
    };
    expect((await c.lib.sweepWork()).removed).toBe(1);
    const { summary } = await run(c.lib);
    expect(summary).toMatchObject({ done: 1, failed: 0 });
  });

  test("a rename that fails is skipped and counted; the other chapter is still cleaned", async () => {
    const { rename } = await import("node:fs/promises");
    await clocked({
      rename: async (a, b) => {
        if (a.endsWith(`${sep}.work${sep}${bad}`)) throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
        await rename(a, b);
      },
    });
    const { ids } = await story(2, false);
    const badDir = await mkWork(ids[0]!, 500);
    const okDir = await mkWork(ids[1]!, 500);
    bad = ids[0]!;
    const r = await c.lib.sweepWork();
    expect(r).toMatchObject({ removed: 1, skipped: 1 });
    expect(existsSync(badDir)).toBe(true);
    expect(existsSync(okDir)).toBe(false);
    expect(c.lib.chapterRow(ids[0]!).work_used_at).toBe(t - 500 * H);
  });

  test("a half-done delete is finished by retryPending", async () => {
    let failing = true;
    const { rm } = await import("node:fs/promises");
    await clocked({ rm: async (p) => { if (failing) throw new Error("EBUSY"); await rm(p, { recursive: true, force: true }); } });
    const { ids } = await story(1, false);
    await mkWork(ids[0]!, 500);
    expect((await c.lib.sweepWork()).removed).toBe(1);
    expect(c.lib.db.all("SELECT path FROM pending_deletes")).toHaveLength(1);
    expect(existsSync(join(c.lib.root, ".work", String(ids[0])))).toBe(false);
    expect(readdirSync(trash())).toHaveLength(1);
    failing = false;
    expect(await c.lib.retryPending()).toEqual([]);
    expect(readdirSync(trash())).toHaveLength(0);
    expect(c.lib.db.all("SELECT path FROM pending_deletes")).toHaveLength(0);
  });

  test("entries that are not chapters are ignored; a stale .trash is emptied", async () => {
    await clocked();
    const { mkdir, writeFile } = await import("node:fs/promises");
    await mkdir(join(trash(), "old-1"), { recursive: true });
    await mkdir(join(c.lib.root, ".work", ".other"), { recursive: true });
    await writeFile(join(c.lib.root, ".work", "file.txt"), "x");
    const abc = await mkWork("abc");
    const r = await c.lib.sweepWork();
    expect(r.removed).toBe(1);
    expect(existsSync(abc)).toBe(false);
    expect(existsSync(join(c.lib.root, ".work", "file.txt"))).toBe(true);
    expect(existsSync(join(c.lib.root, ".work", ".other"))).toBe(true);
    expect(readdirSync(trash())).toHaveLength(0);
    expect(await c.lib.cacheInfo()).toMatchObject({ removable: 0, active: 0 });
  });

  test("an orphan dir is removed; a chapter with no work_used_at uses the dir's mtime", async () => {
    await clocked();
    const { utimes } = await import("node:fs/promises");
    const { ids } = await story(2, false);
    const orphan = await mkWork(9999);
    const stale = await mkWork(ids[0]!);
    const fresh = await mkWork(ids[1]!);
    await utimes(stale, new Date(t - 100 * H), new Date(t - 100 * H));
    await utimes(fresh, new Date(t - 1 * H), new Date(t - 1 * H));
    const r = await c.lib.sweepWork();
    expect(r.removed).toBe(2);
    expect(existsSync(orphan)).toBe(false);
    expect(existsSync(stale)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
  });

  test("two concurrent sweeps do not double count or fail", async () => {
    await clocked();
    const { ids } = await story(3, false);
    for (const id of ids) await mkWork(id, 500);
    const [a, b] = await Promise.all([c.lib.sweepWork(), c.lib.sweepWork()]);
    expect(a.removed + b.removed).toBe(3);
    expect(a.freedBytes + b.freedBytes).toBe(300);
  });

  test("two libraries sweeping at once count a folder once even when rename follows the folder (Windows)", async () => {
    // Windows renames through an open handle: a second rename of the same folder, opened before the first one
    // finished, moves it again from wherever it went instead of failing with ENOENT.
    const { rename } = await import("node:fs/promises");
    const handles = new Map<string, { at: string }>();
    const fsOps: LibraryOptions["fsOps"] = {
      rename: async (from, to) => {
        // "Open" the folder when the call starts; the handle keeps pointing at it wherever it moves.
        const open = handles.get(from);
        const h = open ?? { at: from };
        if (!open) {
          if (!existsSync(from)) await rename(from, to); // ENOENT, as Windows would say
          handles.set(from, h);
        }
        await new Promise((r) => setTimeout(r, 5));
        await rename(h.at, to);
        h.at = to;
      },
    };
    await clocked(fsOps);
    const { ids } = await story(3, false);
    for (const id of ids) await mkWork(id, 500);
    // A second Library on the same folder stands for another process: nothing in memory is shared.
    const other = openLibrary(c.lib.root, { now: () => t, fsOps, processName: "other" });
    try {
      const [a, b] = await Promise.all([c.lib.sweepWork(), other.sweepWork()]);
      expect(a.removed + b.removed).toBe(3);
      expect(a.freedBytes + b.freedBytes).toBe(300);
      expect(readdirSync(join(c.lib.root, ".work", ".claims"))).toEqual([]);
    } finally {
      other.close();
    }
  });

  test("a clock going backwards does not expire a chapter", async () => {
    await clocked();
    const { ids } = await story(1, false);
    const dir = await mkWork(ids[0]!, -10);
    expect((await c.lib.sweepWork()).removed).toBe(0);
    expect(existsSync(dir)).toBe(true);
  });

  test("keep hours 0 clears every inactive cache at the next sweep", async () => {
    await clocked();
    const { ids } = await story(2, false);
    const a = await mkWork(ids[0]!, 0);
    const b = await mkWork(ids[1]!, 0);
    expect((await c.lib.sweepWork()).removed).toBe(0);
    c.lib.setSettings({ workKeepHours: 0 });
    expect((await c.lib.sweepWork()).removed).toBe(2);
    expect(existsSync(a) || existsSync(b)).toBe(false);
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
    let started!: () => void, open!: () => void;
    const called = new Promise<void>((r) => (started = r));
    const gate = new Promise<void>((r) => (open = r));
    const fake = new FakeProvider();
    const synthesize = fake.synthesize.bind(fake);
    fake.synthesize = async (...a) => (started(), await gate, synthesize(...a));
    const first = run(c.lib, fake);
    try {
      // the first run holds the lock and is in the middle of a chapter; if it ends before that, fail now and say so
      await Promise.race([called, first.then(({ summary }) => { throw new Error(`the first run ended before calling the provider: ${JSON.stringify(summary)}`); })]);
      const other = (await import("./library")).openLibrary(c.lib.root, c.lib.opts);
      try {
        await expect(runQueue(other, { provider: new FakeProvider(), tools: { ffmpeg: "x", ffprobe: "x" } })).rejects.toBeInstanceOf(Busy);
      } finally {
        other.close();
      }
    } finally {
      open();
      await first.catch(() => {});
    }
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
    expect((await c.lib.showStory(b.slug)).chapterList[0]!.state).toBe("chua-co-audio");
    expect((await c.lib.showStory(a.slug)).chapterList[0]!.state).toBe("co-audio");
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

  test("override records effective provider: audio made through the fake provider is still the story's pair", async () => {
    const s = await oneChapter("A", { provider: "azure", voice: "fake-vi" });
    await run(c.lib, new FakeProvider());
    expect(c.lib.db.get("SELECT audio_provider AS p, audio_voice AS v FROM chapters")).toEqual({ p: "azure", v: "fake-vi" });
    expect((await c.lib.showStory(s.slug)).chapterList[0]).toMatchObject({ state: "co-audio", reasons: [] });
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

describe("cache leftovers after renders (spec dot3 F5, F6)", () => {
  const hashDirs = async (id: number) => (await readdir(c.lib.workDir(id), { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);

  test("re-rendering after the text changed leaves one hash folder; foreign names are kept", async () => {
    const { mkdir, writeFile } = await import("node:fs/promises");
    const { s, ids } = await story(1);
    await run(c.lib);
    for (const n of [1, 2]) {
      await c.lib.updateChapter(ids[0]!, await textFile(c.dir, `edit${n}.txt`, chapterText(1, `Sửa lần ${n}. `)));
      c.lib.createJob({ story: s.slug });
      await run(c.lib);
    }
    await mkdir(join(c.lib.workDir(ids[0]!), "keep-me"), { recursive: true });
    await writeFile(join(c.lib.workDir(ids[0]!), "note.txt"), "x");
    expect((await hashDirs(ids[0]!)).filter((d) => /^[0-9a-f]{16}$/.test(d))).toHaveLength(1);
    expect(await hashDirs(ids[0]!)).toContain("keep-me");
    expect(existsSync(join(c.lib.workDir(ids[0]!), "note.txt"))).toBe(true);
  });

  test("pruneStaleHashDirs removes only 16-hex folders other than the kept one", async () => {
    const { mkdir } = await import("node:fs/promises");
    const { ids } = await story(1, false);
    const w = c.lib.workDir(ids[0]!);
    for (const d of ["aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb", "keep-me"]) await mkdir(join(w, d), { recursive: true });
    await expect(c.lib.pruneStaleHashDirs(ids[0]!, join(w, "aaaaaaaaaaaaaaaa"))).resolves.toBe(1);
    expect((await hashDirs(ids[0]!)).sort()).toEqual(["aaaaaaaaaaaaaaaa", "keep-me"]);
  });

  test("pruneStaleHashDirs never throws when a removal fails", async () => {
    const { mkdir } = await import("node:fs/promises");
    await c.cleanup();
    c = await makeLibrary({ fsOps: { rm: async () => { throw new Error("EBUSY"); } } });
    const { ids } = await story(1, false);
    const w = c.lib.workDir(ids[0]!);
    for (const d of ["aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb"]) await mkdir(join(w, d), { recursive: true });
    await expect(c.lib.pruneStaleHashDirs(ids[0]!, join(w, "aaaaaaaaaaaaaaaa"))).resolves.toBe(0);
    expect((await hashDirs(ids[0]!)).sort()).toEqual(["aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb"]);
  });

  /** Makes publish throw: `out/` becomes a plain file. */
  async function breakOut(slug: string) {
    const { rm, writeFile } = await import("node:fs/promises");
    await rm(c.lib.outDir(slug), { recursive: true, force: true });
    await writeFile(c.lib.outDir(slug), "not a folder");
  }

  test("a publish that fails removes audio.mp3/.srt but keeps the chunks (keep hours 48)", async () => {
    const { s, ids } = await story(1);
    await breakOut(s.slug);
    const { summary } = await run(c.lib);
    expect(summary).toMatchObject({ done: 0, failed: 1 });
    expect(existsSync(join(c.lib.workDir(ids[0]!), "audio.mp3"))).toBe(false);
    expect(existsSync(join(c.lib.workDir(ids[0]!), "audio.srt"))).toBe(false);
    expect(await hashDirs(ids[0]!)).toHaveLength(1);
  });

  test("a failed chapter with keep hours 0 loses its whole work folder and snapshot flags", async () => {
    c.lib.setSettings({ workKeepHours: 0 });
    const { s, ids } = await story(1);
    await breakOut(s.slug);
    const { summary } = await run(c.lib);
    expect(summary).toMatchObject({ failed: 1 });
    expect(existsSync(c.lib.workDir(ids[0]!))).toBe(false);
    expect(c.lib.chapterRow(ids[0]!)).toMatchObject({ work_complete: 0, work_used_at: null });
  });

  test("an interrupted run removes nothing", async () => {
    const { ids } = await story(1, true, "Truyện thử", true);
    const ctl = new AbortController();
    const fake = new FakeProvider({ maxChunkChars: 60, onCall: () => { if (fake.calls.length === 3) ctl.abort(); } });
    await run(c.lib, fake, { signal: ctl.signal });
    expect(existsSync(c.lib.workDir(ids[0]!))).toBe(true);
    expect(await hashDirs(ids[0]!)).toHaveLength(1);
  });
});

describe("chapters without text", () => {
  const strip = async (slug: string, id: number) => {
    const { rm } = await import("node:fs/promises");
    await rm(c.lib.textPath(slug, id), { force: true });
    c.lib.db.run("UPDATE chapters SET fetch_state = 'chua-tai', text_hash = '' WHERE id = ?", id);
  };

  test("range and missing jobs skip chapters without text and count them", async () => {
    const { s, ids } = await story(5, false);
    await strip(s.slug, ids[1]!);
    await strip(s.slug, ids[3]!);
    const j = c.lib.createJob({ story: s.slug, range: { from: 1, to: 5 } });
    expect(j.chapters).toEqual([ids[0], ids[2], ids[4]]);
    expect(j.noText).toBe(2);
    expect(j.alreadyDone).toBe(0);
    expect(() => c.lib.createJob({ story: s.slug, chapters: [ids[1]!] })).toThrow(/chưa có nội dung/);
  });

  test("missing and whole-story jobs report noText; all without text is an InputError", async () => {
    const { s, ids } = await story(2, false);
    await strip(s.slug, ids[0]!);
    expect(c.lib.createJob({ story: s.slug, missing: true }).noText).toBe(1);
    await strip(s.slug, ids[1]!);
    expect(() => c.lib.createJob({ story: s.slug, range: { from: 1, to: 2 } })).toThrow(/chưa có nội dung/);
    expect(() => c.lib.createJob({ story: s.slug })).toThrow(/chưa có nội dung/);
    expect(() => c.lib.createJob({ story: s.slug, missing: true })).toThrow(/chưa có nội dung/);
    expect(() => c.lib.createJob({ story: s.slug, chapters: [ids[0]!] })).toThrow(InputError);
  });

  test("a range job over 3635 chapters is created in under a second", async () => {
    let built = 0;
    const own = await makeLibrary({ voiceProvider: () => (built++, new FakeProvider()) });
    try {
      const lib = own.lib;
      const s = await lib.addStory({ name: "Dài" });
      const story = lib.storyRow(s.slug);
      lib.db.tx(() => {
        for (let i = 1; i <= 3635; i++) {
          lib.db.run(
            "INSERT INTO chapters (story_id, position, title, text_hash, created_at, updated_at, work_text_hash, work_provider, work_voice, work_rate, work_cache_key) VALUES (?, ?, ?, ?, 1, 1, ?, 'edge', 'vi-VN-HoaiMyNeural', 1, 'k')",
            story.id, i, `Chương ${i}`, `h${i}`, `h${i}`,
          );
        }
      });
      const { mkdir } = await import("node:fs/promises");
      for (const r of lib.db.all("SELECT id FROM chapters WHERE position <= 3")) await mkdir(lib.workDir(r.id as number), { recursive: true });
      const t0 = performance.now();
      const j = lib.createJob({ story: s.slug, range: { from: 1, to: 3635 } });
      const ms = performance.now() - t0;
      expect(j.chapters.length).toBe(3635);
      expect(ms).toBeLessThan(1000);
      expect(built).toBe(1); // one provider for the whole run, not one per chapter
    } finally {
      await own.cleanup();
    }
  });
});

describe("pause levels", () => {
  const P = { sentence: 450, paragraph: 650, scene: 1200 };
  /** Runs one story of `n` chapters through the queue, returning the duration of each chapter by its position. */
  async function durations(n: number, o: Parameters<typeof run>[2], fake = new FakeProvider({ tone: true })) {
    const { s, ids } = await story(n, false, "Truyện thử", true);
    c.lib.createJob({ story: s.slug, chapters: ids });
    const r = await run(c.lib, fake, o);
    const d = r.events.flatMap((e) => (e.event === "chapter-done" ? [e.durationS] : []));
    return { s, ids, d, fake };
  }

  test("a story using edge gets the edge levels; null keeps the pauses as read", async () => {
    const seen: string[] = [];
    const short = await durations(1, { pausesFor: (id) => (seen.push(id), P) });
    expect(seen).toEqual(["edge"]);
    await c.cleanup();
    c = await makeLibrary();
    const kept = await durations(1, { pausesFor: () => null });
    expect(kept.d[0]!).toBeGreaterThan(short.d[0]!);
  });

  test("the levels are read again for each chapter of one job", async () => {
    let n = 0;
    const { d } = await durations(2, { pausesFor: () => (n++ === 0 ? null : P) });
    expect(n).toBe(2);
    expect(d[1]!).toBeLessThan(d[0]!);
  });

  test("changing the levels after a render leaves the chapter co-audio with its voice kept; a new render does not call the provider", async () => {
    const fake = new FakeProvider({ tone: true });
    const { s, ids, d } = await durations(1, { pausesFor: () => null }, fake);
    const list = async () => (await c.lib.showStory(s.slug)).chapterList[0]!;
    expect(await list()).toMatchObject({ state: "co-audio", voiceCache: "san-sang" });
    const calls = fake.calls.length;
    c.lib.createJob({ story: s.slug, chapters: ids });
    const r = await run(c.lib, fake, { pausesFor: () => P });
    expect(fake.calls.length).toBe(calls);
    const d2 = r.events.flatMap((e) => (e.event === "chapter-done" ? [e.durationS] : []));
    expect(d2[0]!).toBeLessThan(d[0]!);
    expect(await list()).toMatchObject({ state: "co-audio", voiceCache: "san-sang" });
  });
});
