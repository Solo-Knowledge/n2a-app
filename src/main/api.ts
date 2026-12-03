// The calls the renderer may make. Each one validates its input, calls one operation of core/library
// and returns plain data; errors with a code become Vietnamese messages in Controller.invoke.
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, join } from "node:path";
import { coverPrompt } from "../core/ai/index";
import { InputError, ProcessingError } from "../core/library/index";
import {
  ProviderError,
  ProviderNotConfigured,
  providerMeta,
  providerMetas,
  type ProviderSettings,
  synthesisSettings,
  UnknownProviderError,
} from "../core/providers/base";
import { readProviderSettings, writeProviderSettings } from "../core/providers/config";
import { testProvider as probeProvider } from "../core/providers/index";
import { UserConfigError } from "../core/user-config";
import type { Controller } from "./controller";

/** The sentence every voice sample reads. */
export const PREVIEW_TEXT = "Xin chào, đây là giọng đọc thử của n2a.";

const collator = new Intl.Collator("vi", { numeric: true, sensitivity: "base" });
const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif" };

const str = (v: unknown, what: string): string => {
  if (typeof v !== "string") throw new InputError(`${what} không hợp lệ.`);
  return v;
};
const int = (v: unknown, what: string): number => {
  if (typeof v !== "number" || !Number.isInteger(v)) throw new InputError(`${what} không hợp lệ.`);
  return v;
};
const ints = (v: unknown, what: string): number[] => {
  if (!Array.isArray(v)) throw new InputError(`${what} không hợp lệ.`);
  return v.map((x) => int(x, what));
};
const optStr = (v: unknown) => (typeof v === "string" && v !== "" ? v : undefined);
const optRate = (v: unknown) => (typeof v === "number" ? v : undefined);

/** A provider that is unknown or has no key is the user's to fix (InputError); any other provider error, or a config file n2a will not overwrite, keeps its Vietnamese reason. */
async function providerCall<T>(fn: () => Promise<T> | T): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ProviderNotConfigured || e instanceof UnknownProviderError) throw new InputError(e.message);
    if (e instanceof ProviderError || e instanceof UserConfigError) throw new ProcessingError(e.message);
    throw e;
  }
}

