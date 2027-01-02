import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir, readdir, readFile, truncate, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Library, openLibrary, type QueueEvent, readConfiguredLibrary, runQueue } from "../core/library/index";
import { makeMedia } from "../core/media/test-media";
import { FONT, getTools, chapterText } from "../core/library/test-helpers";
import { PermanentProviderError, type TTSProvider } from "../core/providers/base";
import { readCustomProvider } from "../core/providers/config";
import { FakeProvider } from "../core/providers/fake";
import { FakeImageProvider, FakeTextProvider, solidPng } from "../core/ai/index";
import { FakeImageGenerator } from "../core/providers/fake-image";
import { FakeTextGenerator } from "../core/providers/fake-text";
import type { AppEvent } from "../shared/ipc";
import { testNet } from "../core/sources/test-http";
import type { GateEvent } from "../core/sources/gate";
import { HOME_IP } from "../core/sources/history";
import { sourceLimit } from "../core/sources/config";
import type { Source, SourceCtx } from "../core/sources/types";
import type { CheckResult } from "../core/proxy/check";
import type { ProxyLine } from "../core/proxy/parse";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { MAX_PREVIEW_BYTES, readImageDataUrl, sniffImage } from "./api";
import { SourceLayoutChanged, SourceLimited, SourceTransient } from "../core/sources/errors";
import { Controller, type StopNotice, type WorkerHandle, WORKER_FAIL_LIMIT } from "./controller";
import { OpLog } from "./oplog";
import { Updates, type UpdateBackend } from "./updater";

// scanStale goes through this hook so a test can hold the background text scan open.
const scanHook = vi.hoisted(() => ({ before: null as null | ((signal?: AbortSignal) => Promise<void>) }));
vi.mock("../core/library/text-rules", async (orig) => {
  const m = await orig<typeof import("../core/library/text-rules")>();
  return {
    ...m,
    scanStale: async (lib: any, o?: { signal?: AbortSignal }) => {
      await scanHook.before?.(o?.signal);
      return m.scanStale(lib, o);
    },
  };
});

let dir: string;
let events: AppEvent[];
let launches: number;
let launchedPaths: string[];
let opened: string[];
let openError: string;
let openedUrls: string[];
let ctl: Controller;
/** What the app asked the provider factory for, and the provider it got back (tests swap `makeProvider`). */
let created: { kind: "tts" | "image" | "text"; id: string; draft: unknown }[];
let fake: FakeProvider;
let makeProvider: () => TTSProvider;
let fakeImage: FakeImageGenerator;
let imageNote: string | null;
let fakeText: FakeTextGenerator;
const cfgEnv = () => ({ N2A_CONFIG_DIR: join(dir, "cfg") });
let imageGate: Promise<void> = Promise.resolve();
/** How many times the image provider was called. */
let imageCalls = 0;
/** What the settings-file dialogs answer (null = the user cancelled) and the name the save dialog was offered. */
let settingsOpen: string | null;
let settingsSave: string | null;
let savedName: string | null;
let videoPick: string[] | null;
let proxyPick: string | null;

const logDir = () => join(dir, "cfg", "logs");
const logText = () => (existsSync(join(logDir(), "n2a.log")) ? readFileSync(join(logDir(), "n2a.log"), "utf8") : "");

/** A "worker" that runs the real queue in-process with the fake provider. */
function inProcessWorker(libPath: string, onEvent?: (e: QueueEvent) => void): WorkerHandle {
  launches++;
  launchedPaths.push(libPath);
  const ac = new AbortController();
  const lib: Library = openLibrary(libPath, { processName: "app" });
  const exited = (async () => {
    try {
      await runQueue(lib, { provider: new FakeProvider(), tools: await getTools(), signal: ac.signal, pollMs: 50, onEvent, convert: { backoffMs: 0, sleep: async () => {} } });
    } finally {
      lib.close();
    }
  })();
  return { stop: () => ac.abort(), exited };
}

beforeEach(async () => {
  scanHook.before = null;
  dir = await mkdtemp(join(tmpdir(), "n2a-app-"));
  events = [];
  launches = 0;
  launchedPaths = [];
  opened = [];
  openError = "";
  openedUrls = [];
  created = [];
  fake = new FakeProvider();
  makeProvider = () => fake;
  imageGate = Promise.resolve();
  imageCalls = 0;
  settingsOpen = null;
  settingsSave = null;
  savedName = null;
  videoPick = null;
  proxyPick = null;
  fakeImage = new FakeImageGenerator();
  imageNote = null;
  fakeText = new FakeTextGenerator();
  ctl = new Controller({
    env: cfgEnv(),
    providers: {
      tts: (id, draft) => {
        created.push({ kind: "tts", id, draft });
        return makeProvider();
      },
      image: (id, draft) => {
        created.push({ kind: "image", id, draft });
        return Object.assign(fakeImage, { testConnection: async () => ({ note: imageNote }) });
      },
      text: (id, draft) => {
        created.push({ kind: "text", id, draft });
        return fakeText;
      },
    },
    libraryOptions: () => ({
      tools: getTools,
      fontPath: FONT,
      voiceProvider: () => new FakeProvider(),
      textProvider: () => new FakeTextProvider(),
      // a test may hold the image call open with `imageGate`
      imageProvider: () => new FakeImageProvider({ images: async (n) => (imageCalls++, await imageGate, Array.from({ length: n }, () => solidPng(16, 9))) }),
    }),
    launchWorker: (p, onEvent) => inProcessWorker(p, onEvent),
    emit: (e) => events.push(e),
    dialogs: {
      pickFolder: async () => null,
      pickTextFiles: async () => null,
      pickImage: async () => null,
      pickVideoFiles: async () => videoPick,
      pickSoundFiles: async () => null,
      pickSettingsFile: async () => settingsOpen,
      pickProxyFile: async () => proxyPick,
      saveSettingsFile: async (name) => {
        savedName = name;
        return settingsSave;
      },
      openUrl: async (url) => void openedUrls.push(url),
      openFolder: async (p) => {
        opened.push(p);
        return openError;
      },
    },
    pollMs: 100_000,
    log: new OpLog(logDir()),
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

test("AI calls: summary, prompt, covers as data URLs, discard; none of them emits 'changed'", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await call("setAutoJob", false);
  await call("addStory", { name: "Kiếm Lai", description: "Mở đầu." });
  await call("addChapters", "kiem-lai", await files("1.txt"));
  expect((await call("story", "kiem-lai")).description).toBe("Mở đầu.");
  events.length = 0;
  expect(await call("summarizeStory", "kiem-lai", "r0")).toEqual({ description: "Mô tả giả của truyện.", chaptersUsed: 1, truncated: false });
  expect(await call("coverPrompt", { name: "Kiếm Lai" })).toContain("“Kiếm Lai”");
  expect(await call("coverPrompt", { name: "Kiếm Lai", description: "Mô tả.", style: "tranh" })).toContain("Phong cách: tranh");
  const r = await call("generateCovers", { prompt: "p", count: 2 }, "r1");
  expect(r.images).toHaveLength(2);
  for (const img of r.images) {
    expect(img.dataUrl.startsWith("data:image/png;base64,")).toBe(true);
    expect(existsSync(img.path)).toBe(true);
  }
  expect(await call("discardCovers", r.images.map((i: any) => i.path))).toEqual({ removed: 2 });
  expect(r.images.some((i: any) => existsSync(i.path))).toBe(false);
  await call("cancelAi", "khong-co");
  expect(events.filter((e) => e.type === "changed")).toEqual([]);
});

test("storyBackground is no longer a call, and a story has no background fields", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await call("addStory", { name: "Kiếm Lai" });
  await expect(call("storyBackground", "kiem-lai")).rejects.toThrow("Lệnh không hợp lệ: storyBackground");
  const story = await call("story", "kiem-lai");
  expect(Object.keys(story).filter((k) => k.startsWith("background"))).toEqual([]);
  const lib = openLibrary(join(dir, "lib"), { processName: "other" });
  try {
    expect(await readdir(lib.storyDir("kiem-lai"))).not.toContain("background.png");
  } finally {
    lib.close();
  }
});

test("imageData reads a picked image and refuses other files", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  events.length = 0;
  await writeFile(join(dir, "a.png"), solidPng(16, 9));
  await writeFile(join(dir, "a.txt"), "x");
  expect((await call("imageData", join(dir, "a.png"))).startsWith("data:image/png;base64,")).toBe(true);
  await expect(call("imageData", join(dir, "a.txt"))).rejects.toThrow("JPG, PNG hoặc GIF");
  await expect(call("imageData", join(dir, "none.png"))).rejects.toThrow("Không đọc được ảnh");
  expect(events.filter((e) => e.type === "changed")).toEqual([]);
});

test("imageData refuses a folder, a named WebP and an image over the cap; a library image obeys the same rules", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await mkdir(join(dir, "d.png"));
  await expect(call("imageData", join(dir, "d.png"))).rejects.toThrow("Không đọc được ảnh");
  await writeFile(join(dir, "w.jpg"), Buffer.concat([Buffer.from("RIFF\0\0\0\0WEBP"), Buffer.alloc(8)]));
  await expect(call("imageData", join(dir, "w.jpg"))).rejects.toThrow("WebP chưa được hỗ trợ");
  await writeFile(join(dir, "big.png"), Buffer.alloc(MAX_PREVIEW_BYTES + 1));
  await expect(call("imageData", join(dir, "big.png"))).rejects.toThrow("tối đa 25 MB");
  await expect(readImageDataUrl(join(dir, "big.png"))).rejects.toThrow("tối đa 25 MB");
  await writeFile(join(dir, "ok.png"), solidPng(4, 4));
  expect((await readImageDataUrl(join(dir, "ok.png"))).startsWith("data:image/png;base64,")).toBe(true);
});

test.skipIf(process.platform === "win32")("imageData does not hang on a FIFO named .png", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  execFileSync("mkfifo", [join(dir, "pipe.png")]);
  await expect(call("imageData", join(dir, "pipe.png"))).rejects.toThrow("Không đọc được ảnh");
}, 5000);

test("sniffImage knows PNG, JPEG and GIF by their first bytes and nothing else", () => {
  expect(sniffImage(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d]))).toBe("image/png");
  expect(sniffImage(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
  expect(sniffImage(Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39]))).toBe("image/gif");
  expect(sniffImage(Buffer.from("RIFF\0\0\0\0WEBP"))).toBeNull();
  expect(sniffImage(Buffer.from("hello world!"))).toBeNull();
  expect(sniffImage(new Uint8Array())).toBeNull();
});

test("imageData refuses a WebP renamed .jpg and a file over the size cap without reading it", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await writeFile(join(dir, "w.jpg"), Buffer.from("RIFF\0\0\0\0WEBPVP8 "));
  await expect(call("imageData", join(dir, "w.jpg"))).rejects.toThrow("WebP chưa được hỗ trợ");
  await writeFile(join(dir, "ok.png"), solidPng(16, 9));
  expect((await call("imageData", join(dir, "ok.png"))).startsWith("data:image/png;base64,")).toBe(true);
  const big = join(dir, "big.png");
  await writeFile(big, solidPng(16, 9));
  const CAP = 25 * 1024 * 1024; // written out on purpose: changing the cap in api.ts must fail this test
  await truncate(big, CAP + 1); // sparse: reading it would be slow and heavy
  const t0 = Date.now();
  await expect(call("imageData", big)).rejects.toThrow("quá lớn");
  expect(Date.now() - t0).toBeLessThan(500);
  await truncate(big, CAP); // exactly the cap is still accepted
  expect((await call("imageData", big)).startsWith("data:image/png;base64,")).toBe(true);
});

test("generateCovers hands the 'only k/n' sentence to the renderer as `warning`, and null when complete", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  const full = await call("generateCovers", { prompt: "p", count: 2 }, "w1");
  expect(full.warning).toBeNull();
  await call("discardCovers", full.images.map((i: any) => i.path));
  // an image that cannot be read comes back as one fewer
  (ctl.library as any).opts.imageProvider = () => new FakeImageProvider({ images: () => [new Uint8Array([1, 2, 3]), solidPng(16, 9)] });
  const part = await call("generateCovers", { prompt: "p", count: 2 }, "w2");
  expect(part.images).toHaveLength(1);
  expect(part.warning).toContain("Chỉ tạo được 1/2 ảnh");
  await call("discardCovers", part.images.map((i: any) => i.path));
});

test("cancelAi stops a cover call that is still running", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  let open!: () => void;
  imageGate = new Promise((r) => (open = r));
  const p = ctl.invoke("generateCovers", [{ prompt: "p", count: 1 }, "r2"]);
  try {
    await vi.waitFor(() => expect(imageCalls).toBe(1), { timeout: 5000 });
    await call("cancelAi", "r2");
  } finally {
    open();
  }
  expect(await p).toEqual({ ok: false, error: { code: "ProcessingError", message: "Đã huỷ." } });
  const tmp = join(dir, "lib", ".cover-tmp");
  expect(existsSync(tmp) ? await readdir(tmp) : []).toEqual([]);
});

test("generateCovers checks its input", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  const bad = await ctl.invoke("generateCovers", [{ prompt: "p", count: "2" }, "r3"]);
  expect(bad).toMatchObject({ ok: false, error: { code: "InputError" } });
});

test("opening a library clears covers left over for more than a day", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  const { images } = await call("generateCovers", { prompt: "p", count: 1 }, "r4");
  const { utimes } = await import("node:fs/promises");
  const old = new Date(Date.now() - 2 * 86_400_000);
  await utimes(images[0].path, old, old);
  await ctl.shutdown();
  await ctl.start();
  expect(existsSync(images[0].path)).toBe(false);
});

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

test("a pre-phase-5 library gives appState too-old", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  ctl.requireLibrary().db.run("PRAGMA user_version = 8");
  await ctl.shutdown();
  await ctl.start();
  expect(await call("appState")).toEqual({ kind: "too-old", path: join(dir, "lib") });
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

test("storyPage returns one page of chapters and checks the filter", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await call("setAutoJob", false);
  await call("addStory", { name: "Truyện A" });
  await call("addChapters", "truyen-a", await files("1.txt", "2.txt"));
  const r = await call("storyPage", "truyen-a", "all", 1, 50);
  expect(r.chapters.map((c: any) => c.position)).toEqual([1, 2]);
  expect(r.counts.total).toBe(2);
  expect(r.thumbnailRev).toBeGreaterThan(0);
  expect(await call("chapterIds", "truyen-a", "todo")).toHaveLength(2);
  expect(await call("rangePreview", "truyen-a", 1, 2)).toEqual({ ok: true, todo: 2, done: 0 });
  expect((await call("storyChapter", "truyen-a", 2)).position).toBe(2);
  await expect(call("storyPage", "truyen-a", "xyz", 1, 50)).rejects.toThrow("Bộ lọc không hợp lệ.");
});

test("openSourcePage opens only the stored web address of a story", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await call("addStory", { name: "Truyện A", sourceUrl: "https://example.test/a/" });
  await call("addStory", { name: "Truyện B", sourceUrl: "file:///etc/passwd" });
  await call("openSourcePage", "truyen-a", null);
  expect(openedUrls).toEqual(["https://example.test/a/"]);
  await expect(call("openSourcePage", "truyen-b", null)).rejects.toThrow("Không có địa chỉ web để mở.");
  expect(openedUrls).toHaveLength(1);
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
  if (story.chapterList.some((c: any) => c.state !== "co-audio")) {
    await ctl.tick();
    while (ctl.workerRunning) await new Promise((r) => setTimeout(r, 50));
    story = await call("story", "truyen-a");
  }
  expect(story.chapterList.map((c: any) => c.state)).toEqual(["co-audio", "co-audio"]);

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

test("createRangeJob goes through to the library", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await call("setAutoJob", false);
  await call("addStory", { name: "Truyện A" });
  await call("addChapters", "truyen-a", await files("1.txt", "2.txt", "3.txt"));
  const ids: number[] = (await call("story", "truyen-a")).chapterList.map((c: any) => c.id);
  const job = await call("createRangeJob", "truyen-a", 2, 3);
  expect(job).toMatchObject({ chapters: [ids[1], ids[2]], skipped: [], alreadyDone: 0 });
  const bad = await ctl.invoke("createRangeJob", ["truyen-a", 0, 2]);
  expect(bad.ok).toBe(false);
  expect(!bad.ok && bad.error.message).toBe("Khoảng chương không hợp lệ: 0–2 (truyện có 3 chương).");
  expect((await ctl.invoke("createRangeJob", ["truyen-a", "1", 2])).ok).toBe(false);
  expect((await ctl.invoke("createRangeJob", [42, 1, 2])).ok).toBe(false);
});

