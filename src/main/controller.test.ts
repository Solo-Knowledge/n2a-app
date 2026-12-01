import { existsSync } from "node:fs";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type Library, openLibrary, runQueue } from "../core/library/index";
import { FONT, getTools, chapterText } from "../core/library/test-helpers";
import { FakeProvider } from "../core/providers/fake";
import type { AppEvent } from "../shared/ipc";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { Controller, type WorkerHandle } from "./controller";

let dir: string;
let events: AppEvent[];
let launches: number;
let opened: string[];
let openError: string;
let ctl: Controller;

/** A "worker" that runs the real queue in-process with the fake provider. */
function inProcessWorker(libPath: string): WorkerHandle {
  launches++;
  const ac = new AbortController();
  const lib: Library = openLibrary(libPath, { processName: "app" });
  const exited = (async () => {
    try {
      await runQueue(lib, { provider: new FakeProvider(), tools: await getTools(), signal: ac.signal, pollMs: 50, convert: { backoffMs: 0, sleep: async () => {} } });
    } finally {
      lib.close();
    }
  })();
  return { stop: () => ac.abort(), exited };
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "n2a-app-"));
  events = [];
  launches = 0;
  opened = [];
  openError = "";
  ctl = new Controller({
    env: { N2A_CONFIG_DIR: join(dir, "cfg") },
    libraryOptions: () => ({ tools: getTools, fontPath: FONT, voiceProvider: () => new FakeProvider() }),
    launchWorker: (p) => inProcessWorker(p),
    emit: (e) => events.push(e),
    dialogs: {
      pickFolder: async () => null,
      pickTextFiles: async () => null,
      pickImage: async () => null,
      openFolder: async (p) => {
        opened.push(p);
        return openError;
      },
    },
    pollMs: 100_000,
  });
});
afterEach(async () => {
  await ctl.shutdown();
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const call = async (name: string, ...args: unknown[]) => {
  const r = await ctl.invoke(name, args);
  if (!r.ok) throw new Error(r.error.message);
  return r.value as any;
};

async function files(...names: string[]) {
  const out: string[] = [];
  for (const n of names) {
    const p = join(dir, n);
    await writeFile(p, chapterText(Number.parseInt(n, 10)), "utf8");
    out.push(p);
  }
  return out;
}

test("no library yet, then choose one", async () => {
  await ctl.start();
  expect(await call("appState")).toEqual({ kind: "none" });
  await call("chooseLibrary", join(dir, "lib"));
  expect((await call("appState")).kind).toBe("ready");
  // a new controller on the same config finds it again
  await ctl.shutdown();
  await ctl.start();
  expect((await call("appState")).kind).toBe("ready");
});

test("a library folder that vanished is reported, not a crash", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await ctl.shutdown();
  await rm(join(dir, "lib"), { recursive: true, force: true });
  await ctl.start();
  expect(await call("appState")).toEqual({ kind: "missing", path: join(dir, "lib") });
  const r = await ctl.invoke("overview", []);
  expect(r.ok).toBe(false);
});

test("a library written by a newer n2a is refused without writing", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  ctl.requireLibrary().db.run("PRAGMA user_version = 99");
  await ctl.shutdown();
  await ctl.start();
  expect((await call("appState")).kind).toBe("too-new");
});

test("chapters added in natural file order; bad files are reported and the rest still go in", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await call("setAutoJob", false);
  await call("addStory", { name: "Truyện A" });
  const paths = await files("10.txt", "2.txt", "1.txt", "11.txt", "3.txt");
  const bad = join(dir, "bad.txt");
  await writeFile(bad, Buffer.from([0xff, 0xfe, 0xfd, 0x80]));
  const r = await call("addChapters", "truyen-a", [...paths, bad]);
  expect(r.added.map((a: any) => a.file)).toEqual(["1.txt", "2.txt", "3.txt", "10.txt", "11.txt"]);
  expect(r.rejected.map((a: any) => a.file)).toEqual(["bad.txt"]);
  const story = await call("story", "truyen-a");
  expect(story.chapterList.map((c: any) => c.position)).toEqual([1, 2, 3, 4, 5]);
});