/** Text from the editor goes through a temp file so the library reads it like any other input. */
async function withTempText<T>(text: string, fn: (path: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "n2a-edit-"));
  const file = join(dir, "chuong.txt");
  try {
    await writeFile(file, text, "utf8");
    return await fn(file);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export function makeApi(c: Controller) {
  const lib = () => c.requireLibrary();

  /** Long AI calls, by the id the renderer chose, so `cancelAi(id)` can stop them. */
  const aborts = new Map<string, AbortController>();
  const withAbort = async <T>(requestId: unknown, fn: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const id = str(requestId, "Yêu cầu");
    const ac = new AbortController();
    aborts.get(id)?.abort();
    aborts.set(id, ac);
    try {
      return await fn(ac.signal);
    } finally {
      if (aborts.get(id) === ac) aborts.delete(id);
    }
  };

  /**
   * What the form holds, completed with what is saved: a secret box left blank keeps the saved value
   * (the screen never receives it, so blank cannot mean "erase"). Values are trimmed.
   */
  const mergeDraft = (name: string, draft: unknown): ProviderSettings => {
    const saved = readProviderSettings(name, c.env) ?? {};
    const typed = draft !== null && typeof draft === "object" ? (draft as Record<string, unknown>) : {};
    const out: ProviderSettings = {};
    for (const f of providerMeta(name).fields) {
      const v = typeof typed[f.id] === "string" ? (typed[f.id] as string).trim() : "";
      out[f.id] = f.secret && v === "" ? (saved[f.id] ?? "") : v;
    }
    return out;
  };
  const AUDIO_MIME = { mp3: "audio/mpeg", wav: "audio/wav" } as const;
  return {
    // ---- which library ----
    appState: () => c.state,
    retryOpen: () => c.retryOpen(),
    chooseLibrary: (path: unknown) => c.chooseLibrary(str(path, "Đường dẫn")),
    pickLibraryFolder: () => c.deps.dialogs.pickFolder(),
    pickTextFiles: () => c.deps.dialogs.pickTextFiles(),
    pickImage: () => c.deps.dialogs.pickImage(),

    // ---- library & stories ----
    async overview() {
      const l = lib();
      const stories = await l.listStories();
      const withThumb = [];
      for (const s of stories) {
        const info = await l.showStory(s.slug);
        let rev = 0;
        try {
          const st = await stat(join(l.storyDir(s.slug), info.thumbnail));
          rev = st.mtimeMs + st.size;
        } catch {
          // missing file: no thumbnail
        }
        withThumb.push({ ...s, thumbnailRev: rev, effectiveProvider: info.effectiveProvider, effectiveVoice: info.effectiveVoice, effectiveRate: info.effectiveRate });
      }
      return { stories: withThumb, defaults: l.getDefaults() };
    },
    async thumbnail(slug: unknown) {
      const l = lib();
      const info = await l.showStory(str(slug, "Truyện"));
      const file = join(l.storyDir(info.slug), info.thumbnail);
      try {
        return `data:${MIME[extname(file).toLowerCase()] ?? "image/png"};base64,${(await readFile(file)).toString("base64")}`;
      } catch {
        return null;
      }
    },
    async story(slug: unknown) {
      const l = lib();
      const v = await l.storyView(str(slug, "Truyện"));
      const st = await stat(join(l.storyDir(v.slug), v.thumbnail)).catch(() => null);
      return { ...v, thumbnailRev: st ? st.mtimeMs + st.size : 0 };
    },
    addStory(form: any) {
      return lib().addStory({
        name: str(form?.name, "Tên truyện"),
        slug: optStr(form?.slug),
        sourceUrl: optStr(form?.sourceUrl),
        thumbnail: optStr(form?.thumbnail),
        background: optStr(form?.background),
        provider: optStr(form?.provider),
        voice: optStr(form?.voice),
        rate: optRate(form?.rate),
        description: typeof form?.description === "string" ? form.description : undefined,
      });
    },
    setStory(slug: unknown, p: any) {
      return lib().setStory(str(slug, "Truyện"), {
        name: optStr(p?.name),
        sourceUrl: typeof p?.sourceUrl === "string" ? p.sourceUrl : undefined,
        thumbnail: optStr(p?.thumbnail),
        background: optStr(p?.background),
        backgroundFromThumbnail: p?.backgroundFromThumbnail === true ? true : undefined,
        provider: p?.provider === null ? null : optStr(p?.provider),
        voice: p?.voice === null ? null : optStr(p?.voice),
        rate: p?.rate === null ? null : optRate(p?.rate),
        // "" must get through: it clears the description.
        description: typeof p?.description === "string" ? p.description : undefined,
      });
    },
    previewStory(slug: unknown, p: any) {
      return lib().previewStory(str(slug, "Truyện"), {
        provider: p?.provider === null ? null : optStr(p?.provider),
        voice: p?.voice === null ? null : optStr(p?.voice),
        rate: p?.rate === null ? null : optRate(p?.rate),
        background: p?.background === true,
      });
    },
    deleteStory: (slug: unknown) => lib().deleteStory(str(slug, "Truyện")),

    // ---- AI: description and cover (nothing saved here; picking a cover goes through setStory) ----
    summarizeStory: (slug: unknown, requestId: unknown) =>
      withAbort(requestId, (signal) => lib().summarizeStory(str(slug, "Truyện"), { signal })),
    coverPrompt: (p: any) =>
      coverPrompt({ name: str(p?.name, "Tên truyện"), description: optStr(p?.description), style: optStr(p?.style) }),
    /** Each image as its temp path (for setStory) and a data URL (the renderer's CSP only allows data: images). */
    generateCovers: (p: any, requestId: unknown) =>
      withAbort(requestId, async (signal) => {
        const count = p?.count === undefined ? undefined : int(p.count, "Số ảnh");
        const { files } = await lib().generateCovers({ prompt: str(p?.prompt, "Yêu cầu gửi cho AI"), count, signal });
        const images = [];
        for (const path of files) {
          images.push({ path, dataUrl: `data:${MIME[extname(path).toLowerCase()] ?? "image/png"};base64,${(await readFile(path)).toString("base64")}` });
        }
        return { images };
      }),
    /** Aborts a running summarizeStory / generateCovers. An unknown id (already finished) is ignored. */
    cancelAi: (requestId: unknown) => {
      aborts.get(str(requestId, "Yêu cầu"))?.abort();
      return null;
    },
    discardCovers: (paths: unknown) => {
      if (!Array.isArray(paths)) throw new InputError("Danh sách ảnh không hợp lệ.");
      return lib().discardCovers(paths.map((x) => str(x, "Ảnh")));
    },

    // ---- chapters ----
    /** Files are added in natural filename order; one that cannot be read is reported and the rest still go in. */
    async addChapters(slug: unknown, paths: unknown) {
      const l = lib();
      const s = str(slug, "Truyện");
      if (!Array.isArray(paths)) throw new InputError("Danh sách file không hợp lệ.");
      const sorted = paths.map((p) => str(p, "File")).sort((a, b) => collator.compare(basename(a), basename(b)));
      const added: { id: number; file: string; action: string; jobId: number | null }[] = [];
      const rejected: { file: string; error: string }[] = [];
      for (const p of sorted) {
        try {
          const r = await l.addChapter(s, { input: p });
          added.push({ id: r.id, file: basename(p), action: r.action, jobId: r.jobId });
        } catch (e) {
          if (!(e instanceof InputError)) throw e;
          rejected.push({ file: basename(p), error: e.message });
        }
      }
      return { added, rejected };
    },
    async chapterText(id: unknown) {
      const ch = await lib().showChapter(int(id, "Chương"), true);
      return { title: ch.title, text: ch.text };
    },
    updateChapterText: (id: unknown, text: unknown) => {
      const t = str(text, "Nội dung");
      return withTempText(t, (file) => lib().updateChapter(int(id, "Chương"), file));
    },
    updateChapterFile: (id: unknown, path: unknown) => lib().updateChapter(int(id, "Chương"), str(path, "File")),
    setChapterTitle: (id: unknown, title: unknown) => lib().setChapter(int(id, "Chương"), { title: str(title, "Tiêu đề") }),
    moveChapter: (id: unknown, to: unknown) => lib().moveChapter(int(id, "Chương"), int(to, "Vị trí")),
    deleteChapter: (id: unknown) => lib().deleteChapter(int(id, "Chương")),

    /** Opens the story's out/ folder (created if missing) in the system file manager; returns its path. */
    async openStoryFolder(slug: unknown) {
      const dir = await lib().ensureOutDir(str(slug, "Truyện"));
      const err = await c.deps.dialogs.openFolder(dir);
      if (err) throw new ProcessingError(`Không mở được thư mục: ${err}`);
      return dir;
    },

    // ---- jobs ----
    createJob: (story: unknown, chapters: unknown) => lib().createJob({ story: str(story, "Truyện"), chapters: ints(chapters, "Chương") }),
    createMissingJob: (story: unknown) => lib().createJob({ story: optStr(story), missing: true }),
    jobs: () => lib().listJobs(),
    job: (id: unknown) => lib().getJob(int(id, "Job")),
    retryJob: (id: unknown) => lib().retryJob(int(id, "Job")),
    retryChapter: (id: unknown, chapterId: unknown) => lib().retryJob(int(id, "Job"), int(chapterId, "Chương")),
    retryFailed: (id: unknown) => lib().retryFailed(int(id, "Job")),
    topJob: (id: unknown) => lib().topJob(int(id, "Job")),
    cancelJob: (id: unknown) => lib().cancelJob(int(id, "Job")),
    deleteJob: (id: unknown) => lib().deleteJob(int(id, "Job")),

    // ---- queue ----
    queueStatus() {
      const l = lib();
      const q = l.queueInfo();
      let current: { jobId: number; story: string; chapter: string; done: number; total: number } | null = null;
      const running = l.listJobs().find((j) => j.status === "dang-chay");
      if (running) {
        const item = l.getJob(running.id).items.find((i) => i.status === "dang-lam");
        if (item) {
          current = { jobId: running.id, story: item.story ?? "", chapter: item.title ?? "", done: item.progress?.done ?? 0, total: item.progress?.total ?? 0 };
        }
      }
      return {
        paused: q.paused,
        pauseReason: q.pauseReason,
        pendingJobs: q.pendingJobs,
        runner: q.worker && Date.now() - q.worker.heartbeat < 30_000 ? { name: q.worker.name, since: q.worker.since } : null,
        current,
      };
    },
    pauseQueue: () => c.pause(),
    resumeQueue: () => c.resume(),

    // ---- settings ----
    settings: () => lib().getDefaults(),
    setDefaults: (p: any) =>
      lib().setDefaults({
        provider: optStr(p?.provider),
        voice: optStr(p?.voice),
        rate: optRate(p?.rate),
        keep: Array.isArray(p?.keep) ? p.keep.map((s: unknown) => str(s, "Truyện")) : undefined,
      }),
    /** What saving a new speed would put out of date (the voice has its own box: previewDefaultVoice). */
    previewDefaults: (p: any) => lib().previewDefaults({ rate: optRate(p?.rate) }),
    previewDefaultVoice: (p: any) => lib().previewDefaultVoice({ provider: str(p?.provider, "Provider"), voice: str(p?.voice, "Giọng") }),

    // ---- providers (config.json) ----
    providers() {
      return providerMetas().map((m) => {
        const saved = readProviderSettings(m.name, c.env) ?? {};
        const values: Record<string, string> = {};
        // A secret is never sent to the screen: `configured` says whether one is saved.
        for (const f of m.fields) values[f.id] = f.secret ? "" : (saved[f.id] ?? "");
        const { name, label, free, removable, fields } = m;
        return { name, label, free, removable, fields, configured: m.fields.every((f) => (saved[f.id] ?? "").trim() !== ""), values };
      });
    },
    /** Tries the form as typed (merged with the saved key), without saving it. */
    testProvider: (name: unknown, draft: unknown) =>
      providerCall(async () => {
        const n = str(name, "Provider");
        const p = c.createProvider(n, mergeDraft(n, draft));
        await probeProvider(p);
        return { voices: await p.listVoices("vi") };
      }),
    providerVoices: (name: unknown) => providerCall(() => c.createProvider(str(name, "Provider")).listVoices("vi")),
    /** A sample of one voice as a data URL; `draft` tries a key that is not saved yet. No chunk cache. */
    previewVoice: (name: unknown, voice: unknown, draft?: unknown) =>
      providerCall(async () => {
        const n = str(name, "Provider");
        const p = c.createProvider(n, draft === undefined || draft === null ? undefined : mergeDraft(n, draft));
        const chunk = await p.synthesize(PREVIEW_TEXT, synthesisSettings(str(voice, "Giọng")));
        return { dataUrl: `data:${AUDIO_MIME[chunk.format]};base64,${Buffer.from(chunk.data).toString("base64")}` };
      }),
    saveProvider: (name: unknown, draft: unknown) =>
      providerCall(async () => {
        const n = str(name, "Provider");
        const meta = providerMeta(n);
        if (meta.fields.length === 0) throw new InputError(`${meta.label} không cần cấu hình.`);
        const cfg = mergeDraft(n, draft);
        const blank = meta.fields.find((f) => cfg[f.id] === "");
        if (blank) throw new InputError(`Chưa nhập ${blank.label}.`);
        await writeProviderSettings(n, cfg, c.env);
        return null;
      }),
    previewRemoveProvider: (name: unknown) =>
      providerCall(() => {
        const n = str(name, "Provider");
        return { ...lib().previewRemoveProvider(n), inConfig: readProviderSettings(n, c.env) !== null };
      }),
    /** Stories first (one transaction), then the key; if the key cannot be erased the stories stay moved. */
    removeProvider: (name: unknown) =>
      providerCall(async () => {
        const n = str(name, "Provider");
        if (!providerMeta(n).removable) throw new InputError(`Không xóa được ${providerMeta(n).label}.`);
        const { moved } = lib().moveStoriesToDefault(n);
        try {
          await writeProviderSettings(n, null, c.env);
        } catch (e) {
          throw new ProcessingError(`Đã chuyển các truyện về giọng mặc định nhưng chưa xóa được provider: ${(e as Error).message}`);
        }
        return { moved };
      }),
    setAutoJob: (on: unknown) => lib().setSettings({ autoJob: on === true }),
    cacheInfo: () => lib().cacheInfo(),
    cleanCache: () => lib().cleanCache(),
  };
}

export type Api = ReturnType<typeof makeApi>;