test("previews warn before a change makes audio outdated", async () => {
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

test("openStoryFolder opens the story's out folder, even before any audio", async () => {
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

// ---- providers (spec 2026-12-03-provider-custom: Cài đặt › Provider) ----

const ttsForm = (o: Record<string, unknown> = {}) => ({
  label: "Gateway local",
  baseUrl: "http://localhost:20128/v1/",
  apiKey: "sk-1",
  model: "",
  extra: { response_format: "mp3" },
  voices: ["alloy", "nova"],
  maxChunkChars: 4000,
  ...o,
});
const imageForm = (o: Record<string, unknown> = {}) => ({
  label: "Gemini ảnh",
  baseUrl: "http://localhost:20128/v1",
  apiKey: "",
  model: "ag/gemini-3.1-flash-image",
  extra: { size: "auto" },
  ...o,
});

test("createProvider saves a TTS entry; providers() lists it after Edge without its key", async () => {
  const { id } = await call("createProvider", "tts", ttsForm());
  expect(id).toMatch(/^c-[a-z0-9]{6}$/);
  expect(readCustomProvider(id, cfgEnv())).toMatchObject({ kind: "tts", baseUrl: "http://localhost:20128/v1", apiKey: "sk-1", voices: ["alloy", "nova"] });
  const list = await call("providers");
  expect(list).toEqual([
    { id: "edge", kind: "tts", label: "Edge", builtin: true, configured: true, values: null, usedFor: null },
    {
      id,
      kind: "tts",
      label: "Gateway local",
      builtin: false,
      configured: true,
      values: { label: "Gateway local", baseUrl: "http://localhost:20128/v1", model: "", extra: { response_format: "mp3" }, hasKey: true, voices: ["alloy", "nova"], maxChunkChars: 4000 },
      usedFor: null,
    },
  ]);
  expect(JSON.stringify(list)).not.toContain("sk-1");
});

test("saveProvider: a blank key keeps the saved one, clearKey empties it, a typed key wins (review focus 3)", async () => {
  const { id } = await call("createProvider", "tts", ttsForm());
  await call("saveProvider", id, ttsForm({ apiKey: "", label: "Đổi tên" }));
  expect(readCustomProvider(id, cfgEnv())).toMatchObject({ apiKey: "sk-1", label: "Đổi tên" });
  await call("saveProvider", id, ttsForm({ apiKey: "", clearKey: true }));
  expect(readCustomProvider(id, cfgEnv())!.apiKey).toBe("");
  await call("saveProvider", id, ttsForm({ apiKey: " k2 ", clearKey: true }));
  expect(readCustomProvider(id, cfgEnv())!.apiKey).toBe("k2");
});

test("editing the baseUrl drops the saved key, in saveProvider and in the connection test (no key to a new address)", async () => {
  const { id } = await call("createProvider", "tts", ttsForm({ baseUrl: "http://a.example/v1" }));
  await call("saveProvider", id, ttsForm({ baseUrl: "http://a.example/v1/", apiKey: "" })); // same address (a trailing slash)
  expect(readCustomProvider(id, cfgEnv())!.apiKey).toBe("sk-1");
  await call("testProvider", id, "tts", ttsForm({ baseUrl: "http://b.example/v1", apiKey: "" }));
  expect((created.at(-1)!.draft as { apiKey: string }).apiKey).toBe("");
  await call("saveProvider", id, ttsForm({ baseUrl: "http://b.example/v1", apiKey: "" }));
  expect(readCustomProvider(id, cfgEnv())).toMatchObject({ baseUrl: "http://b.example/v1", apiKey: "" });
  await call("saveProvider", id, ttsForm({ baseUrl: "http://c.example/v1", apiKey: "fresh" })); // a typed key wins
  expect(readCustomProvider(id, cfgEnv())!.apiKey).toBe("fresh");
});

test("a reserved extra key, a bad URL or a bad kind is an InputError and saves nothing", async () => {
  const bad = await ctl.invoke("createProvider", ["tts", ttsForm({ extra: { voice: "x" } })]);
  expect(bad).toMatchObject({ ok: false, error: { code: "InputError" } });
  expect(bad.ok ? "" : bad.error.message).toContain("'voice'");
  expect((await ctl.invoke("createProvider", ["image", imageForm({ extra: { n: 4 } })])).ok).toBe(false);
  expect((await ctl.invoke("createProvider", ["tts", ttsForm({ baseUrl: "localhost" })])).ok).toBe(false);
  expect((await ctl.invoke("createProvider", ["video", imageForm()])).ok).toBe(false);
  expect(await call("providers")).toHaveLength(1);
});

test("saveProvider refuses Edge and an id that does not exist", async () => {
  expect(await ctl.invoke("saveProvider", ["edge", {}])).toMatchObject({ ok: false, error: { message: "Edge không cần cấu hình." } });
  expect(await ctl.invoke("saveProvider", ["c-zzzzzz", ttsForm()])).toMatchObject({ ok: false, error: { code: "InputError" } });
});

test("testProvider(null, 'tts', draft) tries the form as typed and saves nothing", async () => {
  const r = await call("testProvider", null, "tts", ttsForm({ apiKey: "typed" }));
  expect(r).toEqual({ voices: [{ id: "fake-vi", name: "Fake Vietnamese", language: "vi-VN", gender: null }], note: null });
  expect(created).toEqual([{ kind: "tts", id: "c-nhap00", draft: expect.objectContaining({ apiKey: "typed", voices: ["alloy", "nova"] }) }]);
  expect(await call("providers")).toHaveLength(1);
});

test("testProvider(id, …) merges the saved key into the form", async () => {
  const { id } = await call("createProvider", "tts", ttsForm());
  await call("testProvider", id, "tts", ttsForm({ apiKey: "" }));
  expect(created.at(-1)).toEqual({ kind: "tts", id, draft: expect.objectContaining({ apiKey: "sk-1" }) });
});

test("testProvider shows the provider's own Vietnamese reason", async () => {
  makeProvider = () => ({
    name: "c-x",
    maxChunkChars: 1,
    synthesize: () => Promise.reject(new Error("unused")),
    listVoices: async () => [],
    testConnection: () => Promise.reject(new PermanentProviderError("Gateway local: key không hợp lệ hoặc không có quyền (HTTP 401)")),
  });
  expect(await ctl.invoke("testProvider", [null, "tts", ttsForm()])).toMatchObject({
    ok: false,
    error: { message: "Gateway local: key không hợp lệ hoặc không có quyền (HTTP 401)" },
  });
});

test("an image provider: test returns its note, a test image comes back as a data URL", async () => {
  imageNote = "Gateway không có /models nên chưa kiểm tra được key và model. Hãy bấm Tạo ảnh thử.";
  expect(await call("testProvider", null, "image", imageForm())).toEqual({ voices: [], note: imageNote });
  const { id } = await call("createProvider", "image", imageForm());
  const img = await call("generateTestImage", id, imageForm(), "A cute cat wearing a hat");
  expect(img.dataUrl.startsWith("data:image/png;base64,")).toBe(true);
  expect(img).toMatchObject({ format: "png" });
  expect(typeof img.ms).toBe("number");
  expect(fakeImage.prompts).toEqual(["A cute cat wearing a hat"]);
  expect((await ctl.invoke("generateTestImage", [id, imageForm(), "  "])).ok).toBe(false);
});

test("providerVoices and previewVoice use the saved provider, or the form as typed", async () => {
  const { id } = await call("createProvider", "tts", ttsForm());
  expect((await call("providerVoices", id)).map((v: any) => v.id)).toEqual(["fake-vi"]);
  expect(created.at(-1)).toEqual({ kind: "tts", id, draft: undefined });
  const r = await call("previewVoice", id, "alloy", ttsForm({ apiKey: "" }));
  expect(r.dataUrl.startsWith("data:audio/wav;base64,")).toBe(true);
  expect(fake.calls).toEqual(["Xin chào, đây là giọng đọc thử của n2a."]);
  expect(created.at(-1)).toEqual({ kind: "tts", id, draft: expect.objectContaining({ apiKey: "sk-1" }) });
  await call("previewVoice", "edge", "fake-vi");
  expect(created.at(-1)).toEqual({ kind: "tts", id: "edge", draft: undefined });
  await call("previewVoice", null, "alloy", ttsForm({ apiKey: "typed" }));
  expect(created.at(-1)).toEqual({ kind: "tts", id: "c-nhap00", draft: expect.objectContaining({ apiKey: "typed" }) });
});

test("choosing a library keeps the providers, and saving one keeps the library", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  const { id } = await call("createProvider", "tts", ttsForm());
  expect(readConfiguredLibrary(cfgEnv())).toBe(join(dir, "lib"));
  await call("chooseLibrary", join(dir, "lib2"));
  expect(readCustomProvider(id, cfgEnv())).not.toBeNull();
  expect(readConfiguredLibrary(cfgEnv())).toBe(join(dir, "lib2"));
});

test("removeProvider refuses Edge", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  expect(await ctl.invoke("removeProvider", ["edge"])).toMatchObject({ ok: false, error: { message: "Không xóa được Edge." } });
});

test("removeProvider moves the stories that pin a TTS provider to the default, then drops the entry", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  const { id } = await call("createProvider", "tts", ttsForm());
  await call("addStory", { name: "Truyện A", provider: id, voice: "fake-vi" });
  await call("addStory", { name: "Truyện B" });
  const pre = await call("previewRemoveProvider", id);
  expect(pre).toEqual({ blockedByDefault: false, inConfig: true, stories: [{ slug: "truyen-a", name: "Truyện A", voice: "fake-vi", affectedChapters: 0 }] });
  expect(await call("removeProvider", id)).toEqual({ moved: 1 });
  expect(await call("story", "truyen-a")).toMatchObject({ provider: null, voice: null, effectiveProvider: "edge" });
  expect(readCustomProvider(id, cfgEnv())).toBeNull();
  expect((await call("previewRemoveProvider", id)).inConfig).toBe(false);
});

test("an image provider has no stories to move and is removed at once", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  const { id } = await call("createProvider", "image", imageForm());
  expect(await call("previewRemoveProvider", id)).toEqual({ blockedByDefault: false, stories: [], inConfig: true });
  expect(await call("removeProvider", id)).toEqual({ moved: 0 });
  expect(await call("providers")).toHaveLength(1);
});

test("removeProvider is blocked while the default voice uses it, and keeps the entry", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  const { id } = await call("createProvider", "tts", ttsForm());
  await call("setDefaults", { provider: id, voice: "fake-vi" });
  expect((await call("previewRemoveProvider", id)).blockedByDefault).toBe(true);
  expect(await ctl.invoke("removeProvider", [id])).toMatchObject({
    ok: false,
    error: { message: "Hãy chọn giọng mặc định thuộc provider khác trước khi xóa." },
  });
  expect(readCustomProvider(id, cfgEnv())).not.toBeNull();
});

test("when the entry cannot be removed, the stories stay moved and the error says so", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  const { id } = await call("createProvider", "tts", ttsForm());
  await call("addStory", { name: "Truyện A", provider: id, voice: "fake-vi" });
  // a folder where config.json should be: the final rename onto it fails
  await rm(join(dir, "cfg", "config.json"));
  await mkdir(join(dir, "cfg", "config.json"));
  const r = await ctl.invoke("removeProvider", [id]);
  expect(r).toMatchObject({ ok: false, error: { code: "ProcessingError" } });
  expect(r.ok ? "" : r.error.message).toMatch(/^Đã chuyển các truyện về giọng mặc định nhưng chưa xóa được provider: /);
  expect(await call("story", "truyen-a")).toMatchObject({ provider: null, voice: null });
});

test("changing the default voice asks first, and keep pins the stories left unticked", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await call("addStory", { name: "A" });
  await call("addStory", { name: "B" });
  const pre = await call("previewDefaultVoice", { provider: "fake", voice: "fake-en" });
  expect(pre.stories.map((x: any) => x.slug)).toEqual(["a", "b"]);
  expect(pre.old).toMatchObject({ provider: "edge" });
  await call("setDefaults", { provider: "fake", voice: "fake-en", keep: ["b"] });
  const o = await call("overview");
  expect(o.defaults).toMatchObject({ provider: "fake", voice: "fake-en" });
  expect(Object.fromEntries(o.stories.map((s: any) => [s.slug, s.effectiveProvider]))).toEqual({ a: "fake", b: "edge" });
  expect((await ctl.invoke("setDefaults", [{ provider: "fake", voice: "fake-vi", keep: ["b"] }])).ok).toBe(false);
});

test("a story can pin a provider and voice through the app calls", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await call("addStory", { name: "A", provider: "fake", voice: "fake-en" });
  expect(await call("story", "a")).toMatchObject({ provider: "fake", voice: "fake-en" });
  expect((await call("previewStory", "a", { provider: null, voice: null })).affectedChapters).toBe(0);
  await call("setStory", "a", { provider: null, voice: null });
  expect(await call("story", "a")).toMatchObject({ provider: null, voice: null });
});

test("a config.json that cannot be parsed is never overwritten: saving a key and choosing a library both refuse", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await call("addStory", { name: "A" });
  const file = join(dir, "cfg", "config.json");
  const broken = '{"library":"x","providers":{"google":{"apiKey":"SECRET"}},}';
  await writeFile(file, broken, "utf8");

  const save = await ctl.invoke("createProvider", ["tts", ttsForm()]);
  expect(save).toMatchObject({ ok: false, error: { code: "ProcessingError" } });
  expect(save.ok ? "" : save.error.message).toContain("không ghi đè");

  const choose = await ctl.invoke("chooseLibrary", [join(dir, "lib2")]);
  expect(choose).toMatchObject({ ok: false, error: { code: "ProcessingError" } });

  expect(await readFile(file, "utf8")).toBe(broken);
  // the refusal leaves the app on the library it had: same state, same stories, still working
  expect(await call("appState")).toEqual({ kind: "ready", path: join(dir, "lib") });
  expect((await call("overview")).stories.map((s: any) => s.slug)).toEqual(["a"]);
  await call("addStory", { name: "B" });
  expect((await call("overview")).stories).toHaveLength(2);
});

// ---- spec 2026-12-03-noi-anh-bia-provider-custom: text providers and the choice of provider per AI feature ----

const textForm = (o: Record<string, unknown> = {}) => ({ label: "Gateway chat", baseUrl: "http://localhost:20128/v1", apiKey: "sk-t", model: "gpt-x", extra: { temperature: 0.2 }, ...o });

test("a text provider: create, test (note), ask a test question; it has no stories to move", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  expect(await call("testProvider", null, "text", textForm())).toEqual({ voices: [], note: null });
  const { id } = await call("createProvider", "text", textForm());
  expect(readCustomProvider(id, cfgEnv())).toMatchObject({ kind: "text", model: "gpt-x", apiKey: "sk-t" });
  const r = await call("askTestText", id, textForm({ apiKey: "" }), "Xin chào?");
  expect(r).toMatchObject({ text: "Câu trả lời giả." });
  expect(typeof r.ms).toBe("number");
  expect(fakeText.prompts).toEqual(["Xin chào?"]);
  // the blank key box kept the saved key
  expect(created.at(-1)).toMatchObject({ kind: "text", id, draft: { apiKey: "sk-t" } });
  expect((await ctl.invoke("askTestText", [id, textForm(), " "])).ok).toBe(false);
  expect((await ctl.invoke("createProvider", ["text", textForm({ extra: { messages: [] } })])).ok).toBe(false);
  expect(await call("previewRemoveProvider", id)).toEqual({ blockedByDefault: false, stories: [], inConfig: true });
  expect(await call("removeProvider", id)).toEqual({ moved: 0 });
});

test("usedFor: the only provider of a kind is used; with two, the one chosen with setAiChoice", async () => {
  const a = (await call("createProvider", "image", imageForm())).id;
  const t = (await call("createProvider", "text", textForm())).id;
  const used = async () => Object.fromEntries((await call("providers")).map((p: { id: string; usedFor: unknown }) => [p.id, p.usedFor]));
  expect(await used()).toEqual({ edge: null, [a]: "coverImage", [t]: "summaryText" });
  const b = (await call("createProvider", "image", imageForm({ label: "Ảnh 2" }))).id;
  expect(await used()).toEqual({ edge: null, [a]: null, [b]: null, [t]: "summaryText" });
  await call("setAiChoice", "coverImage", b);
  expect(await used()).toEqual({ edge: null, [a]: null, [b]: "coverImage", [t]: "summaryText" });
  expect((await ctl.invoke("setAiChoice", ["coverImage", t])).ok).toBe(false);
  expect((await ctl.invoke("setAiChoice", ["nope", b])).ok).toBe(false);
  // removing the chosen one: the choice goes, and the remaining image provider is used again
  await call("removeProvider", b);
  expect(await used()).toEqual({ edge: null, [a]: "coverImage", [t]: "summaryText" });
});

// ---- export / import of the settings ----

const settingsJson = (providers: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ format: "n2a-settings", version: 1, providers, ...extra });
const sttEntry = (o: Record<string, unknown> = {}) => ({ kind: "tts", label: "Nhà", baseUrl: "http://localhost:20128/v1", model: "tts-1", extra: {}, voices: ["alloy"], maxChunkChars: 4000, hadKey: true, ...o });
async function settingsFile(content: string, name = "in.json") {
  const p = join(dir, name);
  await writeFile(p, content, "utf8");
  return p;
}

test("exportSettings: a cancelled dialog does nothing; otherwise a file with no key, and no 'changed' event", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  const { id } = await call("createProvider", "tts", { label: "Nhà", baseUrl: "http://localhost:20128/v1", apiKey: "SECRET-XYZ", model: "tts-1", extra: {}, voices: ["alloy"], maxChunkChars: 4000 });
  events.length = 0;
  const target = join(dir, "out.json");
  expect(await call("exportSettings")).toBeNull();
  expect(savedName).toMatch(/^n2a-settings-\d{4}-\d{2}-\d{2}\.json$/);
  expect(existsSync(target)).toBe(false);
  settingsSave = target;
  expect(await call("exportSettings")).toEqual({ file: target, providers: 1, includesKeys: false, redacted: [] });
  const text = await readFile(target, "utf8");
  expect(text).not.toContain("SECRET-XYZ");
  const j = JSON.parse(text);
  expect(j).toMatchObject({ format: "n2a-settings", version: 1, providers: { [id]: { hadKey: true } }, defaults: { provider: "edge" } });
  expect(j.library).toBeUndefined();
  expect(events.filter((e) => e.type === "changed")).toEqual([]);
});

test("previewImportSettings: a cancelled dialog gives null; a file over 1 MiB is refused before it is read", async () => {
  expect(await call("previewImportSettings")).toBeNull();
  settingsOpen = await settingsFile(" ".repeat(1_048_577), "big.json");
  const r = await ctl.invoke("previewImportSettings", []);
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toMatchObject({ code: "InputError" });
});

test("previewImportSettings with a corrupt config.json is a ProcessingError with its message, not a plan that adds everything (IE-05)", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await writeFile(join(cfgEnv().N2A_CONFIG_DIR, "config.json"), "{ not json", "utf8");
  settingsOpen = await settingsFile(settingsJson({ "c-aaaaaa": sttEntry() }));
  const r = await ctl.invoke("previewImportSettings", []);
  expect(r).toMatchObject({ ok: false, error: { code: "ProcessingError" } });
  if (!r.ok) expect(r.error.message).toContain("không đọc được");
});

test("import: preview writes nothing and has no 'changed' event; apply imports, emits 'changed' and returns the report", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  const cfgFile = join(cfgEnv().N2A_CONFIG_DIR, "config.json");
  const before = await readFile(cfgFile, "utf8");
  settingsOpen = await settingsFile(settingsJson({ "c-aaaaaa": sttEntry({ voices: ["fake-en"] }) }, { defaults: { provider: "c-aaaaaa", voice: "fake-en", rate: 1.1, autoJob: true } }));
  events.length = 0;
  const pv = await call("previewImportSettings");
  expect(pv).toMatchObject({ source: "in.json", exportedAt: null, plan: { providers: [{ id: "c-aaaaaa", action: "add", needKey: true }], defaults: { provider: "c-aaaaaa", changed: true } } });
  expect(typeof pv.token).toBe("string");
  expect(await readFile(cfgFile, "utf8")).toBe(before);
  expect(events.filter((e) => e.type === "changed")).toEqual([]);
  const report = await call("applyImportSettings", pv.token, { skip: [], skipAi: [], defaults: true });
  expect(report).toMatchObject({ added: 1, defaultsApplied: true, needKey: ["Nhà"] });
  expect(readCustomProvider("c-aaaaaa", cfgEnv())).toMatchObject({ kind: "tts", apiKey: "" });
  expect(events.some((e) => e.type === "changed")).toBe(true);
  expect(ctl.library!.getDefaults()).toMatchObject({ provider: "c-aaaaaa", voice: "fake-en", rate: 1.1 });
  // the token is spent
  expect((await ctl.invoke("applyImportSettings", [pv.token, { skip: [], skipAi: [], defaults: true }])).ok).toBe(false);
});

test("import: a wrong token is refused, and so is a file that changed after the preview", async () => {
  settingsOpen = await settingsFile(settingsJson({ "c-aaaaaa": sttEntry() }));
  const pv = await call("previewImportSettings");
  const choices = { skip: [], skipAi: [], defaults: true };
  expect((await ctl.invoke("applyImportSettings", ["not-the-token", choices])).ok).toBe(false);
  expect((await ctl.invoke("applyImportSettings", [42, choices])).ok).toBe(false);
  expect(readCustomProvider("c-aaaaaa", cfgEnv())).toBeNull();
  await writeFile(settingsOpen, settingsJson({ "c-aaaaaa": sttEntry({ baseUrl: "https://elsewhere.example/v1" }) }), "utf8");
  const r = await ctl.invoke("applyImportSettings", [pv.token, choices]);
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toMatchObject({ code: "InputError" });
  expect(readCustomProvider("c-aaaaaa", cfgEnv())).toBeNull();
});

