import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type Library, openLibrary, readConfiguredLibrary, runQueue } from "../core/library/index";
import { FONT, getTools, chapterText } from "../core/library/test-helpers";
import { PermanentProviderError, type ProviderSettings, type TTSProvider } from "../core/providers/base";
import { readProviderSettings } from "../core/providers/config";
import { FakeProvider } from "../core/providers/fake";
import { FakeImageProvider, FakeTextProvider, solidPng } from "../core/ai/index";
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
/** What the app asked the provider factory for, and the provider it got back (tests swap `makeProvider`). */
let created: { name: string; draft: ProviderSettings | undefined }[];
let fake: FakeProvider;
let makeProvider: () => TTSProvider;
const cfgEnv = () => ({ N2A_CONFIG_DIR: join(dir, "cfg") });
let imageGate: Promise<void> = Promise.resolve();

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
  created = [];
  fake = new FakeProvider();
  makeProvider = () => fake;
  imageGate = Promise.resolve();
  ctl = new Controller({
    env: cfgEnv(),
    providers: {
      create: (name, draft) => {
        created.push({ name, draft });
        return makeProvider();
      },
    },
    libraryOptions: () => ({
      tools: getTools,
      fontPath: FONT,
      voiceProvider: () => new FakeProvider(),
      textProvider: () => new FakeTextProvider(),
      // a test may hold the image call open with `imageGate`
      imageProvider: () => new FakeImageProvider({ images: async (n) => (await imageGate, Array.from({ length: n }, () => solidPng(16, 9))) }),
    }),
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

test("cancelAi stops a cover call that is still running", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  let open!: () => void;
  imageGate = new Promise((r) => (open = r));
  const p = ctl.invoke("generateCovers", [{ prompt: "p", count: 1 }, "r2"]);
  await new Promise((r) => setTimeout(r, 20));
  await call("cancelAi", "r2");
  open();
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

// ---- providers (spec 5: Cài đặt › Provider) ----

test("saving a provider with the secret box left blank keeps the old key (review focus 5)", async () => {
  await call("saveProvider", "google", { apiKey: "k" });
  expect(readProviderSettings("google", cfgEnv())).toEqual({ apiKey: "k" });
  await call("saveProvider", "google", { apiKey: "" });
  expect(readProviderSettings("google", cfgEnv())).toEqual({ apiKey: "k" });
  await call("saveProvider", "google", { apiKey: " k2 " });
  expect(readProviderSettings("google", cfgEnv())).toEqual({ apiKey: "k2" });
});

test("providers() lists the four providers; secret values never leave, plain ones do", async () => {
  await call("saveProvider", "google", { apiKey: "k" });
  await call("saveProvider", "azure", { key: "az", region: "eastus" });
  const list = await call("providers");
  expect(list.map((p: any) => p.name)).toEqual(["edge", "azure", "google", "openai"]);
  const by = Object.fromEntries(list.map((p: any) => [p.name, p]));
  expect(by.edge).toMatchObject({ label: "Edge", free: true, removable: false, fields: [], configured: true, values: {} });
  expect(by.google).toMatchObject({ label: "Google Cloud TTS", configured: true, values: { apiKey: "" } });
  expect(by.azure).toMatchObject({ configured: true, values: { key: "", region: "eastus" } });
  expect(by.openai).toMatchObject({ configured: false, values: { apiKey: "" } });
  expect(JSON.stringify(list)).not.toContain('"az"');
});

test("saveProvider refuses Edge, an incomplete form and an unknown provider", async () => {
  expect((await ctl.invoke("saveProvider", ["edge", {}]))).toMatchObject({ ok: false, error: { message: "Edge không cần cấu hình." } });
  const missing = await ctl.invoke("saveProvider", ["azure", { key: "k", region: "" }]);
  expect(missing).toMatchObject({ ok: false, error: { code: "InputError" } });
  expect(readProviderSettings("azure", cfgEnv())).toBeNull();
  expect((await ctl.invoke("saveProvider", ["nope", { apiKey: "k" }])).ok).toBe(false);
});

test("testProvider tries the draft merged with the saved key, and returns the Vietnamese voices", async () => {
  await call("saveProvider", "google", { apiKey: "saved" });
  const r = await call("testProvider", "google", { apiKey: "" });
  expect(r.voices.map((v: any) => v.id)).toEqual(["fake-vi"]);
  const typed = await call("testProvider", "google", { apiKey: "typed" });
  expect(typed.voices).toHaveLength(1);
  expect(created).toEqual([
    { name: "google", draft: { apiKey: "saved" } },
    { name: "google", draft: { apiKey: "typed" } },
  ]);
  expect(readProviderSettings("google", cfgEnv())).toEqual({ apiKey: "saved" }); // testing saves nothing
});

test("testProvider shows the provider's own Vietnamese reason", async () => {
  makeProvider = () => ({
    name: "google",
    maxChunkChars: 1,
    synthesize: () => Promise.reject(new Error("unused")),
    listVoices: () => Promise.reject(new PermanentProviderError("Google Cloud TTS: key không hợp lệ hoặc không có quyền (HTTP 403)")),
  });
  expect(await ctl.invoke("testProvider", ["google", { apiKey: "bad" }])).toMatchObject({
    ok: false,
    error: { message: "Google Cloud TTS: key không hợp lệ hoặc không có quyền (HTTP 403)" },
  });
});

test("providerVoices lists the Vietnamese voices of the saved provider", async () => {
  const voices = await call("providerVoices", "google");
  expect(voices.map((v: any) => v.id)).toEqual(["fake-vi"]);
  expect(created).toEqual([{ name: "google", draft: undefined }]);
});

test("previewVoice returns audio as a data URL, from the fixed sentence, without the cache", async () => {
  const r = await call("previewVoice", "google", "fake-vi");
  expect(r.dataUrl.startsWith("data:audio/wav;base64,")).toBe(true);
  expect(fake.calls).toEqual(["Xin chào, đây là giọng đọc thử của n2a."]);
  await call("saveProvider", "google", { apiKey: "saved" });
  await call("previewVoice", "google", "fake-vi", { apiKey: "" });
  expect(created.at(-1)).toEqual({ name: "google", draft: { apiKey: "saved" } });
  makeProvider = () => Object.assign(new FakeProvider(), { synthesize: async () => ({ data: new Uint8Array([1, 2]), format: "mp3" as const, sampleRate: null }) });
  expect((await call("previewVoice", "google", "x")).dataUrl).toBe("data:audio/mpeg;base64,AQI=");
});

test("choosing a library keeps the keys, and saving a key keeps the library (review focus 1)", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await call("saveProvider", "google", { apiKey: "k" });
  expect(readConfiguredLibrary(cfgEnv())).toBe(join(dir, "lib"));
  await call("chooseLibrary", join(dir, "lib2"));
  expect(readProviderSettings("google", cfgEnv())).toEqual({ apiKey: "k" });
  expect(readConfiguredLibrary(cfgEnv())).toBe(join(dir, "lib2"));
});

test("removeProvider refuses Edge", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  expect(await ctl.invoke("removeProvider", ["edge"])).toMatchObject({ ok: false, error: { message: "Không xóa được Edge." } });
});

test("removeProvider moves the stories that pin it to the default, then drops the key", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await call("saveProvider", "google", { apiKey: "k" });
  await call("addStory", { name: "Truyện A", provider: "google", voice: "fake-vi" });
  await call("addStory", { name: "Truyện B" });
  const pre = await call("previewRemoveProvider", "google");
  expect(pre).toEqual({ blockedByDefault: false, inConfig: true, stories: [{ slug: "truyen-a", name: "Truyện A", voice: "fake-vi", affectedChapters: 0 }] });
  expect(await call("removeProvider", "google")).toEqual({ moved: 1 });
  expect(await call("story", "truyen-a")).toMatchObject({ provider: null, voice: null, effectiveProvider: "edge" });
  expect(readProviderSettings("google", cfgEnv())).toBeNull();
  expect((await call("previewRemoveProvider", "google")).inConfig).toBe(false);
});

test("removeProvider is blocked while the default voice uses it, and keeps the key", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await call("saveProvider", "google", { apiKey: "k" });
  await call("setDefaults", { provider: "google", voice: "fake-vi" });
  expect((await call("previewRemoveProvider", "google")).blockedByDefault).toBe(true);
  expect(await ctl.invoke("removeProvider", ["google"])).toMatchObject({
    ok: false,
    error: { message: "Hãy chọn giọng mặc định thuộc provider khác trước khi xóa." },
  });
  expect(readProviderSettings("google", cfgEnv())).toEqual({ apiKey: "k" });
});

test("when the key cannot be removed, the stories stay moved and the error says so", async () => {
  await call("chooseLibrary", join(dir, "lib"));
  await call("saveProvider", "google", { apiKey: "k" });
  await call("addStory", { name: "Truyện A", provider: "google", voice: "fake-vi" });
  // a folder where config.json should be: reading it gives nothing, and the final rename onto it fails
  await rm(join(dir, "cfg", "config.json"));
  await mkdir(join(dir, "cfg", "config.json"));
  const r = await ctl.invoke("removeProvider", ["google"]);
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

  const save = await ctl.invoke("saveProvider", ["google", { apiKey: "new" }]);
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