test("auto job runs by itself; edit makes it outdated; redo creates a one-chapter job", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await call("addStory", { name: "Truyện A" });
  await call("addChapters", "truyen-a", await files("1.txt", "2.txt"));
  await ctl.tick();
  expect(launches).toBe(1);
  await ctl.stopWorker();
  // the first tick may have been cut short only by stopWorker after finishing; run the rest to completion
  await ctl.tick();
  while (ctl.workerRunning) await new Promise((r) => setTimeout(r, 50));
  let story = await call("story", "truyen-a");
  if (story.chapterList.some((c: any) => c.state !== "co-video")) {
    await ctl.tick();
    while (ctl.workerRunning) await new Promise((r) => setTimeout(r, 50));
    story = await call("story", "truyen-a");
  }
  expect(story.chapterList.map((c: any) => c.state)).toEqual(["co-video", "co-video"]);

  const id = story.chapterList[0].id;
  await call("updateChapterText", id, chapterText(1, "Thêm chữ mới. "));
  story = await call("story", "truyen-a");
  expect(story.chapterList[0]).toMatchObject({ state: "lech", reasons: ["noi-dung"] });

  const job = await call("createJob", "truyen-a", [id]);
  expect(job.chapters).toEqual([id]);
  const again = await ctl.invoke("createJob", ["truyen-a", [id]]);
  expect(again.ok).toBe(false); // already in an unfinished job
  expect(await readdir(join(dir, "lib", "truyen-a", "out"))).toHaveLength(4);
});

test("previews warn before a change makes videos outdated", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await call("addStory", { name: "Truyện A" });
  await call("addChapters", "truyen-a", await files("1.txt"));
  await ctl.stopWorker();
  while (ctl.workerRunning) await new Promise((r) => setTimeout(r, 50));
  const lib = ctl.requireLibrary();
  await runQueue(lib, { provider: new FakeProvider(), tools: await getTools(), pollMs: 50, convert: { backoffMs: 0, sleep: async () => {} } });
  expect(await call("previewStory", "truyen-a", { rate: 1.5 })).toEqual({ affectedChapters: 1 });
  expect(await call("previewStory", "truyen-a", {})).toEqual({ affectedChapters: 0 });
  expect(await call("previewDefaults", { rate: 1.2 })).toMatchObject({ affectedChapters: 1, affectedStories: 1 });
  await mkdir(join(dir, "x"), { recursive: true });
  expect((await call("cacheInfo")).freedBytes).toBeGreaterThanOrEqual(0);
});

test("pause stops the worker and survives reopening", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await call("addStory", { name: "Truyện A" });
  await call("pauseQueue");
  await call("addChapters", "truyen-a", await files("1.txt"));
  await ctl.tick();
  expect(launches).toBe(0);
  await ctl.shutdown();
  await ctl.start();
  expect((await call("queueStatus")).paused).toBe(true);
  await call("resumeQueue");
  await ctl.tick();
  expect(launches).toBe(1);
});

test("openStoryFolder opens the story's out folder, even before any video", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await call("addStory", { name: "Truyện A" });
  const p = await call("openStoryFolder", "truyen-a");
  expect(opened).toEqual([join(dir, "lib", "truyen-a", "out")]);
  expect(p).toBe(opened[0]);
  expect(existsSync(p)).toBe(true);
});

test("openStoryFolder reports the system's error when the folder cannot be opened", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await call("addStory", { name: "Truyện A" });
  openError = "No application";
  const r = await ctl.invoke("openStoryFolder", ["truyen-a"]);
  expect(r).toMatchObject({ ok: false, error: { message: "Không mở được thư mục: No application" } });
});

test("openStoryFolder for an unknown story fails and opens nothing", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  expect((await ctl.invoke("openStoryFolder", ["khong-co"])).ok).toBe(false);
  expect(opened).toEqual([]);
});

test("the old player calls are gone", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  for (const name of ["playInfo", "adjacentChapter", "resume", "savePosition", "playerIdle"]) {
    const r = await ctl.invoke(name, [1]);
    expect(r.ok ? "" : r.error.message).toMatch(/Lệnh không hợp lệ/);
  }
});