test("import: the choices arrive checked (skip a provider, wrong shapes are refused)", async () => {
  settingsOpen = await settingsFile(settingsJson({ "c-aaaaaa": sttEntry(), "c-bbbbbb": sttEntry({ label: "Hai" }) }));
  const pv = await call("previewImportSettings");
  expect((await ctl.invoke("applyImportSettings", [pv.token, "x"])).ok).toBe(false);
  expect((await ctl.invoke("applyImportSettings", [pv.token, { skip: "c-aaaaaa", skipAi: [], defaults: true }])).ok).toBe(false);
  const report = await call("applyImportSettings", pv.token, { skip: ["c-aaaaaa"], skipAi: [], defaults: false });
  expect(report).toMatchObject({ added: 1 });
  expect(readCustomProvider("c-aaaaaa", cfgEnv())).toBeNull();
  expect(readCustomProvider("c-bbbbbb", cfgEnv())).not.toBeNull();
});

test("import: a corrupt config.json gives ProcessingError and the file is left as it was", async () => {
  settingsOpen = await settingsFile(settingsJson({ "c-aaaaaa": sttEntry() }));
  const pv = await call("previewImportSettings");
  const cfgFile = join(cfgEnv().N2A_CONFIG_DIR, "config.json");
  await mkdir(cfgEnv().N2A_CONFIG_DIR, { recursive: true });
  await writeFile(cfgFile, "{ broken", "utf8");
  const r = await ctl.invoke("applyImportSettings", [pv.token, { skip: [], skipAi: [], defaults: true }]);
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error.code).toBe("ProcessingError");
  expect(await readFile(cfgFile, "utf8")).toBe("{ broken");
});

test("the renderer cannot pass a path: exportSettings and previewImportSettings take no parameter", () => {
  const api = (ctl as unknown as { api: Record<string, (...a: unknown[]) => unknown> }).api;
  expect(api.exportSettings!.length).toBe(0);
  expect(api.previewImportSettings!.length).toBe(0);
});

// ---- temp files kept for re-rendering (spec 2026-12-04-file-tam-giu-lai) ----

/** A library with two chapters and no auto job; the first has an expired cache folder, the second is in a (paused) job. */
async function libraryWithCaches() {
  const path = join(dir, "lib");
  await call("chooseLibrary", path);
  const lib = ctl.requireLibrary();
  lib.db.run("UPDATE settings SET queue_paused = 1");
  await call("setAutoJob", false);
  await call("addStory", { name: "Truyện A" });
  await call("addChapters", "truyen-a", await files("1.txt", "2.txt"));
  const ids: number[] = (await call("story", "truyen-a")).chapterList.map((c: any) => c.id);
  await call("createJob", "truyen-a", [ids[1]]);
  lib.db.run("UPDATE chapters SET work_used_at = 1");
  for (const id of ids) {
    await mkdir(lib.workDir(id), { recursive: true });
    await writeFile(join(lib.workDir(id), "x.mp3"), "x");
  }
  return { path, ids };
}

/** A worker that never runs anything: the test decides when it exits. */
function manualWorker() {
  let exit!: () => void;
  const exited = new Promise<void>((r) => (exit = r));
  ctl.deps.launchWorker = () => {
    launches++;
    return { stop: () => exit(), exited };
  };
  return exit;
}

test("opening a library sweeps expired work dirs before the worker starts", async () => {
  const { path, ids } = await libraryWithCaches();
  await ctl.tryOpen(path);
  const lib = ctl.requireLibrary();
  await vi.waitFor(() => expect(existsSync(lib.workDir(ids[0]!))).toBe(false));
  expect(existsSync(lib.workDir(ids[1]!))).toBe(true);
  expect(launches).toBe(0);
});

test("choosing a library sweeps it too", async () => {
  const { path, ids } = await libraryWithCaches();
  await call("chooseLibrary", path);
  await vi.waitFor(() => expect(existsSync(ctl.requireLibrary().workDir(ids[0]!))).toBe(false));
  expect(existsSync(ctl.requireLibrary().workDir(ids[1]!))).toBe(true);
});

/** A sweepWork that waits for `release()`; `signals` collects the AbortSignals it was given. */
function hangingSweep() {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const signals: (AbortSignal | undefined)[] = [];
  const spy = vi.spyOn(Library.prototype, "sweepWork").mockImplementation(async (o) => {
    signals.push(o?.signal);
    await gate;
    return { removed: 0, freedBytes: 0, skipped: 0 };
  });
  return { release, signals, spy };
}

test("opening returns (ready) while the sweep is still hanging; it finishes in the background", async () => {
  const { path, ids } = await libraryWithCaches();
  const h = hangingSweep();
  try {
    await ctl.tryOpen(path);
    expect(ctl.state.kind).toBe("ready");
    await vi.waitFor(() => expect(h.spy).toHaveBeenCalled());
    expect(existsSync(ctl.requireLibrary().workDir(ids[0]!))).toBe(true);
  } finally {
    h.release();
    h.spy.mockRestore();
  }
});

test("shutdown aborts a hanging sweep and closes the library only after it ended, with no unhandled rejection", async () => {
  const { path } = await libraryWithCaches();
  const h = hangingSweep();
  const order: string[] = [];
  const unhandled: unknown[] = [];
  const onUnhandled = (e: unknown) => unhandled.push(e);
  process.on("unhandledRejection", onUnhandled);
  try {
    await ctl.tryOpen(path);
    await vi.waitFor(() => expect(h.signals).toHaveLength(1));
    const lib = ctl.requireLibrary();
    const realClose = lib.close.bind(lib);
    lib.close = () => {
      order.push("close");
      realClose();
    };
    const down = ctl.shutdown();
    await new Promise((r) => setTimeout(r, 30));
    expect(h.signals[0]!.aborted).toBe(true);
    expect(order).toEqual([]);
    order.push("sweep-end");
    h.release();
    await down;
    expect(order).toEqual(["sweep-end", "close"]);
    await new Promise((r) => setTimeout(r, 50));
    expect(unhandled).toEqual([]);
  } finally {
    process.off("unhandledRejection", onUnhandled);
    h.spy.mockRestore();
  }
});

test("choosing another library aborts the sweep of the old one", async () => {
  const { path } = await libraryWithCaches();
  const h = hangingSweep();
  try {
    await ctl.tryOpen(path);
    await vi.waitFor(() => expect(h.signals).toHaveLength(1));
    const other = join(dir, "other");
    const p = ctl.chooseLibrary(other);
    await vi.waitFor(() => expect(h.signals[0]!.aborted).toBe(true));
    h.release();
    await p;
    expect(ctl.state).toMatchObject({ kind: "ready" });
  } finally {
    h.release();
    h.spy.mockRestore();
  }
});

test("a failing sweep does not stop the library from opening", async () => {
  const { path } = await libraryWithCaches();
  const spy = vi.spyOn(Library.prototype, "sweepWork").mockRejectedValue(new Error("đĩa lỗi"));
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    await ctl.tryOpen(path);
    expect(ctl.state.kind).toBe("ready");
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect(spy).toHaveBeenCalled();
  } finally {
    spy.mockRestore();
    warn.mockRestore();
  }
});

test("when the worker exits and no job is left, expired work dirs are swept", async () => {
  const { ids } = await libraryWithCaches();
  const lib = ctl.requireLibrary();
  const exit = manualWorker();
  lib.db.run("UPDATE settings SET queue_paused = 0");
  await ctl.tick();
  expect(launches).toBe(1);
  // the job finished; an old cache appears for a chapter that is no longer in any job
  lib.db.run("UPDATE jobs SET status = 'xong'");
  expect(existsSync(lib.workDir(ids[1]!))).toBe(true);
  exit();
  await vi.waitFor(() => expect(existsSync(lib.workDir(ids[1]!))).toBe(false));
  expect(events.some((e) => e.type === "changed")).toBe(true);
});

test("not swept while jobs are still pending", async () => {
  const { ids } = await libraryWithCaches();
  const lib = ctl.requireLibrary();
  const spy = vi.spyOn(Library.prototype, "sweepWork");
  const exit = manualWorker();
  lib.db.run("UPDATE settings SET queue_paused = 0");
  await ctl.tick();
  expect(launches).toBe(1);
  await mkdir(lib.workDir(9999), { recursive: true });
  exit();
  await vi.waitFor(() => expect(ctl.workerRunning).toBe(false));
  await new Promise((r) => setTimeout(r, 50));
  expect(spy).not.toHaveBeenCalled();
  expect(existsSync(lib.workDir(9999))).toBe(true);
  expect(existsSync(lib.workDir(ids[1]!))).toBe(true);
  spy.mockRestore();
});

test("closing the library before the worker exits does not throw", async () => {
  await libraryWithCaches();
  const lib = ctl.requireLibrary();
  const exit = manualWorker();
  lib.db.run("UPDATE settings SET queue_paused = 0");
  await ctl.tick();
  expect(launches).toBe(1);
  lib.db.run("UPDATE jobs SET status = 'xong'");
  const unhandled: unknown[] = [];
  const onUnhandled = (e: unknown) => unhandled.push(e);
  process.on("unhandledRejection", onUnhandled);
  try {
    await ctl.shutdown();
    exit();
    await new Promise((r) => setTimeout(r, 100));
    expect(unhandled).toEqual([]);
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

test("setWorkKeepHours saves a valid number and refuses the rest; cacheInfo reports active", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  expect((await call("settings")).workKeepHours).toBe(48);
  await call("setWorkKeepHours", 24);
  expect((await call("settings")).workKeepHours).toBe(24);
  await expect(call("setWorkKeepHours", 999)).rejects.toThrow("0 đến 720");
  await expect(call("setWorkKeepHours", "12")).rejects.toThrow("0 đến 720");
  expect(await call("cacheInfo")).toEqual({ removable: 0, freedBytes: 0, active: 0 });
});

/** Workers that follow a script: a string = fails with that message, null = runs and ends cleanly. */
function scriptedWorkers(script: (string | null)[]) {
  ctl.deps.launchWorker = (_p, _e, onFail) => {
    launches++;
    const step = script.shift();
    if (step) onFail(step);
    return { stop() {}, exited: Promise.resolve() };
  };
}
async function tickAndSettle() {
  await ctl.tick();
  await vi.waitFor(() => expect(ctl.workerRunning).toBe(false));
}
async function readyToWork() {
  await libraryWithCaches();
  ctl.requireLibrary().db.run("UPDATE settings SET queue_paused = 0");
  events.length = 0;
}
const workerErrors = () => events.filter((e) => e.type === "worker-error") as Extract<AppEvent, { type: "worker-error" }>[];

test("a failing worker is reported on every failure and the queue pauses after 3", async () => {
  await readyToWork();
  scriptedWorkers(["ffmpeg không chạy", "ffmpeg không chạy", "ffmpeg không chạy", "không bao giờ tới"]);
  expect(WORKER_FAIL_LIMIT).toBe(3);
  for (let i = 0; i < 4; i++) await tickAndSettle();
  expect(workerErrors().map((e) => [e.failures, e.paused])).toEqual([[1, false], [2, false], [3, true]]);
  expect(workerErrors()[0]!.message).toBe("ffmpeg không chạy");
  expect(ctl.requireLibrary().queueInfo()).toMatchObject({ paused: true, pauseReason: "loi-worker" });
  expect(launches).toBe(3);
});

test("a worker that ends cleanly resets the failure count", async () => {
  await readyToWork();
  scriptedWorkers(["x", "x", null, "x", "x"]);
  for (let i = 0; i < 5; i++) await tickAndSettle();
  expect(workerErrors().map((e) => e.failures)).toEqual([1, 2, 1, 2]);
  expect(ctl.requireLibrary().queueInfo().paused).toBe(false);
});

test("resume clears the failure count", async () => {
  await readyToWork();
  scriptedWorkers(["x", "x", "x", "x"]);
  for (let i = 0; i < 3; i++) await tickAndSettle();
  expect(ctl.requireLibrary().queueInfo()).toMatchObject({ paused: true, pauseReason: "loi-worker" });
  await call("resumeQueue");
  await vi.waitFor(() => expect(workerErrors()).toHaveLength(4));
  await vi.waitFor(() => expect(ctl.workerRunning).toBe(false));
  expect(workerErrors()[3]).toMatchObject({ failures: 1, paused: false });
  expect(ctl.requireLibrary().queueInfo().paused).toBe(false);
});

test("opening another library resets the failure count", async () => {
  await readyToWork();
  scriptedWorkers(["x", "x"]);
  for (let i = 0; i < 2; i++) await tickAndSettle();
  const path = ctl.requireLibrary().root;
  await ctl.tryOpen(path);
  scriptedWorkers(["x"]);
  await tickAndSettle();
  expect(workerErrors().map((e) => e.failures)).toEqual([1, 2, 1]);
});

test("a long worker message is cut to 300 characters", async () => {
  await readyToWork();
  scriptedWorkers(["a".repeat(1000)]);
  await tickAndSettle();
  expect(workerErrors()[0]!.message).toHaveLength(300);
});

test("a write that fails still tells the renderer to reload; a read that fails does not", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  events.length = 0;
  expect(await ctl.invoke("removeProvider", ["edge"])).toMatchObject({ ok: false });
  expect(events).toContainEqual({ type: "changed" });
  events.length = 0;
  expect(await ctl.invoke("story", ["khong-co"])).toMatchObject({ ok: false });
  expect(events.filter((e) => e.type === "changed")).toEqual([]);
});

test("exportSettings hides a login in baseUrl and a secret in extra, and reports it", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  const { id } = await call("createProvider", "tts", ttsForm());
  const cfgFile = join(cfgEnv().N2A_CONFIG_DIR, "config.json");
  const cfg = JSON.parse(await readFile(cfgFile, "utf8"));
  cfg.providers[id].baseUrl = "http://user:SECRETPASS@localhost:20128/v1";
  cfg.providers[id].extra = { api_key: "SECRETEXTRA" };
  await writeFile(cfgFile, JSON.stringify(cfg), "utf8");
  settingsSave = join(dir, "out2.json");
  const r = await call("exportSettings");
  expect(r.redacted.length).toBe(2);
  const text = await readFile(settingsSave, "utf8");
  expect(text).not.toContain("SECRETPASS");
  expect(text).not.toContain("SECRETEXTRA");
});

test("a Base URL with a login is refused when saving a provider, and an older entry that has one still lists", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  expect((await ctl.invoke("createProvider", ["tts", ttsForm({ baseUrl: "http://u:SECRETPASS@h/v1" })])).ok).toBe(false);
  const { id } = await call("createProvider", "tts", ttsForm());
  const cfgFile = join(cfgEnv().N2A_CONFIG_DIR, "config.json");
  const cfg = JSON.parse(await readFile(cfgFile, "utf8"));
  cfg.providers[id].baseUrl = "http://u:pw@localhost:20128/v1";
  await writeFile(cfgFile, JSON.stringify(cfg), "utf8");
  expect((await call("providers")).some((p: any) => p.id === id)).toBe(true);
});

test("a library that cannot be opened for an ordinary reason is 'failed' with the reason, not 'missing' (UX-06)", async () => {
  const lib = join(dir, "bad");
  await mkdir(lib, { recursive: true });
  await writeFile(join(lib, "library.db"), "this is not a database, just junk text".repeat(50), "utf8");
  await ctl.tryOpen(lib);
  expect(ctl.state.kind).toBe("failed");
  if (ctl.state.kind === "failed") {
    expect(ctl.state.path).toBe(lib);
    expect(ctl.state.message.length).toBeGreaterThan(0);
  }
  expect(ctl.library).toBeNull();
  // retryOpen tries again from 'failed'; the file is still junk, so it stays failed
  expect((await ctl.retryOpen()).kind).toBe("failed");
  // a folder with no library.db is still 'missing'
  await ctl.tryOpen(join(dir, "empty"));
  expect(ctl.state.kind).toBe("missing");
  // once the library is real, retry from 'failed' opens it
  await ctl.tryOpen(lib);
  await rm(join(lib, "library.db"));
  await ctl.chooseLibrary(lib);
  expect(ctl.state.kind).toBe("ready");
});

test("invoke only accepts the api's own commands, not what Object.prototype hands down (UX-05)", async () => {
  for (const [name, args] of [["constructor", []], ["toString", []], ["hasOwnProperty", ["x"]], ["__proto__", []]] as const) {
    expect(await ctl.invoke(name, [...args])).toEqual({ ok: false, error: { code: "InputError", message: `Lệnh không hợp lệ: ${name}` } });
  }
  expect(events.filter((e) => e.type === "changed")).toEqual([]);
});

test("switching libraries never starts a worker on the old path while the new one is still being prepared", async () => {
  const a = join(dir, "A");
  const b = join(dir, "B");
  await call("chooseLibrary", a);
  const { initLibrary } = await import("../core/library/library");
  const made = await initLibrary(b, { tools: getTools, fontPath: FONT });
  const s = await made.library.addStory({ name: "Truyện B" });
  await made.library.addChapter(s.slug, { input: (await files("1.txt"))[0]! });
  made.library.close();
  launches = 0;
  launchedPaths = [];
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let hit = false;
  const real = Library.prototype.retryPending;
  const spy = vi.spyOn(Library.prototype, "retryPending").mockImplementation(async function (this: Library, ...args) {
    if (this.root === resolve(b) && !hit) {
      hit = true;
      await gate;
    }
    return real.apply(this, args);
  });
  try {
    const p = ctl.chooseLibrary(b);
    await vi.waitFor(() => expect(hit).toBe(true));
    await ctl.tick();
    release();
    await p;
    await ctl.stopWorker();
    expect(launchedPaths.filter((x) => x !== resolve(b))).toEqual([]);
  } finally {
    release();
    spy.mockRestore();
  }
});

test("imageData: MIME by content and the bytes survive the round trip", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  const cases: [string, Buffer, string][] = [
    ["a.jpg", Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("jpeg body")]), "image/jpeg"],
    ["a.gif", Buffer.concat([Buffer.from("GIF89a"), Buffer.from("gif body")]), "image/gif"],
    ["a.png", Buffer.from(solidPng(16, 9)), "image/png"],
  ];
  for (const [name, bytes, mime] of cases) {
    await writeFile(join(dir, name), bytes);
    const url: string = await call("imageData", join(dir, name));
    expect(url.startsWith(`data:${mime};base64,`)).toBe(true);
    expect(Buffer.from(url.slice(url.indexOf(",") + 1), "base64").equals(bytes)).toBe(true);
  }
});

test("cleanCache through the api removes unused caches, keeps the one in a job, never touches out/", async () => {
  const { ids } = await libraryWithCaches();
  const lib = ctl.requireLibrary();
  lib.db.run("UPDATE chapters SET work_used_at = ?", Date.now()); // fresh: only "clean all" would remove it
  const outFile = join(lib.outDir("truyen-a"), "keep.mp3");
  await mkdir(lib.outDir("truyen-a"), { recursive: true });
  await writeFile(outFile, "v");
  expect(await call("cleanCache")).toMatchObject({ removed: 1, active: 1 });
  expect(existsSync(lib.workDir(ids[0]!))).toBe(false);
  expect(existsSync(lib.workDir(ids[1]!))).toBe(true);
  expect(existsSync(outFile)).toBe(true);
  expect(await call("cacheInfo")).toMatchObject({ removable: 0, active: 1 });
});


