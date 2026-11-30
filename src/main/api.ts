// The calls the renderer may make. Each one validates its input, calls one operation of core/library
// and returns plain data; errors with a code become Vietnamese messages in Controller.invoke.
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, join } from "node:path";
import { InputError } from "../core/library/index";
import type { Controller } from "./controller";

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
        withThumb.push({ ...s, thumbnailRev: rev, effectiveVoice: info.effectiveVoice, effectiveRate: info.effectiveRate });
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
        voice: optStr(form?.voice),
        rate: optRate(form?.rate),
      });
    },
    setStory(slug: unknown, p: any) {
      return lib().setStory(str(slug, "Truyện"), {
        name: optStr(p?.name),
        sourceUrl: typeof p?.sourceUrl === "string" ? p.sourceUrl : undefined,
        thumbnail: optStr(p?.thumbnail),
        background: optStr(p?.background),
        backgroundFromThumbnail: p?.backgroundFromThumbnail === true ? true : undefined,
        voice: p?.voice === null ? null : optStr(p?.voice),
        rate: p?.rate === null ? null : optRate(p?.rate),
      });
    },
    previewStory(slug: unknown, p: any) {
      return lib().previewStory(str(slug, "Truyện"), {
        voice: p?.voice === null ? null : optStr(p?.voice),
        rate: p?.rate === null ? null : optRate(p?.rate),
        background: p?.background === true,
      });
    },
    deleteStory: (slug: unknown) => lib().deleteStory(str(slug, "Truyện")),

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

    // ---- player (spec 3b) ----
    playInfo: (id: unknown) => lib().playInfo(int(id, "Chương")),
    adjacentChapter: (id: unknown, dir: unknown, seconds: unknown) =>
      lib().adjacentChapter(int(id, "Chương"), dir === "prev" ? "prev" : "next", typeof seconds === "number" ? seconds : 0),
    resume: (slug: unknown) => lib().resumeFor(str(slug, "Truyện")),
    savePosition(id: unknown, seconds: unknown) {
      if (typeof seconds !== "number") throw new InputError("Vị trí nghe không hợp lệ.");
      const saved = lib().savePosition(int(id, "Chương"), seconds);
      c.positionSaved();
      return saved;
    },

    /** The player answers a "flush" event with this when it has nothing to save. */
    playerIdle() {
      c.positionSaved();
      return true;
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
    setDefaults: (p: any) => lib().setDefaults({ voice: optStr(p?.voice), rate: optRate(p?.rate) }),
    previewDefaults: (p: any) => lib().previewDefaults({ voice: optStr(p?.voice), rate: optRate(p?.rate) }),
    setAutoJob: (on: unknown) => lib().setSettings({ autoJob: on === true }),
    cacheInfo: () => lib().cacheInfo(),
    cleanCache: () => lib().cleanCache(),
  };
}

export type Api = ReturnType<typeof makeApi>;