// ---- Discover (phase 6a) ----
describe("discover", () => {
  const LONG = "Một câu khá dài của truyện giả để đủ độ dài chương. ".repeat(12);
  const ROOT = "https://fake.test/";
  type FakeSrc = Source & { chapterCalls: number; aborted: number; gate: Promise<void>; open(): void; closed: boolean };
  function fakeSource(): FakeSrc {
    let release!: () => void;
    const f: FakeSrc = {
      id: "fake",
      name: "Fake",
      home: ROOT,
      closed: false,
      chapterCalls: 0,
      aborted: 0,
      gate: Promise.resolve(),
      open: () => {
        f.closed = false;
        release();
      },
      owns: (u) => u.startsWith(ROOT),
      suggestions: async () => [{ title: "Hàng", items: [{ url: `${ROOT}a/`, name: "A", cover: "https://cdn.test/a.png" }] }],
      search: async (q) => [{ url: `${ROOT}a/`, name: `kết quả ${q}` }],
      story: async (url) => ({ url, name: "Truyện giả", genres: [], chapters: 3, chaptersApprox: false }),
      openToc: async () => ({
        pages: 1,
        read: async () => ({ entries: [1, 2, 3].map((i) => ({ url: `${ROOT}a/${i}`, title: `Hồi ${i}`, index: i })), page: 1, pages: 1 }),
      }),
      chapter: async (_u, ctx) => {
        f.chapterCalls++;
        await new Promise<void>((res, rej) => {
          const onAbort = () => {
            f.aborted++;
            rej(Object.assign(new Error("Aborted"), { name: "AbortError" }));
          };
          if (ctx.signal?.aborted) return onAbort();
          ctx.signal?.addEventListener("abort", onAbort, { once: true });
          void f.gate.then(res);
        });
        return { kind: "ok", text: LONG };
      },
    };
    f.gate = new Promise<void>((r) => (release = r));
    release();
    return f;
  }
  const hold = (f: FakeSrc) => {
    f.closed = true;
    f.gate = new Promise<void>((r) => (f.open = () => { f.closed = false; r(); }));
  };
  let src: FakeSrc;
  let fetched: string[];
  const until = async (cond: () => boolean, ms = 5000) => {
    const t = Date.now();
    while (!cond()) {
      if (Date.now() - t > ms) throw new Error("timeout");
      await new Promise((r) => setTimeout(r, 10));
    }
  };
  const downloads = () => events.filter((e) => e.type === "downloads").map((e) => (e as any).event);

  let net: ReturnType<typeof testNet>;
  /**
   * One client, gate and history for the whole test (reopen() makes a new controller over the same deps, as the app
   * keeps source-history.json across runs); the gate's events go to the controller that asked last.
   */
  const useNet = (fetchFn: typeof fetch, o: Parameters<typeof testNet>[1] = {}) => {
    let sink: (e: GateEvent) => void = () => {};
    net = testNet(fetchFn, { ...o, onEvent: (e) => sink(e) });
    const n = net;
    ctl.deps.net = (onEvent) => ((sink = onEvent), n);
    return n;
  };

  beforeEach(() => {
    src = fakeSource();
    fetched = [];
    useNet((async (u: string | URL | Request) => {
      fetched.push(String(u));
      return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } });
    }) as typeof fetch);
    Object.assign(ctl.deps, { sources: () => [src] });
    // the default controller resolves these lazily, so replacing them on deps is enough
  });

  test("discover calls refuse a url the source does not own", async () => {
    Object.assign(ctl.deps, { sources: undefined });
    for (const bad of ["file:///etc/passwd", "https://evil.example/x/", "http://webnovel.vn/x/"]) {
      for (const [name, args] of [["discoverStory", ["webnovel-vn", bad]], ["discoverSave", ["webnovel-vn", bad]]] as const) {
        const r = await ctl.invoke(name, [...args]);
        expect(r.ok).toBe(false);
        if (!r.ok) {
          expect(r.error.code).toBe("InputError");
          expect(r.error.message).toMatch(/không thuộc/);
        }
      }
    }
    for (const u of ["file:///etc/passwd", "https://evil.example/x.png"]) {
      const c = await ctl.invoke("discoverCover", [u]);
      expect(c).toMatchObject({ ok: false, error: { code: "InputError" } });
    }
    expect(fetched).toEqual([]);
  });

  test("discoverSources lists the source, search and suggestions need no library", async () => {
    const list = await call("discoverSources");
    expect(list).toEqual([{ id: "fake", name: "Fake", home: ROOT, enabled: true }]);
    expect((await call("discoverSearch", "fake", "x"))[0].name).toBe("kết quả x");
    const sug = await call("discoverSuggestions", "fake");
    expect(sug[0].items[0].name).toBe("A");
    // a cover that a result returned may come from any https host; it comes back as a data URL
    expect(await call("discoverCover", "https://cdn.test/a.png")).toMatch(/^data:image\/png;base64,/);
    await call("discoverCover", "https://cdn.test/a.png");
    expect(fetched.filter((u) => u.endsWith("a.png"))).toEqual(["https://cdn.test/a.png"]); // the second call came from the cache
  });

  test("discoverSave creates the story, starts downloads and emits downloads events; the story ends with text", async () => {
    await call("chooseLibrary", join(dir, "lib"));
    await call("setAutoJob", true);
    const r = await call("discoverSave", "fake", `${ROOT}a/`);
    expect(r).toMatchObject({ created: true, warnings: expect.any(Array) });
    await until(() => downloads().some((e) => e.type === "story-done"));
    const s = await call("story", r.slug);
    expect(s.fetchCounts).toMatchObject({ total: 3, fetched: 3, pending: 0 });
    expect(downloads().map((e) => e.type)).toContain("chapter-done");
    expect(events.some((e) => e.type === "changed")).toBe(true);
    expect(ctl.library!.db.get("SELECT COUNT(*) AS n FROM jobs")!.n).toBe(0);
    const again = await call("discoverSave", "fake", `${ROOT}a/`);
    expect(again).toMatchObject({ slug: r.slug, created: false });
  });

  test("saving a story just viewed reads neither the page nor the cover again", async () => {
    await call("chooseLibrary", join(dir, "lib"));
    hold(src);
    let storyCalls = 0;
    const story = src.story;
    src.story = async (u, x) => { storyCalls++; return { ...(await story(u, x)), cover: "https://cdn.test/a.png" }; };
    await call("discoverStory", "fake", `${ROOT}a/`);
    await call("discoverCover", "https://cdn.test/a.png");
    fetched.length = 0;
    const r = await call("discoverSave", "fake", `${ROOT}a/`);
    expect(r.created).toBe(true);
    expect(storyCalls).toBe(1);
    expect(fetched).toEqual([]);
  });

  test("the renderer cannot choose the name", async () => {
    await call("chooseLibrary", join(dir, "lib"));
    hold(src);
    const r = await ctl.invoke("discoverSave", ["fake", `${ROOT}a/`, { name: "Tên tự đặt" }, "Tên khác"]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(ctl.library!.storyRow((r.value as { slug: string }).slug).name).toBe("Truyện giả");
  });

  test("discoverStory marks savedSlug for a saved story", async () => {
    expect((await call("discoverStory", "fake", `${ROOT}a/`)).savedSlug).toBeNull();
    await call("chooseLibrary", join(dir, "lib"));
    hold(src);
    const r = await call("discoverSave", "fake", `${ROOT}a/`);
    expect((await call("discoverStory", "fake", `${ROOT}a/`)).savedSlug).toBe(r.slug);
    expect((await call("discoverStory", "fake", `${ROOT}b/`)).savedSlug).toBeNull();
  });

  test("discoverStory passes on the notice of its source, null when it has none", async () => {
    expect((await call("discoverStory", "fake", `${ROOT}a/`)).notice).toBeNull();
    src.notice = "Chỉ tải chương miễn phí.";
    expect((await call("discoverStory", "fake", `${ROOT}a/`)).notice).toBe("Chỉ tải chương miễn phí.");
  });

  test("savedSourceUrls lists the addresses of stories saved from a source", async () => {
    expect(await call("savedSourceUrls")).toEqual([]); // no library yet
    await call("chooseLibrary", join(dir, "lib"));
    await call("addStory", { name: "Thường", sourceUrl: "https://elsewhere.test/x/" });
    hold(src);
    await call("discoverSave", "fake", `${ROOT}a/`);
    expect(await call("savedSourceUrls")).toEqual([`${ROOT}a/`]);
  });

  test("storiesBySource counts the stories of each source", async () => {
    expect(await call("storiesBySource")).toEqual({}); // no library yet
    await call("chooseLibrary", join(dir, "lib"));
    await call("addStory", { name: "Thường" });
    hold(src);
    await call("discoverSave", "fake", `${ROOT}a/`);
    expect(await call("storiesBySource")).toEqual({ fake: 1 });
  });

  test("disabling the source hides it from search and stops its downloads; enabling resumes", async () => {
    await call("chooseLibrary", join(dir, "lib"));
    hold(src);
    const r = await call("discoverSave", "fake", `${ROOT}a/`);
    await until(() => src.chapterCalls > 0);
    await call("setSourceEnabled", "fake", false);
    expect(src.aborted).toBe(1);
    expect((await call("discoverSources"))[0].enabled).toBe(false);
    const found = await ctl.invoke("discoverSearch", ["fake", "x"]);
    expect(found.ok).toBe(false);
    expect((await call("downloadsStatus")).length).toBe(0);
    expect((await call("story", r.slug)).fetchCounts.fetched).toBe(0);
    const calls = src.chapterCalls;
    void ctl.tick();
    await new Promise((x) => setTimeout(x, 50));
    expect(src.chapterCalls).toBe(calls);
    src.open();
    await call("setSourceEnabled", "fake", true);
    await until(() => downloads().some((e) => e.type === "story-done"));
    expect((await call("story", r.slug)).fetchCounts.fetched).toBe(3);
  });

  test("downloadsStatus names a story while it downloads", async () => {
    await call("chooseLibrary", join(dir, "lib"));
    hold(src);
    const r = await call("discoverSave", "fake", `${ROOT}a/`);
    await until(() => src.chapterCalls > 0);
    const st = await call("downloadsStatus");
    expect(st).toEqual([expect.objectContaining({ slug: r.slug, name: "Truyện giả", phase: "toc", counts: expect.objectContaining({ total: 3 }) })]);
    src.open();
    await until(() => downloads().some((e) => e.type === "idle"));
    expect(await call("downloadsStatus")).toEqual([]);
  });

  test("retryFetch, retryFetchFailed and resumeFetch put chapters back and wake the downloads", async () => {
    await call("chooseLibrary", join(dir, "lib"));
    let fail = true;
    const orig = src.chapter;
    src.chapter = async (u, c) => (fail ? { kind: "ok", text: "ngắn" } : orig(u, c));
    const r = await call("discoverSave", "fake", `${ROOT}a/`);
    await until(() => downloads().some((e) => e.type === "idle"));
    expect((await call("story", r.slug)).fetchCounts.failed).toBe(3);
    fail = false;
    const chap = ctl.library!.db.get("SELECT id FROM chapters ORDER BY position LIMIT 1")!.id as number;
    await call("retryFetch", chap);
    await until(() => ctl.library!.db.get("SELECT COUNT(*) AS n FROM chapters WHERE fetch_state IS NULL")!.n === 1);
    await call("retryFetchFailed", r.slug);
    await until(() => ctl.library!.db.get("SELECT COUNT(*) AS n FROM chapters WHERE fetch_state IS NULL")!.n === 3);
    ctl.library!.setStoryFetchError(ctl.library!.storyRow(r.slug).id as number, "Lỗi giả");
    expect((await call("story", r.slug)).fetchError).toBe("Lỗi giả");
    await call("resumeFetch", r.slug);
    expect((await call("story", r.slug)).fetchError).toBeNull();
  });

  test("covers no longer shown leave the queue, so a search does not wait for them; one still shown elsewhere stays", async () => {
    const held: (() => void)[] = [];
    useNet((async (u: string | URL | Request, init?: RequestInit) => {
      const url = String(u);
      if (url.endsWith("/robots.txt")) return new Response("", { status: 404 });
      fetched.push(url);
      await new Promise<void>((res, rej) => {
        held.push(res);
        init?.signal?.addEventListener("abort", () => rej(Object.assign(new Error("x"), { name: "AbortError" })));
      });
      return new Response(new Uint8Array([1]), { headers: { "content-type": "image/png" } });
    }) as typeof fetch);
    const url = (n: number) => `https://cdn.test/w${n}.png`;
    src.suggestions = async () => [{ title: "t", items: [1, 2, 3].map((n) => ({ url: `${ROOT}${n}/`, name: `${n}`, cover: url(n) })) }];
    await call("discoverSuggestions", "fake", true);
    const got = [1, 2, 3, 3].map((n) => ctl.invoke("discoverCover", [url(n)]));
    await until(() => fetched.length === 1);
    for (const n of [1, 2, 3]) await call("discoverCoverDrop", url(n)); // 3 was asked for twice: still wanted once
    expect((await got[0]!).ok).toBe(false);
    expect((await got[1]!).ok).toBe(false);
    await until(() => fetched.length === 2);
    expect(fetched).toEqual([url(1), url(3)]);
    held.at(-1)!();
    expect((await got[3]!).ok).toBe(true);
  });

  test("discoverCover refuses non-https, a non-image, and a body over 2 MB; the cache keeps at most 200", async () => {
    useNet((async (u: string | URL | Request) => {
      const url = String(u);
      if (url.endsWith("/robots.txt")) return new Response("", { status: 404 });
      fetched.push(url);
      if (url.includes("html")) return new Response("<html>", { headers: { "content-type": "text/html" } });
      if (url.includes("huge")) return new Response(new Uint8Array(2 * 1024 * 1024 + 1), { headers: { "content-type": "image/png" } });
      return new Response(new Uint8Array([1]), { headers: { "content-type": "image/png" } });
    }) as typeof fetch);
    const items = ["html", "huge", "ok"].map((n) => ({ url: `${ROOT}${n}/`, name: n, cover: `https://cdn.test/${n}.png` }));
    src.suggestions = async () => [{ title: "t", items }];
    await call("discoverSuggestions", "fake", true);
    for (const n of ["html", "huge"]) {
      expect(await ctl.invoke("discoverCover", [`https://cdn.test/${n}.png`])).toMatchObject({ ok: false, error: { code: "InputError" } });
    }
    // an http address that is not the source's own is refused even if it was never fetched
    expect(await ctl.invoke("discoverCover", ["http://cdn.test/ok.png"])).toMatchObject({ ok: false, error: { code: "InputError" } });
    expect(await call("discoverCover", "https://cdn.test/ok.png")).toMatch(/^data:image\/png/);
    // 205 covers: the first ones fall out of the cache and are fetched again
    src.suggestions = async () => [{ title: "t", items: Array.from({ length: 205 }, (_, i) => ({ url: `${ROOT}${i}/`, name: `${i}`, cover: `https://cdn.test/c${i}.png` })) }];
    await call("discoverSuggestions", "fake", true);
    for (let i = 0; i < 205; i++) await call("discoverCover", `https://cdn.test/c${i}.png`);
    const before = fetched.length;
    await call("discoverCover", "https://cdn.test/c204.png");
    expect(fetched.length).toBe(before);
    await call("discoverCover", "https://cdn.test/c0.png");
    expect(fetched.length).toBe(before + 1);
  });

  test("a wake during the close of a library (stopSweep pending) does not start downloads on it", async () => {
    await call("chooseLibrary", join(dir, "lib"));
    hold(src);
    await call("discoverSave", "fake", `${ROOT}a/`);
    await until(() => src.chapterCalls > 0);
    await ctl.stopDownloads();
    expect(ctl.downloadsRunning).toBe(false);
    const calls = src.chapterCalls;
    const orig = ctl.stopSweep.bind(ctl);
    let entered!: () => void;
    let release!: () => void;
    const inClose = new Promise<void>((r) => (entered = r));
    const gate = new Promise<void>((r) => (release = r));
    vi.spyOn(ctl, "stopSweep").mockImplementation(async () => {
      await orig();
      entered();
      await gate;
    });
    const switching = ctl.chooseLibrary(join(dir, "lib2"));
    // wait for the close itself, not for a fixed time: creating lib2 may take long on a slow disk
    await inClose;
    try {
      ctl.wakeDownloads();
      await ctl.tick();
      expect(ctl.downloadsRunning).toBe(false);
    } finally {
      release();
      await switching;
    }
    expect(src.chapterCalls).toBe(calls);
  });

  test("shutdown aborts a running download before closing the library", async () => {
    await call("chooseLibrary", join(dir, "lib"));
    hold(src);
    await call("discoverSave", "fake", `${ROOT}a/`);
    await until(() => src.chapterCalls > 0);
    const errs: unknown[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...a) => void errs.push(a));
    const unhandled = (e: unknown) => errs.push(e);
    process.on("unhandledRejection", unhandled);
    await ctl.shutdown();
    expect(src.aborted).toBe(1);
    expect(ctl.library).toBeNull();
    src.open();
    await new Promise((x) => setTimeout(x, 50));
    process.off("unhandledRejection", unhandled);
    spy.mockRestore();
    expect(errs.filter((e) => /not open/i.test(String((e as any)?.message ?? e)))).toEqual([]);
    expect(errs).toEqual([]);
    const evs = downloads();
    expect(evs.some((e) => e.type === "story-error")).toBe(false);
  });

  test("switching library stops downloads of the old one", async () => {
    await call("chooseLibrary", join(dir, "lib"));
    hold(src);
    const r = await call("discoverSave", "fake", `${ROOT}a/`);
    await until(() => src.chapterCalls > 0);
    const old = ctl.library!;
    await call("chooseLibrary", join(dir, "lib2"));
    expect(src.aborted).toBe(1);
    expect(ctl.library).not.toBe(old);
    expect(await call("downloadsStatus")).toEqual([]);
    src.open();
    await new Promise((x) => setTimeout(x, 50));
    const reopened = openLibrary(join(dir, "lib"), { processName: "app" });
    expect(reopened.db.get("SELECT COUNT(*) AS n FROM chapters WHERE fetch_state IS NULL")!.n).toBe(0);
    expect(r.slug).toBeTruthy();
    reopened.close();
  });

  // ---- phase 6b: sync with the source ----
  const saved = async () => {
    await call("chooseLibrary", join(dir, "lib"));
    const r = await call("discoverSave", "fake", `${ROOT}a/`);
    await until(() => downloads().some((e) => e.type === "idle"));
    await until(() => !ctl.downloadsRunning);
    return r.slug as string;
  };
  const storyField = (slug: string, col: string) => ctl.library!.db.get(`SELECT ${col} AS v FROM stories WHERE slug = ?`, slug)!.v;

  test("checkSource sets check_wanted and wakes the downloads", async () => {
    const slug = await saved();
    const before = downloads().filter((e) => e.type === "check-done").length;
    await call("checkSource", slug);
    await until(() => downloads().filter((e) => e.type === "check-done").length > before);
    expect(storyField(slug, "check_wanted")).toBe(0);
    expect(storyField(slug, "checked_at")).not.toBeNull();
  });

  test("pauseStory aborts the running check of that story and the next run does not redo it", async () => {
    const slug = await saved();
    let tocCalls = 0;
    src.openToc = async (_u, ctx) => {
      tocCalls++;
      return new Promise((_, rej) => ctx.signal?.addEventListener("abort", () => rej(Object.assign(new Error("Aborted"), { name: "AbortError" })), { once: true }));
    };
    await call("checkSource", slug);
    await until(() => tocCalls === 1);
    expect((await call("downloadsStatus"))[0]).toMatchObject({ slug, phase: "check" });
    await call("pauseStory", slug);
    expect(storyField(slug, "check_wanted")).toBe(0);
    await new Promise((x) => setTimeout(x, 50));
    await ctl.tick();
    await new Promise((x) => setTimeout(x, 50));
    expect(tocCalls).toBe(1);
    expect(await call("downloadsStatus")).toEqual([]);
  });

  // ---- control of the downloads (2026-12-31) ----
  /** Closes the app and opens it again on the same library (a new controller with the same deps). */
  const reopen = async () => {
    await ctl.shutdown();
    ctl = new Controller(ctl.deps);
    await ctl.start();
  };
  const fetchedCount = (slug: string) =>
    ctl.library!.db.get("SELECT COUNT(*) AS n FROM chapters c JOIN stories s ON s.id = c.story_id WHERE s.slug = ? AND c.fetch_state IS NULL", slug)!.n as number;
  /** A toc of three chapters under the story's own address, so two stories never share a chapter. */
  const tocOfStory = () => {
    src.openToc = async (url) => ({
      pages: 1,
      read: async () => ({ entries: [1, 2, 3].map((i) => ({ url: `${url}${i}`, title: `Hồi ${i}`, index: i })), page: 1, pages: 1 }),
    });
  };

  test("pauseStory cuts the running request, survives reopening the library, and resumeFetch goes on", async () => {
    await call("chooseLibrary", join(dir, "lib"));
    hold(src);
    const { slug } = await call("discoverSave", "fake", `${ROOT}a/`);
    await until(() => src.chapterCalls > 0);
    await call("pauseStory", slug);
    expect(src.aborted).toBe(1);
    expect(storyField(slug, "paused")).toBe(1);
    expect(await call("downloadsStatus")).toEqual([]);
    src.open();
    await reopen();
    const calls = src.chapterCalls;
    await ctl.tick();
    await new Promise((x) => setTimeout(x, 50));
    expect(src.chapterCalls).toBe(calls);
    expect(fetchedCount(slug)).toBe(0);
    await call("resumeFetch", slug);
    await until(() => fetchedCount(slug) === 3);
    expect(storyField(slug, "paused")).toBe(0);
  });

  test("a chosen chapter that ends leaves the long download of the same story in downloadsStatus", async () => {
    await call("chooseLibrary", join(dir, "lib"));
    src.openToc = async () => ({ pages: 1, read: async () => ({ entries: [1, 2, 3, 4, 5, 6].map((i) => ({ url: `${ROOT}a/${i}`, title: `Hồi ${i}`, index: i })), page: 1, pages: 1 }) });
    hold(src);
    const { slug } = await call("discoverSave", "fake", `${ROOT}a/`);
    await until(() => src.chapterCalls === 1);
    const last = ctl.library!.db.get("SELECT id FROM chapters ORDER BY position DESC LIMIT 1")!.id;
    await call("downloadChapters", slug, [last]);
    // Lets the chapter in hand end and holds the next one.
    const step = async (n: number) => {
      const open = src.open;
      hold(src);
      open();
      await until(() => src.chapterCalls === n);
    };
    await step(2); // the chosen chapter
    expect(await call("downloadsStatus")).toEqual([expect.objectContaining({ slug, phase: "text" })]);
    await step(3); // back to the long download
    expect(downloads().filter((e) => e.type === "story-done")).toHaveLength(1);
    expect(await call("downloadsStatus")).toEqual([expect.objectContaining({ slug, phase: "toc", page: 1, pages: 1 })]);
    src.open();
    await until(() => downloads().some((e) => e.type === "idle"));
    expect(await call("downloadsStatus")).toEqual([]);
  });

  test("pauseStory on one story lets the others go on", async () => {
    tocOfStory();
    await call("chooseLibrary", join(dir, "lib"));
    hold(src);
    const a = await call("discoverSave", "fake", `${ROOT}a/`);
    await until(() => src.chapterCalls > 0);
    const b = await call("discoverSave", "fake", `${ROOT}b/`);
    await call("pauseStory", a.slug);
    src.open();
    await until(() => fetchedCount(b.slug) === 3);
    expect(fetchedCount(a.slug)).toBe(0);
    expect(storyField(b.slug, "paused")).toBe(0);
  });

  test("closing the app while a request waits: reopening goes on by itself", async () => {
    await call("chooseLibrary", join(dir, "lib"));
    hold(src);
    const orig = src.chapter;
    src.chapter = async (u, c) => (c.onWait?.({ why: "limit", until: Date.now() + 60_000 }), orig(u, c));
    const { slug } = await call("discoverSave", "fake", `${ROOT}a/`);
    await until(() => downloads().some((e) => e.type === "wait"));
    src.chapter = orig;
    src.open();
    await reopen();
    await until(() => fetchedCount(slug) === 3);
    expect(ctl.library!.sourceStops()).toEqual([]);
    expect(storyField(slug, "paused")).toBe(0);
  });

  test("a stopped source stays stopped after reopening until resumeSource; sourceStops names it", async () => {
    await call("chooseLibrary", join(dir, "lib"));
    let limited = true;
    const orig = src.chapter;
    src.chapter = async (u, c) => {
      if (limited) throw new SourceLimited("Fake", null);
      return orig(u, c);
    };
    const { slug } = await call("discoverSave", "fake", `${ROOT}a/`);
    await until(() => downloads().some((e) => e.type === "source-stop"));
    await until(() => !ctl.downloadsRunning);
    expect(await call("sourceStops")).toEqual([{ source: "fake", name: "Fake", kind: "limited", message: "Fake đang giới hạn lượt tải (HTTP 429).", retryAt: null, waitingChecks: 0, block: null }]);
    expect(await call("downloadsStatus")).toEqual([]);
    limited = false;
    const calls = src.chapterCalls;
    await reopen();
    await ctl.tick();
    await new Promise((x) => setTimeout(x, 50));
    expect(src.chapterCalls).toBe(calls);
    expect(fetchedCount(slug)).toBe(0);
    expect((await call("sourceStops")).map((s: { source: string }) => s.source)).toEqual(["fake"]);
    await call("resumeSource", "fake");
    await until(() => fetchedCount(slug) === 3);
    expect(await call("sourceStops")).toEqual([]);
  });

  test("a source stop drops the progress of every story of that source", async () => {
    tocOfStory();
    await call("chooseLibrary", join(dir, "lib"));
    hold(src);
    const a = await call("discoverSave", "fake", `${ROOT}a/`);
    await until(() => src.chapterCalls > 0);
    // a stale entry of another story of the same source, as a check left part way would leave it
    const b = await call("discoverSave", "fake", `${ROOT}b/`);
    (ctl as any).progress.set(b.slug, { phase: "check" });
    const orig = src.chapter;
    src.chapter = async () => {
      throw new SourceLimited("Fake", null);
    };
    // what the list holds at the very moment the stop is told (before the end of the run clears it anyway)
    let atStop: string[] | null = null;
    const emit = ctl.deps.emit;
    ctl.deps.emit = (e) => {
      if (e.type === "downloads" && e.event.type === "source-stop") atStop = [...(ctl as any).progress.keys()];
      emit(e);
    };
    src.open();
    await until(() => downloads().some((e) => e.type === "source-stop"));
    expect(atStop).toEqual([]);
    expect(events.some((e) => e.type === "changed")).toBe(true);
    src.chapter = orig;
    expect(a.slug).toBeTruthy();
  });

  // ---- limits, suggestions and stops (spec 2026-12-31-proxy-nguon-truyen) ----
  /** A source whose chapters really go through `ctx.http` (to https://<id>.test/), so the gate sees every call. */
  const httpSource = (id: string): Source => {
    const root = `https://${id}.test/`;
    return {
      id,
      name: `${id}.test`,
      home: root,
      owns: (u) => u.startsWith(root),
      suggestions: async () => [],
      search: async () => [],
      story: async (url) => ({ url, name: `Truyện ${id} ${url.length}`, genres: [], chapters: 3, chaptersApprox: false }),
      openToc: async (url) => ({ pages: 1, read: async () => ({ entries: [1, 2, 3].map((i) => ({ url: `${url}${i}`, title: `Hồi ${i}`, index: i })), page: 1, pages: 1 }) }),
      chapter: async (u, c) => {
        await c.http.getText(u, { signal: c.signal, priority: c.priority, onWait: c.onWait });
        return { kind: "ok", text: LONG };
      },
    };
  };
  /** The fake sites: per host, the calls made (robots.txt left out), the hosts answering 429, and an optional hold. */
  type Sites = { calls: Map<string, number>; blocked: Set<string>; hold: ((host: string, n: number) => Promise<void> | void) | null };
  const useSites = (ids: string[]): Sites => {
    const sites: Sites = { calls: new Map(), blocked: new Set(), hold: null };
    const sources = ids.map(httpSource);
    useNet(
      (async (u: string | URL | Request) => {
        const url = new URL(String(u));
        if (url.pathname === "/robots.txt") return new Response("", { status: 404 });
        const n = (sites.calls.get(url.host) ?? 0) + 1;
        sites.calls.set(url.host, n);
        await sites.hold?.(url.host, n);
        if (sites.blocked.has(url.host)) return new Response("", { status: 429 });
        return new Response("<html>trang</html>", { headers: { "content-type": "text/html" } });
      }) as typeof fetch,
      { limitOf: (id) => sourceLimit(id, cfgEnv()), nameOf: (id) => `${id}.test` },
    );
    ctl.deps.sources = () => sources;
    return sites;
  };
  const calls = (sites: Sites, id: string) => sites.calls.get(`${id}.test`) ?? 0;
  const chapterStates = (slug: string) =>
    ctl.library!.db.all("SELECT c.fetch_state AS f FROM chapters c JOIN stories s ON s.id = c.story_id WHERE s.slug = ? ORDER BY c.position", slug).map((r) => r.f);
  const settle = async () => {
    await ctl.tick();
    await new Promise((x) => setTimeout(x, 100));
    await until(() => !ctl.downloadsRunning);
  };
  const cfgFile = () => join(dir, "cfg", "config.json");

  test("a stopped source makes no call after reopening, after midnight, or after a limit change, until the user continues", async () => {
    const sites = useSites(["a", "b"]);
    sites.blocked.add("a.test");
    await call("chooseLibrary", join(dir, "lib"));
    const a = await call("discoverSave", "a", "https://a.test/x/");
    const b = await call("discoverSave", "b", "https://b.test/x/");
    await until(() => downloads().some((e) => e.type === "source-stop" && e.source === "a"));
    await until(() => fetchedCount(b.slug) === 3);
    await until(() => !ctl.downloadsRunning);
    expect(calls(sites, "a")).toBe(3); // one call and two retries, then the home IP is faulty
    expect(chapterStates(a.slug)).toEqual(["chua-tai", "chua-tai", "chua-tai"]);
    sites.blocked.delete("a.test"); // the site would answer now: only the user may go on
    await reopen();
    await settle();
    ctl.library!.db.run("UPDATE settings SET daily_check = '2000-01-01'");
    ctl.dailyChecks();
    await settle();
    await call("setSourceLimit", "a", { perMinute: 30 });
    await settle();
    expect(calls(sites, "a")).toBe(3);
    expect(chapterStates(a.slug)).toEqual(["chua-tai", "chua-tai", "chua-tai"]);
    expect((await call("sourceStops")).map((x: { source: string }) => x.source)).toEqual(["a"]);
    await call("resumeSource", "a");
    await until(() => fetchedCount(a.slug) === 3);
    expect(await call("sourceStops")).toEqual([]);
  });

  test("nothing writes a limit without a command: a run to a 429 stop leaves config.json byte for byte", async () => {
    const sites = useSites(["a"]);
    sites.blocked.add("a.test");
    await call("chooseLibrary", join(dir, "lib"));
    const before = readFileSync(cfgFile());
    await call("discoverSave", "a", "https://a.test/x/");
    await until(() => downloads().some((e) => e.type === "source-stop"));
    await until(() => !ctl.downloadsRunning);
    expect((await call("sourceLimits"))[0].block).toMatchObject({ ip: HOME_IP, status: 429 });
    expect(readFileSync(cfgFile()).equals(before)).toBe(true);
  });

  test.each([
    ["resumeSource", (_slug: string, _id: number) => ["fake"]],
    ["resumeFetch", (slug: string) => [slug]],
    ["retryFetch", (_slug: string, id: number) => [id]],
    ["downloadChapters", (slug: string, id: number) => [slug, [id]]],
  ] as const)("every continue button calls resumeEarly once: %s", async (name, args) => {
    const slug = await saved();
    const id = ctl.library!.db.get("SELECT id FROM chapters ORDER BY position LIMIT 1")!.id as number;
    ctl.library!.db.run("UPDATE chapters SET fetch_state = 'loi-tai', fetch_error = 'x' WHERE id = ?", id);
    ctl.library!.setSourceStop("fake", { kind: "limited", message: "m", retryAt: null });
    await reopen();
    const early = vi.spyOn(net.gate, "resumeEarly");
    await call(name, ...args(slug, id));
    await ctl.tick();
    expect(early).toHaveBeenCalledTimes(1);
    expect(early).toHaveBeenCalledWith("fake");
  });

  test("opening another library calls resumeEarly zero times", async () => {
    await saved();
    ctl.library!.setSourceStop("fake", { kind: "limited", message: "m", retryAt: null });
    await reopen();
    const early = vi.spyOn(net.gate, "resumeEarly");
    await call("chooseLibrary", join(dir, "lib2"));
    await ctl.tick();
    await call("chooseLibrary", join(dir, "lib"));
    await ctl.tick();
    expect(early).not.toHaveBeenCalled();
  });

  test("retrySource lets the IP go early and clears no stop", async () => {
    await saved();
    ctl.library!.setSourceStop("fake", { kind: "limited", message: "m", retryAt: null });
    const early = vi.spyOn(net.gate, "resumeEarly");
    await call("retrySource", "fake");
    expect(early).toHaveBeenCalledWith("fake", "discover");
    expect((await call("sourceStops")).map((x: { source: string }) => x.source)).toEqual(["fake"]);
  });

  test("sourceLimits shows the block right after the first 429, while the source still downloads", async () => {
    const sites = useSites(["a"]);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let reached = false;
    sites.hold = async (_h, n) => {
      if (n === 1) sites.blocked.add("a.test"); // the first call gets a 429, the retry an answer
      else sites.blocked.delete("a.test");
      if (n === 3) {
        reached = true;
        await held;
      }
    };
    await call("chooseLibrary", join(dir, "lib"));
    const { slug } = await call("discoverSave", "a", "https://a.test/x/");
    await until(() => reached);
    expect(ctl.downloadsRunning).toBe(true);
    const [view] = await call("sourceLimits");
    expect(view).toMatchObject({ source: "a", name: "a.test", isDefault: true, proxy: false, ipCount: 1, stopped: false, block: { ip: HOME_IP, status: 429, suggestion: { kind: "keep", reason: "few-calls" } } });
    expect(events.some((e) => e.type === "sources-changed")).toBe(true);
    release();
    await until(() => fetchedCount(slug) === 3);
  });

  describe("suggestions", () => {
    const setBlock = (value = 16) =>
      net.history.setBlock({ source: "fake", host: "fake.test", ip: HOME_IP, status: 429, at: Date.now(), m: 20, h: 40, suggestion: { kind: "set", field: "perMinute", value, wholeSource: false }, dismissed: false });
    const savedLimit = () => JSON.parse(readFileSync(cfgFile(), "utf8")).sources?.fake?.limit;

    test("applySuggestion saves only the field shown and wakes a waiting request (touch)", async () => {
      await call("chooseLibrary", join(dir, "lib"));
      setBlock();
      const touch = vi.spyOn(net.gate, "touch");
      await call("applySuggestion", "fake", { field: "perMinute", value: 16 }, false);
      expect(savedLimit()).toEqual({ perMinute: 16 });
      expect(sourceLimit("fake", cfgEnv())).toEqual({ perSecond: 5, perMinute: 16, perHour: null });
      expect(touch).toHaveBeenCalled();
      // applied: the suggestion is no longer open
      expect((await call("sourceLimits"))[0].block.suggestion).toBeNull();
    });

    test("a suggestion that changed since it was shown is refused and config.json stays", async () => {
      await call("chooseLibrary", join(dir, "lib"));
      setBlock(12);
      const before = readFileSync(cfgFile());
      const r = await ctl.invoke("applySuggestion", ["fake", { field: "perMinute", value: 16 }, false]);
      expect(r).toEqual({ ok: false, error: { code: "InputError", message: "Đề xuất vừa đổi, hãy xem lại." } });
      expect(readFileSync(cfgFile()).equals(before)).toBe(true);
      net.history.dismissBlock("fake");
      expect((await ctl.invoke("applySuggestion", ["fake", { field: "perMinute", value: 12 }, false])).ok).toBe(false);
    });

    test("applySuggestion with resume clears the stop, lets the IP go early and the story downloads", async () => {
      await call("chooseLibrary", join(dir, "lib"));
      ctl.library!.setSourceStop("fake", { kind: "limited", message: "m", retryAt: null });
      const { slug } = await call("discoverSave", "fake", `${ROOT}a/`);
      await settle();
      expect(fetchedCount(slug)).toBe(0);
      setBlock();
      const early = vi.spyOn(net.gate, "resumeEarly");
      await call("applySuggestion", "fake", { field: "perMinute", value: 16 }, true);
      await until(() => fetchedCount(slug) === 3);
      expect(early).toHaveBeenCalledWith("fake");
      expect(await call("sourceStops")).toEqual([]);
    });

    test("dismissSuggestion hides it; sourceStops carries the block", async () => {
      await call("chooseLibrary", join(dir, "lib"));
      setBlock();
      ctl.library!.setSourceStop("fake", { kind: "limited", message: "m", retryAt: null });
      expect((await call("sourceStops"))[0].block).toMatchObject({ ip: HOME_IP, m: 20, suggestion: { kind: "set", value: 16 } });
      await call("dismissSuggestion", "fake");
      expect((await call("sourceStops"))[0].block).toMatchObject({ ip: HOME_IP, suggestion: null });
    });

    test("setSourceLimit and resetSourceLimit touch the gate; bad input is refused", async () => {
      const touch = vi.spyOn(net.gate, "touch");
      await call("setSourceLimit", "fake", { perHour: 100, perSecond: null });
      expect(sourceLimit("fake", cfgEnv())).toEqual({ perSecond: null, perMinute: null, perHour: 100 });
      expect(touch).toHaveBeenCalledTimes(1);
      expect((await call("sourceLimits"))[0].isDefault).toBe(false);
      await call("resetSourceLimit", "fake");
      expect(touch).toHaveBeenCalledTimes(2);
      expect((await call("sourceLimits"))[0]).toMatchObject({ isDefault: true, limit: { perSecond: 5, perMinute: null, perHour: null } });
      for (const args of [["fake", { perDay: 3 }], ["fake", { perMinute: "3" }], ["fake", { perMinute: 0 }], ["fake", null], ["khong-co", {}], ["fake", { field: "perDay", value: 1 }, false]]) {
        const r = await ctl.invoke(args.length === 3 ? "applySuggestion" : "setSourceLimit", args);
        expect(r, JSON.stringify(args)).toMatchObject({ ok: false, error: { code: "InputError" } });
      }
      expect(touch).toHaveBeenCalledTimes(2);
    });
  });

  test("a stop is told once for a source with two stories, and again after the user continues; the fault is logged", async () => {
    const sites = useSites(["a"]);
    sites.blocked.add("a.test");
    const told: StopNotice[] = [];
    ctl.deps.sourceStopped = (s) => told.push(s);
    try {
      await call("chooseLibrary", join(dir, "lib"));
      await call("discoverSave", "a", "https://a.test/x/");
      await call("discoverSave", "a", "https://a.test/y/");
      await until(() => downloads().some((e) => e.type === "source-stop"));
      await settle();
      expect(told).toHaveLength(1);
      expect(told[0]).toMatchObject({ source: "a", name: "a.test", kind: "limited", suggestion: "Nên giữ nguyên giới hạn: IP này có thể đã bị chặn từ trước." });
      await call("resumeSource", "a");
      await until(() => downloads().filter((e) => e.type === "source-stop").length === 2);
      await settle();
      expect(told).toHaveLength(2);
      expect(logText()).toMatch(/WARN source\.ip-fault \{"source":"a","host":"a\.test","ip":"home","kind":"limited","until":\d+\}/);
    } finally {
      delete ctl.deps.sourceStopped;
    }
  });

  test("a layout stop carries no suggestion, even with an open block record", async () => {
    useSites(["a"]);
    const told: StopNotice[] = [];
    ctl.deps.sourceStopped = (s) => told.push(s);
    net.history.setBlock({ source: "a", host: "a.test", ip: HOME_IP, status: 429, at: Date.now(), m: 20, h: 40, suggestion: { kind: "set", field: "perMinute", value: 16, wholeSource: false }, dismissed: false });
    const [src] = ctl.deps.sources!();
    src!.chapter = async () => {
      throw new SourceLayoutChanged("a.test");
    };
    try {
      await call("chooseLibrary", join(dir, "lib"));
      await call("discoverSave", "a", "https://a.test/x/");
      await until(() => downloads().some((e) => e.type === "source-stop"));
      await settle();
      expect(told).toHaveLength(1);
      expect(told[0]).toMatchObject({ kind: "layout", suggestion: "" });
    } finally {
      delete ctl.deps.sourceStopped;
    }
  });

  test.each([
    ["downloadChapters", (slug: string, id: number) => [slug, [id]]],
    ["syncSource", (slug: string) => [slug]],
  ] as const)("%s with nothing to queue still lets the IP go early when it cleared a stop", async (name, args) => {
    const slug = await saved();
    const id = ctl.library!.db.get("SELECT id FROM chapters ORDER BY position LIMIT 1")!.id as number;
    ctl.library!.db.run("UPDATE chapters SET gone_at = 1"); // nothing left to sync
    ctl.library!.setSourceStop("fake", { kind: "limited", message: "m", retryAt: null });
    await reopen();
    await settle();
    const early = vi.spyOn(net.gate, "resumeEarly");
    ctl.tick = async () => {}; // a watch step in flight: the tick after the command does nothing
    const r = await call(name, ...args(slug, id));
    expect(Object.values(r)[0]).toBe(0); // nothing queued: only the cleared stop asks for the wake
    expect(await call("sourceStops")).toEqual([]);
    expect(early).toHaveBeenCalledWith("fake");
  });

  test("downloadChapters checks its arguments", async () => {
    const slug = await saved();
    const id = ctl.library!.db.get("SELECT id FROM chapters ORDER BY position LIMIT 1")!.id as number;
    for (const args of [["khong-co", [id]], [slug, []], [slug, [1.5]], [slug, ["1"]], [slug, "1"], [7, [id]]]) {
      const r = await ctl.invoke("downloadChapters", args);
      expect(r, JSON.stringify(args)).toMatchObject({ ok: false, error: { code: "InputError" } });
    }
  });

  test("downloadChapters makes no audio job", async () => {
    const slug = await saved();
    await call("setAutoJob", true);
    const ids = ctl.library!.db.all("SELECT id FROM chapters ORDER BY position").map((r) => r.id as number);
    ctl.library!.db.run("UPDATE chapters SET fetch_state = 'loi-tai', fetch_error = 'x' WHERE id IN (?, ?)", ids[0], ids[1]);
    const jobsBefore = ctl.library!.db.get("SELECT COUNT(*) AS n FROM jobs")!.n;
    expect(await call("downloadChapters", slug, [ids[0], ids[1], ids[2]])).toEqual({ queued: 2, skipped: 1 });
    await until(() => fetchedCount(slug) === 3);
    expect(ctl.library!.db.get("SELECT COUNT(*) AS n FROM jobs")!.n).toBe(jobsBefore);
  });

  test("downloadsStatus shows the wait and drops it when the request goes on", async () => {
    await call("chooseLibrary", join(dir, "lib"));
    hold(src);
    const until0 = Date.now() + 60_000;
    let first = true;
    const orig = src.chapter;
    src.chapter = async (u, c) => {
      if (first) {
        first = false;
        c.onWait?.({ why: "limit", until: until0 });
        return orig(u, c);
      }
      // the second chapter hangs, so the story stays in the list
      return new Promise((_, rej) => c.signal?.addEventListener("abort", () => rej(Object.assign(new Error("Aborted"), { name: "AbortError" })), { once: true }));
    };
    const { slug } = await call("discoverSave", "fake", `${ROOT}a/`);
    await until(() => downloads().some((e) => e.type === "wait"));
    expect((await call("downloadsStatus"))[0]).toMatchObject({ slug, wait: { why: "limit", until: until0 } });
    src.open();
    await until(() => downloads().some((e) => e.type === "chapter-done"));
    const st = await call("downloadsStatus");
    expect(st).toHaveLength(1);
    expect(st[0].wait).toBeUndefined();
  });

  describe("dailyChecks", () => {
    afterEach(() => vi.useRealTimers());
    const checks = () => downloads().filter((e) => e.type === "check-start").length;
    const setDay = (d: string) => vi.setSystemTime(new Date(`${d}T10:00:00`));

    test("once at start, not again the same day, again when the window is shown after midnight", async () => {
      vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
      setDay("2027-01-05");
      const slug = await saved();
      // as if the app was last opened yesterday and the story was checked then
      ctl.library!.db.run("UPDATE settings SET daily_check = '2027-01-04'");
      ctl.library!.db.run("UPDATE stories SET checked_at = ?", new Date("2027-01-04T10:00:00").getTime());
      await reopen();
      await until(() => checks() === 1);
      await until(() => !ctl.downloadsRunning);
      expect(storyField(slug, "check_wanted")).toBe(0);
      await reopen();
      ctl.dailyChecks();
      await ctl.tick();
      await new Promise((x) => setTimeout(x, 50));
      expect(checks()).toBe(1);
      // past midnight: the poll alone queues nothing, showing the window does
      vi.setSystemTime(new Date("2027-01-06T00:05:00"));
      await ctl.tick();
      await new Promise((x) => setTimeout(x, 50));
      expect(checks()).toBe(1);
      expect(storyField(slug, "check_wanted")).toBe(0);
      ctl.dailyChecks();
      await until(() => checks() === 2);
    });

    test("a new day clears a network stop of yesterday and the story goes on, without resumeEarly", async () => {
      vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
      setDay("2027-01-05");
      await call("chooseLibrary", join(dir, "lib"));
      let down = true;
      const orig = src.chapter;
      src.chapter = async (u, c) => {
        if (down) throw new SourceTransient("Fake", "không kết nối được");
        return orig(u, c);
      };
      const { slug } = await call("discoverSave", "fake", `${ROOT}a/`);
      await until(() => downloads().some((e) => e.type === "source-stop"));
      await until(() => !ctl.downloadsRunning);
      expect((await call("sourceStops"))[0]).toMatchObject({ kind: "network" });
      down = false;
      const early = vi.spyOn(net.gate, "resumeEarly");
      setDay("2027-01-06");
      ctl.dailyChecks();
      await until(() => fetchedCount(slug) === 3);
      expect(await call("sourceStops")).toEqual([]);
      expect(early).not.toHaveBeenCalled();
    });

    test("a new day leaves a limited stop: the user must continue", async () => {
      vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
      setDay("2027-01-05");
      await call("chooseLibrary", join(dir, "lib"));
      src.chapter = async () => {
        throw new SourceLimited("Fake", null);
      };
      await call("discoverSave", "fake", `${ROOT}a/`);
      await until(() => downloads().some((e) => e.type === "source-stop"));
      await until(() => !ctl.downloadsRunning);
      setDay("2027-01-06");
      ctl.dailyChecks();
      expect((await call("sourceStops")).map((x: { kind: string }) => x.kind)).toEqual(["limited"]);
    });
  });

  test("resolveConflict source takes the source text", async () => {
    const slug = await saved();
    const id = ctl.library!.db.get("SELECT id FROM chapters ORDER BY position LIMIT 1")!.id as number;
    const fresh = "Văn bản mới từ nguồn, đủ dài. ".repeat(20);
    src.chapter = async () => ({ kind: "ok", text: fresh });
    ctl.library!.db.run("UPDATE chapters SET conflict_hash = 'x' WHERE id = ?", id);
    await call("resolveConflict", id, "source");
    expect((await readFile((ctl.library as any).textPath(slug, id), "utf8")).trim()).toBe(fresh.trim());
    expect(ctl.library!.db.get("SELECT conflict_hash AS c FROM chapters WHERE id = ?", id)!.c).toBeNull();
  });

  test("IPC validates input: bad slug, bad chapter id, bad range", async () => {
    const slug = await saved();
    for (const [name, args] of [
      ["checkSource", [42]], ["checkSource", ["khong-co"]], ["syncSource", [7]], ["previewSync", [{}]], ["pauseStory", [null]], ["resumeSource", [3]],
      ["markNewSeen", ["khong-co"]], ["restoreRemoved", [1]], ["setSourceOptions", [slug, { autoCheck: "yes" }]], ["setSourceOptions", [slug, null]],
      ["resolveConflict", ["a", "source"]], ["resolveConflict", [1, "other"]], ["resolveConflict", [999999, "mine"]], ["resolveConflict", [999999, "source"]],
      ["retryLocked", ["a"]], ["retryLocked", [999999]],
      ["previewSync", [slug, { from: 3, to: 1 }]], ["syncSource", [slug, { from: "a", to: 2 }]], ["syncSource", [slug, [1, 2]]], ["syncSource", [slug, { from: 0, to: 2 }]],
    ] as const) {
      const r = await ctl.invoke(name, [...args]);
      expect(r.ok, `${name} ${JSON.stringify(args)}`).toBe(false);
    }
  });

  // ---- proxies (spec 2026-12-31-proxy-nguon-truyen): the app's default net with fake tunnels and checks ----
  describe("proxies", () => {
    const PW = "s3cret-pw";
    const line = (n: number) => `http://u${n}:${PW}@10.0.0.${n}:8000`;
    const idOf = (n: number) => `http://u${n}@10.0.0.${n}:8000`;
    const proxiesFile = () => join(dir, "cfg", "proxies.txt");
    const writeProxies = async (text: string) => {
      await mkdir(join(dir, "cfg"), { recursive: true });
      await writeFile(proxiesFile(), text);
    };
    type Rig = {
      home: string[];
      tunneled: { via: string; url: string }[];
      checks: string[][];
      checkUrls: (string | undefined)[];
      verdict: (l: ProxyLine) => CheckResult;
      blocked: boolean;
    };
    let rig: Rig;
    const site = (u: string): Response => {
      const url = new URL(u);
      if (url.pathname === "/robots.txt") return new Response("", { status: 404 });
      if (url.pathname.endsWith(".png")) return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } });
      if (rig.blocked) return new Response("", { status: 429 });
      return new Response("<html>trang</html>", { headers: { "content-type": "text/html" } });
    };
    /** Every call of this source goes through `ctx.http`, its covers on another host (cdn-<id>.test). */
    const proxySource = (id: string): Source => {
      const root = `https://${id}.test/`;
      const cover = `https://cdn-${id}.test/c.png`;
      const get = (u: string, c: SourceCtx) => c.http.getText(u, { signal: c.signal, priority: c.priority, onWait: c.onWait });
      return {
        id,
        name: `${id}.test`,
        home: root,
        owns: (u) => u.startsWith(root),
        suggestions: async (c) => (await get(root, c), [{ title: "Hàng", items: [{ url: `${root}x/`, name: "X", cover }] }]),
        search: async (q, c) => (await get(`${root}tim?q=${encodeURIComponent(q)}`, c), [{ url: `${root}x/`, name: q, cover }]),
        story: async (url, c) => (await get(url, c), { url, name: `Truyện ${id}`, genres: [], chapters: 3, chaptersApprox: false, cover }),
        openToc: async (url, c) => {
          await get(`${url}muc-luc`, c);
          return { pages: 1, read: async () => ({ entries: [1, 2, 3].map((i) => ({ url: `${url}${i}`, title: `Hồi ${i}`, index: i })), page: 1, pages: 1 }) };
        },
        chapter: async (u, c) => (await get(u, c), { kind: "ok", text: LONG }),
      };
    };
    const ok = (l: ProxyLine): CheckResult => ({ ok: true, ip: l.host.replace(/^10\./, "5."), country: "VN", ms: 1, at: Date.now() });
    const dead = (): CheckResult => ({ ok: false, kind: "connect", at: Date.now() });
    const allText = () => JSON.stringify(events) + logText();

    beforeEach(() => {
      rig = { home: [], tunneled: [], checks: [], checkUrls: [], verdict: ok, blocked: false };
      ctl.deps.net = undefined;
      ctl.deps.netIo = {
        fetch: (async (u: string | URL | Request) => (rig.home.push(String(u)), site(String(u)))) as typeof fetch,
        openTunnel: ((l: ProxyLine) => ({
          fetch: (async (u: string | URL | Request) => (rig.tunneled.push({ via: l.id, url: String(u) }), site(String(u)))) as typeof fetch,
          close: async () => {},
        })) as never,
        checkProxies: async (lines, o) => {
          rig.checks.push(lines.map((l) => l.id));
          rig.checkUrls.push(o.url);
          for (const l of lines) o.onResult(l.id, rig.verdict(l));
          return { offline: false };
        },
        homeIp: async () => "8.8.8.8",
      };
      ctl.deps.sources = () => [proxySource("a"), proxySource("b")];
    });
    afterEach(() => {
      delete ctl.deps.netIo;
    });

    test.each([
      ["a list that works", [1, 2], ok],
      ["an empty list", [], ok],
      ["a list where every proxy is dead", [1, 2], dead],
    ] as const)("a proxied source never uses the home fetch: %s", async (_name, lines, verdict) => {
      rig.verdict = verdict;
      if (lines.length > 0) await writeProxies(lines.map(line).join("\n"));
      for (const use of ["discover", "toc"]) await call("setProxyUse", use, true);
      const works = verdict === ok && lines.length > 0;
      await call("chooseLibrary", join(dir, "lib"));
      // With working proxies every call is made through them from the start (robots.txt of each host included). Else
      // the story is saved from home first, then checked through the pool: the background work stops there too.
      if (works) await call("setSourceProxy", "a", true);
      const { slug } = await call("discoverSave", "a", "https://a.test/s/");
      await until(() => fetchedCount(slug) === 3);
      await until(() => !ctl.downloadsRunning);
      await call("setSourceProxy", "a", true);
      if (!works) rig.home.length = 0;
      await ctl.invoke("discoverSuggestions", ["a", true]);
      await ctl.invoke("discoverSearch", ["a", "tên"]);
      await ctl.invoke("discoverStory", ["a", "https://a.test/x/"]);
      await ctl.invoke("discoverCover", ["https://cdn-a.test/c.png"]);
      await ctl.invoke("discoverSave", ["a", "https://a.test/y/"]);
      await call("checkSource", slug);
      await until(() => downloads().some((e) => e.type === "check-done" || e.type === "source-stop"));
      await until(() => !ctl.downloadsRunning);
      expect(rig.home).toEqual([]);
      if (works) {
        const urls = rig.tunneled.map((t) => t.url);
        for (const u of ["https://a.test/robots.txt", "https://cdn-a.test/robots.txt", "https://cdn-a.test/c.png", "https://a.test/tim?q=t%C3%AAn", "https://a.test/s/muc-luc"]) expect(urls).toContain(u);
        expect(downloads().some((e) => e.type === "source-stop")).toBe(false);
      } else {
        expect(rig.tunneled).toEqual([]);
        expect(downloads().find((e) => e.type === "source-stop")).toMatchObject({ source: "a", kind: "proxy" });
      }
      // a source without proxies still goes from home
      await call("discoverSearch", "b", "x");
      expect(rig.home.some((u) => u.startsWith("https://b.test/"))).toBe(true);
    });

    test("the proxy switch of a source takes effect from its next call; proxies.txt edited while running changes proxyState", async () => {
      await writeProxies(line(1));
      await call("setProxyUse", "discover", true);
      await call("setSourceProxy", "a", true);
      await call("discoverSearch", "a", "x");
      expect(rig.home).toEqual([]);
      expect(rig.tunneled.length).toBeGreaterThan(0);
      await call("setSourceProxy", "a", false);
      const before = rig.tunneled.length;
      await call("discoverSearch", "a", "y");
      expect(rig.home.some((u) => u.startsWith("https://a.test/"))).toBe(true);
      expect(rig.tunneled.length).toBe(before);
      expect((await call("sourceLimits")).find((v: { source: string }) => v.source === "a").proxy).toBe(false);

      expect((await call("proxyState")).rows.map((r: { id: string }) => r.id)).toEqual([idOf(1)]);
      const checked = rig.checks.length;
      await writeProxies(`${line(1)}\n${line(2)}\nsocks4://9.9.9.9:1080\n`);
      await until(() => rig.checks.length > checked);
      const st = await call("proxyState");
      expect(st.rows.map((r: { id: string }) => r.id)).toEqual([idOf(1), idOf(2)]);
      expect(st.bad).toEqual([{ lineNo: 3, shown: "socks4://9.9.9.9:1080", why: "SOCKS4 không được hỗ trợ" }]);
      expect(rig.checks.at(-1)).toEqual([idOf(2)]); // only the new line is checked
    });

    test("by default only the chapters go through the proxies; each switch moves its own calls", async () => {
      await writeProxies(line(1));
      await call("chooseLibrary", join(dir, "lib"));
      await call("setSourceProxy", "a", true);
      const tunneled = () => rig.tunneled.map((t) => t.url);
      const { slug } = await call("discoverSave", "a", "https://a.test/s/");
      await until(() => fetchedCount(slug) === 3);
      await until(() => !ctl.downloadsRunning);
      await call("discoverSearch", "a", "x");
      await call("discoverCover", "https://cdn-a.test/c.png").catch(() => undefined);
      expect(tunneled().sort()).toEqual(["https://a.test/s/1", "https://a.test/s/2", "https://a.test/s/3"]);
      for (const u of ["https://a.test/s/", "https://a.test/s/muc-luc", "https://a.test/tim?q=x", "https://cdn-a.test/c.png"]) expect(rig.home).toContain(u);
      expect((await call("sourceLimits"))[0]).toMatchObject({ proxy: true, proxyUse: { discover: false, toc: false, chapters: true }, ipCount: 1 });

      await call("setProxyUse", "toc", true);
      expect((await call("proxyState")).use).toEqual({ discover: false, toc: true, chapters: true });
      rig.home.length = rig.tunneled.length = 0;
      await call("checkSource", slug);
      await until(() => tunneled().includes("https://a.test/s/muc-luc"));
      await until(() => !ctl.downloadsRunning);
      expect(rig.home).toEqual([]);
    });

    test("adding proxies, changing mode or assigning does not restart a stopped source", async () => {
      await call("setSourceProxy", "a", true);
      await call("chooseLibrary", join(dir, "lib"));
      const { slug } = await call("discoverSave", "b", "https://b.test/s/");
      await until(() => fetchedCount(slug) === 3);
      ctl.library!.db.run("UPDATE stories SET source = 'a', check_wanted = 1 WHERE slug = ?", slug);
      ctl.library!.setSourceStop("a", { kind: "proxy", message: "m", retryAt: null });
      await reopen();
      const early = vi.spyOn(ctl.net().gate, "resumeEarly");
      rig.tunneled.length = 0;
      await call("addProxies", `${line(1)}\n${line(2)}`);
      await call("checkProxies");
      await call("setProxyMode", "sequential");
      await call("assignSource", "a", idOf(2));
      await call("moveSource", "a");
      await call("setProxyMode", "fixed");
      await call("setFixedProxy", idOf(1));
      await call("setSourceProxy", "a", true);
      await ctl.tick();
      await new Promise((r) => setTimeout(r, 100));
      await until(() => !ctl.downloadsRunning);
      expect(early).not.toHaveBeenCalled();
      expect(rig.tunneled).toEqual([]);
      expect((await call("sourceStops")).map((x: { source: string }) => x.source)).toEqual(["a"]);
      const st = await call("proxyState");
      expect(st).toMatchObject({ mode: "fixed", fixed: idOf(1), counts: { ready: 2, blocked: 0, dead: 0 } });
      expect(st.rows.map((r: { sources: string[] }) => r.sources)).toEqual([[], []]); // labels only in sequential
    });

    test("the password is in no command result, event, log line or export", async () => {
      const results: unknown[] = [];
      const run = async (name: string, ...args: unknown[]) => results.push(await ctl.invoke(name, args));
      const pick = join(dir, "them.txt");
      await writeFile(pick, `${line(3)}\nhttp://u9:${PW}@\nsocks4://u:${PW}@1.2.3.4:1080\n`);
      proxyPick = pick;
      settingsSave = join(dir, "export.json");
      await call("chooseLibrary", join(dir, "lib"));
      await run("addProxies", `${line(1)}\n${line(2)}\nx:${PW}\nhttp://x:${PW}@bad host:1\n`);
      await run("importProxyFile");
      await run("proxyState");
      await run("setSourceProxy", "a", true);
      await run("setProxyUse", "discover", true);
      await run("setProxyUse", "toc", true);
      await run("setProxyMode", "sequential");
      await run("assignSource", "a", idOf(2));
      await run("moveSource", "a");
      // a download through the pool that gets 429s: faults, a switch to another line, a stop
      rig.blocked = true;
      await run("discoverSave", "a", "https://a.test/s/");
      await until(() => !ctl.downloadsRunning);
      rig.blocked = false;
      rig.verdict = (l) => (l.id === idOf(3) ? dead() : ok(l));
      await run("checkProxies");
      await run("checkProxies", [idOf(1)]);
      await run("setProxyMode", "fixed");
      await run("setFixedProxy", idOf(1));
      await run("setFixedProxy", line(1)); // refused, and the message does not repeat it
      await run("proxyState");
      await run("removeDeadProxies");
      await run("removeProxies", [idOf(2)]);
      await run("openProxyFolder");
      await run("sourceLimits");
      await run("sourceStops");
      await run("exportSettings");
      await run("proxyState");
      expect(events.some((e) => e.type === "source-ip")).toBe(true);
      expect(logText()).toMatch(/source\.ip-fault/);
      const out = JSON.stringify(results) + allText() + readFileSync(settingsSave, "utf8");
      expect(out).not.toContain(PW);
      expect(results.at(-1)).toMatchObject({ ok: true, value: { rows: [{ id: idOf(1), shown: "http://u1:•••@10.0.0.1:8000" }] } });
    });

    test("bad arguments are refused with InputError", async () => {
      await writeProxies(line(1));
      for (const [name, args] of [
        ["setProxyMode", ["bogus"]], ["setProxyMode", [1]], ["setProxyUse", ["bia", true]], ["setProxyUse", ["toc", "yes"]], ["setFixedProxy", ["http://khong@co:1"]], ["setFixedProxy", [null]],
        ["assignSource", ["a", "http://khong@co:1"]], ["assignSource", ["khong-co", idOf(1)]], ["moveSource", ["khong-co"]],
        ["setSourceProxy", ["khong-co", true]], ["setSourceProxy", ["a", "yes"]], ["removeProxies", [["http://khong@co:1"]]], ["removeProxies", ["x"]],
        ["checkProxies", [["http://khong@co:1"]]], ["checkProxies", ["x"]], ["addProxies", [5]], ["addProxies", ["x".repeat(1024 * 1024 + 1)]],
      ] as const) {
        expect(await ctl.invoke(name, [...args]), `${name} ${JSON.stringify(args).slice(0, 80)}`).toMatchObject({ ok: false, error: { code: "InputError" } });
      }
      expect(readFileSync(proxiesFile(), "utf8")).toBe(line(1));
    });

    test("one log line per check run: total, ok, offline", async () => {
      await writeProxies(`${line(1)}\n${line(2)}`);
      rig.verdict = (l) => (l.id === idOf(2) ? dead() : ok(l));
      expect(await call("checkProxies")).toEqual({ offline: false });
      expect(logText().match(/INFO proxy\.check .*/g)).toEqual(['INFO proxy.check {"total":2,"ok":1,"offline":false}']);
      expect((await call("proxyState")).counts).toEqual({ ready: 1, blocked: 0, dead: 1 });
      expect(await call("removeDeadProxies")).toBe(1);
      expect(readFileSync(proxiesFile(), "utf8")).toBe(`${line(1)}\n`);
    });

    test("N2A_PROXY_CHECK_URL is used only with N2A_E2E=1", async () => {
      await writeProxies(line(1));
      const url = "http://127.0.0.1:9/trace";
      for (const [extra, want] of [[{ N2A_PROXY_CHECK_URL: url }, undefined], [{ N2A_PROXY_CHECK_URL: url, N2A_E2E: "1" }, url]] as const) {
        const c = new Controller({ ...ctl.deps, env: { ...cfgEnv(), ...extra } });
        try {
          rig.checkUrls.length = 0;
          await c.invoke("checkProxies", []);
          expect(rig.checkUrls).toEqual([want]);
        } finally {
          await c.shutdown();
        }
      }
    });
  });
});

describe("assets", () => {
  async function ready() {
    await ctl.start();
    await call("chooseLibrary", join(dir, "lib"));
  }
  const until = async (f: () => boolean) => {
    for (let i = 0; i < 300 && !f(); i++) await new Promise((r) => setTimeout(r, 50));
    expect(f()).toBe(true);
  };

  test("addAssets picks files in main, normalizes them in the background and pushes assets events", async () => {
    await ready();
    const src = join(dir, "clip.mp4");
    await makeMedia(await getTools(), src, { seconds: 2 });
    expect(await call("addAssets", "video")).toEqual([]); // cancelled
    videoPick = [src];
    const added = await call("addAssets", "video");
    expect(added).toHaveLength(1);
    await until(() => events.some((e) => e.type === "assets" && e.event.event === "asset-done"));
    const list = await call("listAssets");
    expect(list[0].state).toBe("san-sang");
    await expect(call("addAssets", "bogus")).rejects.toThrow();
  });

  test("chooseLibrary resets a row left dang-xu-ly and removes its .part", async () => {
    await ready();
    const lib = (ctl as any).library as Library;
    const src = join(dir, "clip.mp4");
    await makeMedia(await getTools(), src, { seconds: 2 });
    videoPick = [src];
    const [a] = await call("addAssets", "video");
    await until(() => events.some((e) => e.type === "assets" && e.event.event === "asset-done"));
    const part = join(lib.root, "_assets", "video", `${a.id}.part.mp4`);
    lib.db.run("UPDATE assets SET state = 'dang-xu-ly' WHERE id = ?", a.id);
    writeFileSync(part, "half");
    await call("chooseLibrary", lib.root); // re-pick the open one
    const now = (ctl as any).library as Library;
    expect(existsSync(part)).toBe(false);
    expect(["cho", "dang-xu-ly", "san-sang"]).toContain(now.db.get("SELECT state FROM assets WHERE id = ?", a.id)!.state);
    expect(now.db.get("SELECT state FROM assets WHERE id = ?", a.id)!.state).not.toBe("dang-xu-ly");
  });

  test("closing the library aborts asset prep and awaits it", async () => {
    await ready();
    const lib = (ctl as any).library as Library;
    const assets = await import("../core/library/assets");
    let signal: AbortSignal | undefined;
    let settled = false;
    const spy = vi.spyOn(assets, "runAssetPrep").mockImplementation(async (_l, o) => {
      signal = o.signal;
      await new Promise<void>((r) => o.signal?.addEventListener("abort", () => r()));
      await new Promise((r) => setTimeout(r, 100));
      settled = true;
    });
    try {
      ctl.scheduleAssetPrep(lib);
      await until(() => signal !== undefined);
      expect(signal!.aborted).toBe(false);
      await ctl.stopAssetPrep();
      expect(signal!.aborted).toBe(true);
      expect(settled).toBe(true);
      expect((ctl as any).assetPrep).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });
});

describe("video", () => {
  const until = async (f: () => boolean, tries = 600) => {
    for (let i = 0; i < tries && !f(); i++) await new Promise((r) => setTimeout(r, 50));
    expect(f()).toBe(true);
  };
  const queue = () => events.filter((e) => e.type === "queue").map((e) => (e as Extract<AppEvent, { type: "queue" }>).event);

  test("createVideoJob through the API runs in the queue, ends with video-done and listVideos has the row", async () => {
    await ctl.start();
    await call("chooseLibrary", join(dir, "lib"));
    await call("setAutoJob", false);
    await call("addStory", { name: "Truyện A" });
    await call("addChapters", "truyen-a", await files("1.txt", "2.txt"));
    await call("createMissingJob", "truyen-a");
    await ctl.tick();
    await until(() => queue().some((e) => e.event === "stopped"));
    while (ctl.workerRunning) await new Promise((r) => setTimeout(r, 50));
    const src = join(dir, "nen.mp4");
    await makeMedia(await getTools(), src, { seconds: 2 });
    videoPick = [src];
    const [asset] = await call("addAssets", "video");
    await until(() => events.some((e) => e.type === "assets" && e.event.event === "asset-done"));

    events.length = 0;
    const p = await call("videoPreview", "truyen-a", 1, 2);
    const mix = { ...p.mix, videos: [asset.id] };
    expect(p.ready.map((c: any) => c.position)).toEqual([1, 2]);
    expect(p.needAudio).toEqual([]);
    expect(await call("listVideos", "truyen-a")).toEqual([]);
    const heard = await call("previewMix", "r1", "truyen-a", { from: 1, to: 2, mix });
    expect(heard).toMatchObject({ position: 1 });
    expect(heard.dataUrl.startsWith("data:audio/mpeg;base64,")).toBe(true);
    const first = ctl.invoke("previewMix", ["r2", "truyen-a", { from: 1, to: 2, mix }]);
    const second = ctl.invoke("previewMix", ["r2", "truyen-a", { from: 1, to: 2, mix }]);
    expect((await first).ok).toBe(false);
    expect((await second).ok).toBe(true);
    // Reads: no "changed" (the Tạo video dialog reloads its preview on "changed", which would loop).
    expect(events.filter((e) => e.type === "changed")).toEqual([]);
    expect((await ctl.invoke("createVideoJob", ["truyen-a", { from: 1, to: 2, mix: { ...mix, voice: "a" } }])).ok).toBe(false);
    expect((await ctl.invoke("createVideoJob", ["truyen-a", 1])).ok).toBe(false);
    const { jobId } = await call("createVideoJob", "truyen-a", { from: 1, to: 2, mix });
    expect((await call("videoPreview", "truyen-a", 1, 2)).sameRangeJob).toBe(jobId);
    await ctl.tick();
    await until(() => queue().some((e) => e.event === "video-done"));
    expect(queue()).toContainEqual({ event: "video-done", jobId, file: "Chương 00001–00002.mp4" });
    while (ctl.workerRunning) await new Promise((r) => setTimeout(r, 50));

    const list = await call("listVideos", "truyen-a");
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ file: "Chương 00001–00002", fromPos: 1, toPos: 2, chapters: 2, missing: false });
    const detail = await call("jobItems", jobId, "all", 1, 50);
    expect(detail.video).toMatchObject({ file: "Chương 00001–00002", mix: { videos: [{ id: asset.id, name: "nen" }], sounds: [], voice: 100 } });
    expect((await ctl.invoke("dropVideo", [list[0].id])).ok).toBe(false); // the file is still there

    const folder = await call("openVideoFolder", "truyen-a");
    expect(opened).toEqual([join(dir, "lib", "truyen-a", "video")]);
    expect(folder).toBe(opened[0]);
    expect((await ctl.invoke("openVideoFolder", ["khong-co"])).ok).toBe(false);
  }, 120_000);
});

test("log: a user's command is recorded by name, never with its arguments; polling reads are not", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await call("addStory", { name: "Tên truyện riêng", description: "Mô tả riêng." });
  await call("overview");
  expect(logText()).toMatch(/INFO command \{"name":"addStory","ms":\d+\}/);
  expect(logText()).toMatch(/INFO library \{"state":"ready"/);
  expect(logText()).not.toContain("riêng");
  expect(logText()).not.toContain('"overview"');
});

test("log: a refused command is a warning, an unexpected failure an error with its stack", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await ctl.invoke("deleteStory", [1]);
  expect(logText()).toMatch(/WARN command-failed \{"name":"deleteStory","ms":\d+,"code":"InputError"/);
  (ctl.api as any).setAutoJob = () => {
    throw new TypeError("hỏng bất ngờ");
  };
  await ctl.invoke("setAutoJob", [true]);
  expect(logText()).toMatch(/ERROR command-failed .*"error":"TypeError","message":"hỏng bất ngờ","stack":/);
});

test("log: a call the user cancelled is not a failure", async () => {
  (ctl.api as any).generateCovers = async () => {
    throw Object.assign(new Error("Aborted"), { name: "AbortError" });
  };
  await ctl.invoke("generateCovers", []);
  expect(logText()).toContain("INFO command-cancelled");
  expect(logText()).not.toContain("command-failed");
});

test("log: a failed worker run keeps the stack the worker sent", async () => {
  ctl.deps.launchWorker = (_p, _e, onFail) => {
    onFail("worker hỏng", "Error: worker hỏng\n    at somewhere.js:1");
    return { stop: () => {}, exited: Promise.resolve() };
  };
  await call("chooseLibrary", join(dir, "lib"));
  await call("addStory", { name: "Truyện A" });
  await call("addChapters", "truyen-a", await files("1.txt"));
  await vi.waitFor(() => expect(logText()).toContain("worker-failed"), 5000);
  expect(logText()).toContain("INFO worker-start");
  expect(logText()).toMatch(/ERROR worker-failed .*"message":"worker hỏng".*somewhere\.js:1/);
});

test("openLogFolder creates and opens the log folder without a library", async () => {
  expect(await call("openLogFolder")).toBe(logDir());
  expect(opened).toEqual([logDir()]);
  expect(existsSync(logDir())).toBe(true);
  openError = "không có quyền";
  const r = await ctl.invoke("openLogFolder", []);
  expect(r.ok).toBe(false);
});

test("general settings: no library needed, and a startup entry Windows refuses is an error", async () => {
  expect(await call("generalSettings")).toEqual({ openAtLogin: null, closeToTray: true });
  await expect(call("setOpenAtLogin", true)).rejects.toThrow("Chỉ dùng được trên bản n2a đóng gói cho Windows.");
  let on = false;
  let refuse = false;
  ctl.deps.loginItem = { get: () => on, set: (v) => void (refuse || (on = v)) };
  await call("setOpenAtLogin", true);
  await call("setCloseToTray", false);
  expect(await call("generalSettings")).toEqual({ openAtLogin: true, closeToTray: false });
  refuse = true;
  await expect(call("setOpenAtLogin", false)).rejects.toThrow("Windows không cho tắt");
  expect(await call("generalSettings")).toMatchObject({ openAtLogin: true });
  await expect(call("setOpenAtLogin", "yes")).rejects.toThrow("không hợp lệ");
  await expect(call("setCloseToTray", 1)).rejects.toThrow("không hợp lệ");
});

describe("update commands", () => {
  function makeUpdating(backend: UpdateBackend | null) {
    const updates = new Updates({
      current: "0.1.0",
      backend,
      canInstall: true,
      emit: (status) => events.push({ type: "update", status }),
      beforeInstall: async () => {},
      relaunch: () => {},
      openUrl: async (url) => void openedUrls.push(url),
    });
    const c = new Controller({ ...ctl.deps, updates });
    const run = async (name: string, ...args: unknown[]) => {
      const r = await c.invoke(name, args);
      if (!r.ok) throw new Error(r.error.message);
      return r.value as any;
    };
    return { c, run };
  }
  const gate = () => {
    let open!: () => void;
    const promise = new Promise<void>((r) => (open = r));
    return { promise, open };
  };

  test("update commands work without a library and emit no \"changed\"", async () => {
    const backend: UpdateBackend = { check: async () => "0.2.0", download: async () => {}, install: () => {} };
    const { c, run } = makeUpdating(backend);
    await run("checkUpdate");
    await run("downloadUpdate");
    await vi.waitFor(async () => expect((await run("updateStatus")).state.kind).toBe("ready"));
    await run("installUpdate");
    expect(await run("updateStatus")).toEqual({ current: "0.1.0", state: { kind: "installing", version: "0.2.0" } });
    expect(events.some((e) => e.type === "changed")).toBe(false);
    await c.shutdown();
  });

  test("without an updater the status is unsupported", async () => {
    const { c, run } = makeUpdating(null);
    expect(await run("updateStatus")).toEqual({ current: "0.1.0", state: { kind: "unsupported" } });
    for (const name of ["checkUpdate", "downloadUpdate", "cancelUpdate", "installUpdate", "dismissUpdate"]) await run(name);
    await c.shutdown();
    // a controller made without `updates` at all answers the same
    expect((await call("updateStatus")).state).toEqual({ kind: "unsupported" });
    await call("checkUpdate");
  });

  test("checkUpdate reports a failure that the state does not show", async () => {
    let online = true;
    const backend: UpdateBackend = {
      check: async () => {
        if (!online) throw new Error("offline");
        return "0.2.0";
      },
      download: async () => {},
      install: () => {},
    };
    const { c, run } = makeUpdating(backend);
    await run("checkUpdate");
    online = false;
    await expect(run("checkUpdate")).rejects.toThrow("Không kiểm tra được bản mới. Kiểm tra kết nối mạng rồi thử lại.");
    expect((await run("updateStatus")).state).toMatchObject({ kind: "available", version: "0.2.0" });
    await c.shutdown();
  });

  test("downloadUpdate does not wait for the download", async () => {
    const g = gate();
    const backend: UpdateBackend = { check: async () => "0.2.0", download: () => g.promise, install: () => {} };
    const { c, run } = makeUpdating(backend);
    await run("checkUpdate");
    await run("downloadUpdate");
    expect((await run("updateStatus")).state.kind).toBe("downloading");
    g.open();
    await vi.waitFor(async () => expect((await run("updateStatus")).state.kind).toBe("ready"));
    await c.shutdown();
  });
});

test("log: screen and UI errors are recorded without a command line or a refresh, even with no library", async () => {
  events.length = 0;
  await call("logScreen", { name: "setup" });
  await call("logUiError", { kind: "error", message: "hỏng", stack: "at x.js:1" });
  expect(logText()).toContain('INFO screen {"name":"setup"}');
  expect(logText()).toMatch(/ERROR ui-error \{"screen":"setup",.*"stack":"at x\.js:1"/);
  expect(logText()).not.toContain('"logScreen"');
  expect(events).toEqual([]);
});

// ---- cleaning rules: background scan and commands ----
/** A library with `n` chapters whose scan state is cleared, closed again: the app finds them unscanned. */
async function unscannedLibrary(n: number, body = (i: number) => `Đoạn giả số ${i}. Mời xem quảng cáo giả\n`) {
  const path = join(dir, "lib");
  await call("chooseLibrary", path);
  await call("setAutoJob", false);
  await call("addStory", { name: "Truyện A" });
  const paths: string[] = [];
  for (let i = 1; i <= n; i++) {
    const p = join(dir, `s${i}.txt`);
    await writeFile(p, body(i), "utf8");
    paths.push(p);
  }
  await call("addChapters", "truyen-a", paths);
  await vi.waitFor(() => expect(ctl.requireLibrary().db.get("SELECT COUNT(*) AS n FROM chapters WHERE scan_key IS NULL")!.n).toBe(0));
  ctl.requireLibrary().db.run("UPDATE chapters SET scan_key = NULL");
  await ctl.shutdown();
  events.length = 0;
  return path;
}
const scanned = () => ctl.requireLibrary().db.get("SELECT COUNT(*) AS n FROM chapters WHERE scan_key IS NOT NULL")!.n as number;

test("opening a library scans its unscanned chapters, with one 'changed' for the pass", async () => {
  const path = await unscannedLibrary(3);
  const lib0 = openLibrary(path);
  lib0.db.run("UPDATE chapters SET scan_key = NULL");
  lib0.db.run("INSERT INTO text_rules (scope, scope_key, kind, pattern, replacement, created_at) VALUES ('truyen', (SELECT CAST(id AS TEXT) FROM stories), 'cat', 'quảng cáo giả', '', 1)");
  lib0.close();
  await ctl.tryOpen(path);
  await vi.waitFor(() => expect(scanned()).toBe(3));
  await new Promise((r) => setTimeout(r, 100));
  expect(events.filter((e) => e.type === "changed")).toHaveLength(1);
});

test("addTextRule through invoke rescans the chapters that match", async () => {
  await unscannedLibrary(2);
  await ctl.start();
  await vi.waitFor(() => expect(scanned()).toBe(2));
  await call("addTextRule", "truyen-a", { scope: "truyen", kind: "cat", pattern: "quảng cáo giả", replacement: "" });
  await vi.waitFor(() => expect(ctl.requireLibrary().db.get("SELECT COUNT(*) AS n FROM chapters WHERE rules_hash IS NOT NULL")!.n).toBe(2));
  expect(logText()).toContain("addTextRule");
  expect(logText()).not.toContain("quảng cáo giả");
});

test("cleanView is a read: no 'changed' event", async () => {
  await unscannedLibrary(1);
  await ctl.start();
  await vi.waitFor(() => expect(scanned()).toBe(1));
  events.length = 0;
  const v = await call("cleanView", "truyen-a");
  expect(v).toMatchObject({ groups: expect.any(Array), staleAudio: [] });
  expect(events.filter((e) => e.type === "changed")).toEqual([]);
});

test("textConfig and textImpact are reads; setGlobalSwitch changes and rescans; bad parameters get a Vietnamese error", async () => {
  await unscannedLibrary(2, (i) => `Đoạn ${i} chờ\n...\nxong\n`);
  await ctl.start();
  await vi.waitFor(() => expect(scanned()).toBe(2));
  events.length = 0;
  const cfg: any = await call("textConfig");
  expect(cfg.groups[0]).toMatchObject({ scope: "chung", name: "Chung", stories: 1 });
  expect(cfg.groups.some((g: any) => g.scope === "provider" && g.key === "edge")).toBe(true);
  expect(await call("textImpact", { switch: "dots" })).toBe(1);
  expect(await call("textImpact", { scope: "chung", key: "", kind: "thay", pattern: "x" })).toBe(1);
  expect(events.filter((e) => e.type === "changed")).toEqual([]);
  expect(ctl.requireLibrary().db.get("SELECT COUNT(*) AS n FROM chapters WHERE rules_hash IS NOT NULL")!.n).toBe(0);
  await call("setGlobalSwitch", "dots", false);
  expect(events.filter((e) => e.type === "changed").length).toBeGreaterThan(0);
  await vi.waitFor(() => expect(ctl.requireLibrary().db.get("SELECT COUNT(*) AS n FROM chapters WHERE rules_hash IS NOT NULL")!.n).toBe(2));
  await call("addSharedRule", { scope: "chung", key: "", kind: "thay", pattern: "x", replacement: "y" });
  expect(await call("setRuleOff", "truyen-a", { kind: "thay", pattern: "x", off: true })).toBeUndefined();
  for (const [name, args] of ([["setGlobalSwitch", ["dots", "yes"]], ["setGlobalSwitch", ["zzz", true]], ["addSharedRule", [{ scope: "truyen", kind: "thay", pattern: "a" }]], ["setRuleOff", ["truyen-a", { kind: "thay", pattern: "x" }]], ["textImpact", [null]]] as [string, unknown[]][])) {
    const r = await ctl.invoke(name as any, args);
    expect(r.ok).toBe(false);
    expect((r as any).error.message).toMatch(/[ạảãàáâấầẩẫậăắằẳẵặẹẻẽèéêếềểễệỉĩịọỏõòóôốồổỗộơớờởỡợụủũùúưứừửữựỳỵỷỹđ]|không|Thiếu/i);
  }
});

test("shutdown waits for a running text scan before it closes the library", async () => {
  await unscannedLibrary(1);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const signals: (AbortSignal | undefined)[] = [];
  scanHook.before = async (signal) => {
    signals.push(signal);
    await gate;
  };
  await ctl.start();
  await vi.waitFor(() => expect(signals).toHaveLength(1));
  const lib = ctl.requireLibrary();
  const order: string[] = [];
  const realClose = lib.close.bind(lib);
  lib.close = () => {
    order.push("close");
    realClose();
  };
  const down = ctl.shutdown();
  await new Promise((r) => setTimeout(r, 30));
  expect(signals[0]!.aborted).toBe(true);
  expect(order).toEqual([]);
  release();
  await down;
  expect(order).toEqual(["close"]);
});

test("pauses and savePauses: three fields, no changed event, TTS providers only, Vietnamese error", async () => {
  events.length = 0;
  const r = await call("pauses", "edge");
  expect(r).toEqual({ value: { sentence: 450, paragraph: 650, scene: 1200 }, default: { sentence: 450, paragraph: 650, scene: 1200 }, suggested: { sentence: 450, paragraph: 650, scene: 1200 } });
  expect(events.filter((e) => e.type === "changed").length).toBe(0);
  await expect(call("savePauses", "fake", null)).rejects.toThrow("Chỉ provider đọc giọng");
  await expect(call("savePauses", "c-nothere", null)).rejects.toThrow("Chỉ provider đọc giọng");
  await expect(call("savePauses", "edge", "x")).rejects.toThrow("Mỗi mức nghỉ phải từ 0,1 đến 3 giây.");
  await expect(call("savePauses", "edge", { sentence: 5, paragraph: 650, scene: 1200 })).rejects.toThrow("Mỗi mức nghỉ phải từ 0,1 đến 3 giây.");
  await call("savePauses", "edge", null);
  expect((await call("pauses", "edge")).value).toBeNull();
  const { id } = await call("createProvider", "tts", ttsForm());
  expect((await call("pauses", id)).default).toBeNull();
});

const D = { parallel: 2, perSecond: null, perMinute: null, perHour: null };

test("ttsLimits: Edge and TTS providers only, saved, reset and refused", async () => {
  events.length = 0;
  expect(await call("ttsLimits")).toEqual([{ provider: "edge", limit: D, isDefault: true, maxParallel: 8 }]);
  const { id } = await call("createProvider", "tts", ttsForm());
  const img = await call("createProvider", "image", imageForm());
  const all = await call("ttsLimits");
  expect(all.map((x: { provider: string }) => x.provider)).toEqual(["edge", id]);
  expect(all[1].maxParallel).toBe(32);
  events.length = 0;
  await call("ttsLimits");
  expect(events.filter((e) => e.type === "changed").length).toBe(0);
  await call("setTtsLimit", "edge", { parallel: 4, perMinute: 40 });
  expect(events.some((e) => e.type === "changed")).toBe(true);
  expect((await call("ttsLimits"))[0]).toEqual({ provider: "edge", limit: { ...D, parallel: 4, perMinute: 40 }, isDefault: false, maxParallel: 8 });
  await call("resetTtsLimit", "edge");
  expect((await call("ttsLimits"))[0].isDefault).toBe(true);
  const only = "Chỉ provider đọc giọng mới có giới hạn tốc độ.";
  await expect(call("setTtsLimit", "c-nothere", {})).rejects.toThrow(only);
  await expect(call("setTtsLimit", img.id, {})).rejects.toThrow(only);
  await expect(call("resetTtsLimit", img.id)).rejects.toThrow(only);
  for (const bad of ["x", { la: 1 }, { parallel: null }, { perMinute: "5" }]) await expect(call("setTtsLimit", "edge", bad)).rejects.toThrow("Giới hạn không hợp lệ.");
  await expect(call("setTtsLimit", "edge", { parallel: 9 })).rejects.toThrow("Số đoạn cùng lúc phải là số nguyên từ 1 đến 8.");
});

test("queueStatus limitWait follows the worker's limit-wait events", async () => {
  await libraryWithCaches();
  let emit!: (e: QueueEvent) => void;
  let exit!: () => void;
  const exited = new Promise<void>((r) => (exit = r));
  ctl.deps.launchWorker = (_p, onEvent) => {
    emit = onEvent;
    return { stop: () => exit(), exited };
  };
  ctl.requireLibrary().db.run("UPDATE settings SET queue_paused = 0");
  ctl.requireLibrary().db.run("INSERT INTO jobs(status, queue_order, kind, created_at) VALUES ('cho', 1, 'audio', 0)");
  await ctl.tick();
  await vi.waitFor(() => expect(ctl.workerRunning).toBe(true));
  expect((await call("queueStatus")).limitWait).toBeNull();
  const until = Date.now() + 60_000;
  emit({ event: "limit-wait", jobId: 1, chapterId: 1, provider: "edge", until });
  expect((await call("queueStatus")).limitWait).toEqual({ provider: "edge", until });
  emit({ event: "limit-wait", jobId: 1, chapterId: 1, provider: "edge", until: null });
  expect((await call("queueStatus")).limitWait).toBeNull();
  for (const end of [{ event: "chapter-done", jobId: 1, chapterId: 1, file: "a", durationS: 1 }, { event: "chapter-failed", jobId: 1, chapterId: 1, error: "x" }] as QueueEvent[]) {
    emit({ event: "limit-wait", jobId: 1, chapterId: 1, provider: "edge", until });
    emit(end);
    expect((await call("queueStatus")).limitWait).toBeNull();
  }
  emit({ event: "limit-wait", jobId: 1, chapterId: 1, provider: "edge", until });
  exit();
  await vi.waitFor(() => expect(ctl.workerRunning).toBe(false));
  expect((await call("queueStatus")).limitWait).toBeNull();
});

// ---- spec 2026-12-30-ai-de-xuat-quy-tac: AI proposes story rules ----

/** "Arthur" three times (first in the list) and `n - 1` other unknown words: `n` phrases in all. */
function proposalText(n: number): string {
  const L = "abcdefghijklmnopqrstuvwxyz";
  const words = Array.from({ length: n - 1 }, (_, i) => `zq${L[Math.floor(i / 26)]}${L[i % 26]}`);
  return ["Arthur đi.", "Arthur về.", "Arthur ngủ.", ...words.map((w) => `Hắn thấy ${w}.`)].join("\n") + "\n";
}

async function proposalStory(n = 61) {
  await call("setAutoJob", false);
  await call("addStory", { name: "Truyện" });
  const p = join(dir, `p${Math.random()}.txt`);
  await writeFile(p, proposalText(n), "utf8");
  await call("addChapters", "truyen", [p]);
}

/** The library's text provider from now on (the next calls of the current library). */
const setText = (complete: (prompt: string, o: { signal?: AbortSignal }) => Promise<string>) => {
  (ctl.library as any).opts.textProvider = () => ({ complete });
};

test("proposals: prepare and the view emit no 'changed', each call does; 61 phrases are 2 calls", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await proposalStory();
  events.length = 0;
  expect(await call("textProposals", "truyen")).toEqual({ pending: [], kept: 0, dismissed: 0, provider: null, providerIssue: "none" });
  expect(await call("prepareProposals", "truyen", "p1")).toEqual({ phrases: 61, calls: 2, remaining: 0 });
  expect(events.filter((e) => e.type === "changed")).toEqual([]);
  const one = await call("proposeNext", "truyen", "p1");
  expect(one).toMatchObject({ callsLeft: 1 });
  expect(one.proposed + one.kept).toBe(60);
  expect(events.filter((e) => e.type === "changed").length).toBe(1);
  const two = await call("proposeNext", "truyen", "p1");
  expect(two).toMatchObject({ callsLeft: 0 });
  expect(two.proposed + two.kept).toBe(1);
  await expect(call("proposeNext", "truyen", "p1")).rejects.toThrow("Hãy tìm đề xuất lại.");
  const view = await call("textProposals", "truyen");
  const arthur = view.pending.find((p: any) => p.phrase === "Arthur");
  expect(arthur).toMatchObject({ action: "doc", value: "đọc giả" });
  // nothing left to look at
  expect(await call("prepareProposals", "truyen", "p2")).toEqual({ phrases: 0, calls: 0, remaining: 0 });
});

test("proposals: add, dismiss and reset; arguments are checked", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await proposalStory(3);
  await call("prepareProposals", "truyen", "p1");
  await call("proposeNext", "truyen", "p1");
  const pending = (await call("textProposals", "truyen")).pending;
  expect(pending.length).toBe(3);
  const [a, b] = pending;
  expect(await call("addProposals", "truyen", [{ key: a.key, value: "A-thơ" }])).toEqual({ added: 1, failed: null });
  expect(await call("addProposals", "truyen", [{ key: "khong-co", value: "x" }])).toEqual({ added: 0, failed: { key: "khong-co", message: "Đề xuất này không còn." } });
  expect(await call("dismissProposals", "truyen", [b.key])).toBeNull();
  const view = await call("textProposals", "truyen");
  expect(view.pending.length).toBe(1);
  expect(view.dismissed).toBe(1);
  expect(await call("resetProposals", "truyen")).toBeNull();
  expect((await call("textProposals", "truyen")).dismissed).toBe(0);
  await expect(call("addProposals", "truyen", "x")).rejects.toThrow("không hợp lệ");
  await expect(call("addProposals", "truyen", [{ key: 1, value: "x" }])).rejects.toThrow("không hợp lệ");
  await expect(call("addProposals", "truyen", [null])).rejects.toThrow("không hợp lệ");
  await expect(call("dismissProposals", "truyen", [1])).rejects.toThrow("không hợp lệ");
  await expect(call("textProposals", 1)).rejects.toThrow("không hợp lệ");
  await expect(call("prepareProposals", "truyen", 1)).rejects.toThrow("không hợp lệ");
});

test("proposals: cancelAi during a call is 'Đã huỷ.' and nothing of that call is saved", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await proposalStory(3);
  await call("prepareProposals", "truyen", "p1");
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  let calls = 0;
  setText(async () => (calls++, await gate, JSON.stringify({ items: [{ n: 1, y: "doc", v: "A-thơ", chac: true }] })));
  const p = ctl.invoke("proposeNext", ["truyen", "p1"]);
  try {
    await vi.waitFor(() => expect(calls).toBe(1), { timeout: 5000 });
    await call("cancelAi", "p1");
  } finally {
    open();
  }
  expect(await p).toEqual({ ok: false, error: { code: "ProcessingError", message: "Đã huỷ." } });
  expect(await call("textProposals", "truyen")).toMatchObject({ pending: [], kept: 0, dismissed: 0 });
});

test("proposals: prepared in library A, then B with the same slug is opened: proposeNext refuses, B gets no rows", async () => {
  await call("chooseLibrary", join(dir, "a"));
  await proposalStory(3);
  expect((await call("prepareProposals", "truyen", "p1")).phrases).toBe(3);
  await call("chooseLibrary", join(dir, "b"));
  await proposalStory(3);
  await expect(call("proposeNext", "truyen", "p1")).rejects.toThrow("Hãy tìm đề xuất lại.");
  expect(ctl.requireLibrary().db.all("SELECT * FROM text_proposals")).toEqual([]);
  // back to A (a new library object): it must be prepared again too
  await call("chooseLibrary", join(dir, "a"));
  await expect(call("proposeNext", "truyen", "p1")).rejects.toThrow("Hãy tìm đề xuất lại.");
});

test("proposals: the provider label is the chosen text provider, 'Giả' under N2A_PROVIDER=fake, null when none", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await call("addStory", { name: "Truyện" });
  expect(await call("textProposals", "truyen")).toMatchObject({ provider: null, providerIssue: "none" });
  const t = (await call("createProvider", "text", textForm())).id;
  expect((await call("textProposals", "truyen")).provider).toBe("Gateway chat");
  // two text providers and none chosen: no provider in use
  await call("createProvider", "text", textForm({ label: "Khác" }));
  expect(await call("textProposals", "truyen")).toMatchObject({ provider: null, providerIssue: "many" });
  await call("setAiChoice", "summaryText", t);
  expect(await call("textProposals", "truyen")).toMatchObject({ provider: "Gateway chat", providerIssue: null });
  ctl.env.N2A_PROVIDER = "fake";
  expect(await call("textProposals", "truyen")).toMatchObject({ provider: "Giả", providerIssue: null });
});

test("proposals: the operation log after a full round, a bad answer included, holds no phrase", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await proposalStory();
  let n = 0;
  setText(async (prompt) => {
    n++;
    if (n === 1) return "Arthur: không phải JSON. Arthur Arthur";
    return new FakeTextProvider().complete(prompt);
  });
  expect((await call("prepareProposals", "truyen", "p1")).calls).toBe(2);
  await expect(call("proposeNext", "truyen", "p1")).rejects.toThrow();
  expect(await call("proposeNext", "truyen", "p1")).toMatchObject({ callsLeft: 0 });
  // the failed batch is looked at again next time
  expect((await call("prepareProposals", "truyen", "p2")).phrases).toBe(60);
  await call("proposeNext", "truyen", "p2");
  const pending = (await call("textProposals", "truyen")).pending;
  const arthur = pending.find((p: any) => p.phrase === "Arthur");
  expect(arthur).toBeTruthy();
  await call("addProposals", "truyen", [{ key: arthur.key, value: "A-thơ" }]);
  await call("dismissProposals", "truyen", pending.filter((p: any) => p !== arthur).map((p: any) => p.key));
  await call("resetProposals", "truyen");
  const log = logText();
  expect(log).toContain("proposeNext");
  expect(log).toContain("prepareProposals");
  expect(log).not.toContain("Arthur");
  expect(log).not.toContain("A-thơ");
});
