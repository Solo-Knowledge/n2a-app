// CLI shell for the library commands (spec 3.9). No business rules here: parse arguments, call one
// operation of core/library, print its result (JSON = the result object itself), map errors to exit codes.
import { copyFile, mkdir, readFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { coverPrompt, getImageProvider, getTextProvider } from "../core/ai/index";
import { parseArgs, type ParseArgsConfig } from "node:util";
import { type FfmpegTools, FFmpegMissing, resolveFfmpeg } from "../core/media/ffmpeg";
import {
  EXIT_CODES,
  errorCode,
  InputError,
  type Library,
  type LibraryOptions,
  openLibrary,
  type QueueEvent,
  registerLibrary,
  resolveLibraryPath,
  runQueue,
} from "../core/library/index";
import { ProviderNotConfigured, type TTSProvider, UnknownProviderError } from "../core/providers/base";
import { getProvider } from "../core/providers/index";
import { UsageError } from "./usage";

export type Io = { out(s: string): void; err(s: string): void };
export type LibraryRunOptions = {
  cwd?: string;
  signal?: AbortSignal;
  tools?: () => Promise<FfmpegTools>;
  env?: Record<string, string | undefined>;
  readStdin?: () => Promise<Uint8Array>;
  fontPath?: string;
  providerFactory?: (name: string) => TTSProvider;
  libraryOptions?: LibraryOptions;
};

type Opts = NonNullable<ParseArgsConfig["options"]>;
const COMMON = { library: { type: "string" }, json: { type: "boolean", default: false }, help: { type: "boolean", short: "h" } } as const satisfies Opts;
type Values = Record<string, string | boolean | undefined>;

function parse(args: string[], options: Opts) {
  try {
    return parseArgs({ args, options: { ...COMMON, ...options }, allowPositionals: true, strict: true });
  } catch (e) {
    throw new UsageError((e as Error).message);
  }
}

function int(name: string, s: string | undefined): number {
  if (s === undefined || !/^\s*[+-]?\d+\s*$/.test(s)) throw new UsageError(`${name}: không phải số nguyên: '${s ?? ""}'`);
  return Number.parseInt(s, 10);
}

function num(name: string, s: string): number {
  const n = Number(s);
  if (s.trim() === "" || Number.isNaN(n)) throw new UsageError(`${name}: không phải số: '${s}'`);
  return n;
}

function onOff(name: string, s: string): boolean {
  if (s === "on") return true;
  if (s === "off") return false;
  throw new UsageError(`${name}: chỉ nhận on hoặc off`);
}

function need(positionals: string[], n: number, usage: string): void {
  if (positionals.length !== n) throw new UsageError(`cần đúng ${n} tham số: ${usage}`);
}

function yes(values: Values, what: string): void {
  if (!values.yes) throw new InputError(`Cần --yes để xoá ${what}.`);
}

const list = (xs: unknown[]) => xs.join(", ");

type Handler = (lib: Library, v: Values, pos: string[], ctx: { path: (p: string) => string; signal?: AbortSignal; warn: (message: string) => void }) => Promise<unknown> | unknown;
type Command = { options?: Opts; handler: Handler; format: (r: any) => string };

const warn = (r: { warnings?: string[] }) => (r.warnings?.length ? `\n${r.warnings.map((w) => `Cảnh báo: ${w}`).join("\n")}` : "");
const rateArg = (v: Values) => (typeof v.rate === "string" ? num("--rate", v.rate) : undefined);

const STORY_OPTS = {
  name: { type: "string" }, slug: { type: "string" }, "source-url": { type: "string" }, thumbnail: { type: "string" },
  background: { type: "string" }, "background-from-thumbnail": { type: "boolean" }, provider: { type: "string" }, voice: { type: "string" }, rate: { type: "string" },
  description: { type: "string" },
} as const satisfies Opts;

const COMMANDS: Record<string, Command> = {
  "defaults show": { handler: (lib) => lib.getDefaults(), format: (r) => `giọng: ${r.provider} · ${r.voice}\ntốc độ: ${r.rate}\njob tự động: ${r.autoJob ? "bật" : "tắt"}\ngiữ file tạm: ${r.workKeepHours} giờ` },
  "defaults set": {
    options: { provider: { type: "string" }, voice: { type: "string" }, rate: { type: "string" }, keep: { type: "string", multiple: true } },
    handler: (lib, v) =>
      lib.setDefaults({
        provider: v.provider as string | undefined,
        voice: v.voice as string | undefined,
        rate: rateArg(v),
        keep: (v as Record<string, unknown>).keep as string[] | undefined,
      }),
    format: (r) => `Đã lưu: giọng ${r.provider} · ${r.voice}, tốc độ ${r.rate}. Ảnh hưởng ${r.affectedChapters} chương của ${r.affectedStories} truyện (video lệch).${warn(r)}`,
  },
  "settings set": {
    options: { "auto-job": { type: "string" }, "keep-hours": { type: "string" } },
    handler: (lib, v) => {
      if (typeof v["auto-job"] !== "string" && typeof v["keep-hours"] !== "string") throw new UsageError("settings set cần --auto-job on|off và/hoặc --keep-hours <số giờ>");
      return lib.setSettings({
        autoJob: typeof v["auto-job"] === "string" ? onOff("--auto-job", v["auto-job"]) : undefined,
        workKeepHours: typeof v["keep-hours"] === "string" ? num("--keep-hours", v["keep-hours"]) : undefined,
      });
    },
    format: (r) => `job tự động: ${r.autoJob ? "bật" : "tắt"}\ngiữ file tạm: ${r.workKeepHours} giờ`,
  },
  "story add": {
    options: { ...STORY_OPTS },
    handler: (lib, v, pos, c) => {
      need(pos, 0, "story add --name <tên>");
      if (typeof v.name !== "string") throw new UsageError("story add cần --name");
      return lib.addStory({
        name: v.name,
        slug: v.slug as string | undefined,
        sourceUrl: v["source-url"] as string | undefined,
        thumbnail: typeof v.thumbnail === "string" ? c.path(v.thumbnail) : undefined,
        background: typeof v.background === "string" ? c.path(v.background) : undefined,
        provider: v.provider as string | undefined,
        voice: v.voice as string | undefined,
        rate: rateArg(v),
        description: v.description as string | undefined,
      });
    },
    format: (r) => `${r.slug}${warn(r)}`,
  },
  "story list": {
    handler: (lib) => lib.listStories(),
    format: (r) => r.map((s: any) => `${s.slug}\t${s.chapters} chương\t${s.withVideo} có video\t${s.outdated} lệch\t${s.name}`).join("\n"),
  },
  "story show": {
    handler: (lib, _v, pos) => (need(pos, 1, "story show <slug>"), lib.showStory(pos[0]!)),
    format: (r) =>
      `${r.name} (${r.slug})\ngiọng: ${r.effectiveProvider} · ${r.effectiveVoice}${r.voice ? "" : " (mặc định)"}, tốc độ: ${r.effectiveRate}${r.rate ? "" : " (mặc định)"}\n` +
      r.chapterList.map((c: any) => `${c.position}\t#${c.id}\t${c.state}${c.reasons.length ? ` (${list(c.reasons)})` : ""}\t${c.title}`).join("\n"),
  },
  "story set": {
    options: { ...STORY_OPTS },
    handler: (lib, v, pos, c) => {
      need(pos, 1, "story set <slug>");
      const def = (x: string | boolean | undefined) => (x === "default" ? null : (x as string | undefined));
      return lib.setStory(pos[0]!, {
        name: v.name as string | undefined,
        sourceUrl: v["source-url"] as string | undefined,
        thumbnail: typeof v.thumbnail === "string" ? c.path(v.thumbnail) : undefined,
        background: typeof v.background === "string" ? c.path(v.background) : undefined,
        backgroundFromThumbnail: v["background-from-thumbnail"] === true ? true : undefined,
        provider: def(v.provider),
        voice: def(v.voice),
        rate: v.rate === "default" ? null : rateArg(v),
        description: v.description as string | undefined,
      });
    },
    format: (r) => `Đã lưu ${r.slug}. ${r.affectedChapters} chương bị lệch.${warn(r)}`,
  },
  "story summarize": {
    options: { save: { type: "boolean" } },
    handler: async (lib, v, pos, c) => {
      need(pos, 1, "story summarize <slug> [--save]");
      const slug = pos[0]!;
      const r = await lib.summarizeStory(slug, { signal: c.signal });
      const saved = v.save === true;
      if (saved) await lib.setStory(slug, { description: r.description });
      return { slug, ...r, saved };
    },
    format: (r) => `${r.description}${r.saved ? "\nĐã lưu mô tả." : ""}`,
  },
  "story cover": {
    options: { style: { type: "string" }, prompt: { type: "string" }, count: { type: "string" }, out: { type: "string" }, use: { type: "string" } },
    handler: async (lib, v, pos, c) => {
      need(pos, 1, "story cover <slug> [--style S] [--prompt P] [--count N] [--out DIR] [--use N]");
      const story = await lib.showStory(pos[0]!);
      const count = typeof v.count === "string" ? int("--count", v.count) : 2;
      const use = typeof v.use === "string" ? int("--use", v.use) : undefined;
      // Checked before the (paid) call, not after.
      if (use !== undefined && (use < 1 || use > count)) throw new UsageError(`--use phải từ 1 đến ${count} (số ảnh)`);
      const prompt =
        typeof v.prompt === "string" ? v.prompt : coverPrompt({ name: story.name, description: story.description, style: v.style as string | undefined });
      const outDir = c.path(typeof v.out === "string" ? v.out : ".");
      const { files: tmp, warnings } = await lib.generateCovers({ prompt, count, signal: c.signal });
      for (const w of warnings) c.warn(w); // stderr: the --json contract stays as it is
      try {
        await mkdir(outDir, { recursive: true });
        const files: string[] = [];
        for (const [i, f] of tmp.entries()) {
          const dest = join(outDir, `cover-${story.slug}-${i + 1}${extname(f)}`);
          await copyFile(f, dest);
          files.push(dest);
        }
        let used: string | null = null;
        if (use !== undefined) {
          if (use > files.length) throw new InputError(`AI chỉ trả về ${files.length} ảnh, không có ảnh thứ ${use}. Ảnh đã lưu: ${files.join(", ")}`);
          await lib.setStory(story.slug, { thumbnail: files[use - 1]! });
          used = files[use - 1]!;
        }
        return { slug: story.slug, prompt, files, used };
      } finally {
        await lib.discardCovers(tmp);
      }
    },
    format: (r) => `${r.files.join("\n")}${r.used ? `\nĐã đặt làm thumbnail: ${r.used}` : ""}`,
  },
  "story delete": {
    options: { yes: { type: "boolean" } },
    handler: (lib, v, pos) => (need(pos, 1, "story delete <slug> --yes"), yes(v, "truyện"), lib.deleteStory(pos[0]!)),
    format: (r) => `Đã xoá ${r.slug}: ${r.deletedChapters} chương, ${r.deletedVideos} video.${warn(r)}`,
  },
  "chapter add": {
    options: { title: { type: "string" }, "source-url": { type: "string" } },
    handler: (lib, v, pos, c) => {
      if (pos.length !== 2) throw new UsageError("cần: chapter add <slug> <FILE | ->");
      return lib.addChapter(pos[0]!, { input: pos[1] === "-" ? "-" : c.path(pos[1]!), title: v.title as string | undefined, sourceUrl: v["source-url"] as string | undefined });
    },
    format: (r) => `${r.id}\t${r.action}${warn(r)}`,
  },
  "chapter show": {
    options: { text: { type: "boolean" } },
    handler: (lib, v, pos) => (need(pos, 1, "chapter show <id>"), lib.showChapter(int("id", pos[0]), v.text === true)),
    format: (r) => `#${r.id} ${r.title} (${r.story}, vị trí ${r.position})\ntrạng thái: ${r.state}${r.reasons.length ? ` (${list(r.reasons)})` : ""}${r.text !== undefined ? `\n\n${r.text}` : ""}`,
  },
  "chapter update": {
    handler: (lib, _v, pos, c) => {
      if (pos.length !== 2) throw new UsageError("cần: chapter update <id> <FILE | ->");
      return lib.updateChapter(int("id", pos[0]), pos[1] === "-" ? "-" : c.path(pos[1]!));
    },
    format: (r) => `${r.id}\t${r.action}\t${r.state}`,
  },
  "chapter set": {
    options: { title: { type: "string" } },
    handler: (lib, v, pos) => {
      need(pos, 1, "chapter set <id> --title T");
      if (typeof v.title !== "string") throw new UsageError("chapter set cần --title");
      return lib.setChapter(int("id", pos[0]), { title: v.title });
    },
    format: (r) => `Đã đổi tiêu đề #${r.id}.${warn(r)}`,
  },
  "chapter move": {
    options: { to: { type: "string" } },
    handler: (lib, v, pos) => (need(pos, 1, "chapter move <id> --to <vị trí>"), lib.moveChapter(int("id", pos[0]), int("--to", v.to as string | undefined))),
    format: (r) => `Đã chuyển #${r.id} từ vị trí ${r.from} đến ${r.to}.${warn(r)}`,
  },
  "chapter delete": {
    options: { yes: { type: "boolean" } },
    handler: (lib, v, pos) => (need(pos, 1, "chapter delete <id> --yes"), yes(v, "chương"), lib.deleteChapter(int("id", pos[0]))),
    format: (r) => `Đã xoá chương #${r.id}.${warn(r)}`,
  },
  status: {
    options: { outdated: { type: "boolean" } },
    handler: (lib, v, pos) => {
      if (pos.length > 1) throw new UsageError("cần: status [<slug>]");
      return lib.getStatus(pos[0], { outdated: v.outdated === true });
    },
    format: (r) =>
      `hàng chờ: ${r.queue.paused ? `tạm dừng (${r.queue.pauseReason})` : "chạy"}, ${r.queue.pendingJobs} job chưa xong${r.queue.worker ? `, worker ${r.queue.worker.name} pid ${r.queue.worker.pid}` : ""}\n` +
      r.stories
        .map((s: any) => `${s.slug} — ${s.name}\n` + s.chapters.map((c: any) => `  ${c.position}\t#${c.id}\t${c.state}${c.reasons.length ? ` (${list(c.reasons)})` : ""}${c.notes.length ? ` [${list(c.notes)}]` : ""}\t${c.title}`).join("\n"))
        .join("\n"),
  },
  "job create": {
    options: { story: { type: "string" }, chapters: { type: "string" }, missing: { type: "boolean" } },
    handler: (lib, v) =>
      lib.createJob({
        story: v.story as string | undefined,
        chapters: typeof v.chapters === "string" ? v.chapters.split(",").map((s) => int("--chapters", s)) : undefined,
        missing: v.missing === true,
      }),
    format: (r) => `job #${r.jobId}: ${r.chapters.length} chương${r.skipped.length ? `\nBỏ qua: ${list(r.skipped.map((s: any) => s.reason))}` : ""}`,
  },
  "job list": {
    handler: (lib) => lib.listJobs(),
    format: (r) => r.map((j: any) => `#${j.id}\t${j.status}\t${j.kind}\t${JSON.stringify(j.items)}`).join("\n"),
  },
  "job show": {
    handler: (lib, _v, pos) => (need(pos, 1, "job show <id>"), lib.getJob(int("id", pos[0]))),
    format: (r) =>
      `job #${r.id} ${r.status}\n` +
      r.items.map((i: any) => `  ${i.chapterId === null ? "-" : `#${i.chapterId}`}\t${i.status}${i.progress ? ` ${i.progress.done}/${i.progress.total}` : ""}\t${i.title ?? ""}${i.error ? `\t${i.error}` : ""}${i.note ? `\t(${i.note})` : ""}`).join("\n"),
  },
  "job retry": {
    options: { chapter: { type: "string" } },
    handler: (lib, v, pos) => (need(pos, 1, "job retry <id>"), lib.retryJob(int("id", pos[0]), typeof v.chapter === "string" ? int("--chapter", v.chapter) : undefined)),
    format: (r) => `job #${r.jobId}: chạy lại ${r.retried} chương${r.skipped.length ? `, bỏ qua ${r.skipped.length}` : ""}`,
  },
  "job retry-failed": {
    handler: (lib, _v, pos) => (need(pos, 1, "job retry-failed <id>"), lib.retryFailed(int("id", pos[0]))),
    format: (r) => `job #${r.jobId}: ${r.chapters.length} chương`,
  },
  "job cancel": { handler: (lib, _v, pos) => (need(pos, 1, "job cancel <id>"), lib.cancelJob(int("id", pos[0]))), format: (r) => `Đã huỷ job #${r.jobId}` },
  "job top": { handler: (lib, _v, pos) => (need(pos, 1, "job top <id>"), lib.topJob(int("id", pos[0]))), format: (r) => `Job #${r.jobId} lên đầu hàng chờ` },
  "job delete": { handler: (lib, _v, pos) => (need(pos, 1, "job delete <id>"), lib.deleteJob(int("id", pos[0]))), format: (r) => `Đã xoá job #${r.jobId}` },
  "queue pause": { handler: (lib) => lib.pauseQueue(), format: () => "Đã tạm dừng hàng chờ." },
  "queue resume": { handler: (lib) => lib.resumeQueue(), format: () => "Đã cho hàng chờ chạy tiếp." },
  "cache clean": {
    handler: (lib) => lib.cleanCache(),
    format: (r) =>
      `Đã xoá cache của ${r.removed} chương, giải phóng ${(r.freedBytes / 1048576).toFixed(1)} MB.` +
      (r.active > 0 ? ` Giữ lại ${r.active} chương đang xử lý.` : "") +
      (r.skipped > 0 ? ` Bỏ qua ${r.skipped} chương không xoá được.` : ""),
  },
};

const GROUPS = new Set(["defaults", "settings", "story", "chapter", "job", "queue", "cache", "library"]);
export const LIBRARY_COMMANDS = new Set([...GROUPS, "status", "run"]);

export const LIBRARY_HELP = `Thư viện:
  n2a library init <thư mục>
  n2a defaults show | set [--provider P --voice V [--keep <slug>]…] [--rate R]
  n2a settings set [--auto-job on|off] [--keep-hours N]
  n2a story add --name <tên> [--slug S] [--source-url URL] [--thumbnail FILE] [--background FILE] [--provider P --voice V] [--rate R]
                       [--description TEXT]
  n2a story list | show <slug> | delete <slug> --yes
  n2a story set <slug> [--name] [--source-url] [--thumbnail FILE] [--background FILE | --background-from-thumbnail]
                       [--provider P --voice V | --voice default] [--rate R|default]
                       [--description TEXT]   ("" để xoá)
  n2a story summarize <slug> [--save]          AI viết mô tả từ các chương đầu; --save thì lưu luôn
  n2a story cover <slug> [--style S] [--prompt P] [--count N] [--out DIR] [--use N]
                       AI tạo N ảnh bìa (1–4, mặc định 2) vào DIR; --use N đặt ảnh thứ N làm thumbnail
  n2a chapter add <slug> <FILE | -> [--title T] [--source-url URL]
  n2a chapter show <id> [--text] | update <id> <FILE | -> | set <id> --title T | move <id> --to N | delete <id> --yes
  n2a status [<slug>] [--outdated]
  n2a job create --story <slug> [--chapters id,…] | --missing [--story <slug>]
  n2a job list | show <id> | retry <id> [--chapter id] | retry-failed <id> | cancel <id> | top <id> | delete <id>
  n2a queue pause | resume
  n2a run                  làm các job đang chờ tới khi hết
  n2a cache clean
Mọi lệnh thư viện nhận --library <thư mục> (hoặc N2A_LIBRARY) và --json.
Mã thoát: 0 xong · 1 lỗi xử lý (hoặc có chương lỗi khi run) · 2 lỗi đầu vào/môi trường · 3 bận (worker khác đang chạy) · 130 bị ngắt.
`;

async function readAllStdin(): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

function errorInfo(e: unknown): { code: string; message: string; exit: number } | undefined {
  if (e instanceof UsageError) return { code: "UsageError", message: `Tham số không hợp lệ: ${e.message}`, exit: 2 };
  const code = errorCode(e);
  if (code) return { code, message: (e as Error).message, exit: EXIT_CODES[code] };
  if (e instanceof FFmpegMissing) return { code: "FFmpegMissing", message: e.message, exit: 2 };
  if (e instanceof UnknownProviderError || e instanceof ProviderNotConfigured) return { code: "InputError", message: e.message, exit: 2 };
  return undefined;
}

export async function runLibraryCommand(argv: string[], io: Io, o: LibraryRunOptions): Promise<number> {
  const json = argv.includes("--json");
  const cwd = o.cwd ?? process.cwd();
  const env = o.env ?? process.env;
  try {
    const libOptions = (): LibraryOptions => ({
      tools: o.tools ?? resolveFfmpeg,
      fontPath: o.fontPath,
      readStdin: o.readStdin ?? readAllStdin,
      processName: "cli",
      voiceProvider: (name) => getProvider(name, env),
      textProvider: () => getTextProvider(env),
      imageProvider: () => getImageProvider(env),
      ...o.libraryOptions,
    });
    // A one-time notice left by a migration goes to stderr (never into --json), and only the first opener sees it.
    const open = (flag: string | undefined) => {
      const lib = openLibrary(resolveLibraryPath(flag, cwd, env), libOptions());
      try {
        const notice = lib.takeNotice();
        if (notice) io.err(`${notice}\n`);
      } catch {
        // a busy database: the notice waits for the next opener
      }
      return lib;
    };
    const emit = (result: unknown, text: string) => io.out(json ? `${JSON.stringify(result)}\n` : text === "" ? "" : `${text}\n`);

    const [group, ...tail] = argv;
    if (group === "library") {
      if (tail[0] !== "init") throw new UsageError("library: chỉ có lệnh init");
      const { values, positionals } = parse(tail.slice(1), {});
      if (values.help) return io.out(LIBRARY_HELP), 0;
      need(positionals, 1, "library init <thư mục>");
      const r = await registerLibrary(resolve(cwd, positionals[0]!), libOptions(), env);
      emit(r, `${r.created ? "Đã tạo" : "Đã chọn"} thư viện: ${r.path}`);
      return 0;
    }
    if (group === "run") return await runCommand(tail, io, o, open, json);

    const second = group === "status" ? undefined : tail[0];
    const key = group === "status" ? "status" : `${group} ${second}`;
    const command = COMMANDS[key];
    if (!command) throw new UsageError(second ? `${group} ${second}` : String(group));
    const { values, positionals } = parse(group === "status" ? tail : tail.slice(1), command.options ?? {});
    if (values.help) return io.out(LIBRARY_HELP), 0;
    const lib = open(values.library as string | undefined);
    try {
      const result = await command.handler(lib, values as Values, positionals, { path: (p) => resolve(cwd, p), signal: o.signal, warn: (m) => io.err(`${m}\n`) });
      emit(result, command.format(result));
      return 0;
    } finally {
      lib.close();
    }
  } catch (e) {
    if (o.signal?.aborted) throw e;
    const info = errorInfo(e);
    if (!info) throw e;
    if (json) io.out(`${JSON.stringify({ error: { code: info.code, message: info.message } })}\n`);
    else io.err(`${info.message}\n`);
    return info.exit;
  }
}

async function runCommand(args: string[], io: Io, o: LibraryRunOptions, open: (flag?: string) => Library, json: boolean): Promise<number> {
  const { values, positionals } = parse(args, { provider: { type: "string" } });
  if (values.help) return io.out(LIBRARY_HELP), 0;
  if (positionals.length > 0) throw new UsageError(`run không nhận tham số: ${positionals.join(" ")}`);
  // --provider only overrides (the fake one in tests); normally each story is read by its own provider.
  const named = (values as Values).provider;
  const which =
    typeof named === "string"
      ? { provider: o.providerFactory ? o.providerFactory(named) : getProvider(named, o.env ?? process.env) }
      : { providerFor: o.providerFactory ?? ((name: string) => getProvider(name, o.env ?? process.env)) };
  const tools = await (o.tools ?? resolveFfmpeg)();
  const lib = open(values.library as string | undefined);
  const onEvent = (e: QueueEvent) => {
    if (json) return io.out(`${JSON.stringify(e)}\n`);
    switch (e.event) {
      case "job-started": return io.err(`Job #${e.jobId}: ${e.chapters} chương\n`);
      case "chapter-started": return io.err(`Chương #${e.chapterId}: ${e.title}\n`);
      case "progress": return io.err(`\rđoạn ${e.done}/${e.total}${e.done === e.total ? "\n" : ""}`);
      case "chapter-done": return io.err(`Xong: ${e.file}\n`);
      case "chapter-failed": return io.err(`Lỗi chương #${e.chapterId}: ${e.error}\n`);
      case "job-done": return io.err(`Job #${e.jobId} ${e.status}\n`);
      case "queue-paused": return io.err(e.reason === "tay" ? "Hàng chờ đã tạm dừng.\n" : `Hàng chờ dừng vì dịch vụ đọc (${e.reason}) có vẻ bị chặn. Chạy "n2a queue resume" để tiếp tục.\n`);
      default: return;
    }
  };
  try {
    const s = await runQueue(lib, { ...which, tools, signal: o.signal, onEvent, processName: "cli" });
    if (!json) {
      if (s.interrupted) io.err('\nĐã dừng. Chạy lại "n2a run" để tiếp tục từ đoạn đã xong.\n');
      else if (s.paused && s.done + s.failed === 0 && !s.edgeBlocked) io.out(`Hàng chờ đang tạm dừng (${s.pauseReason}). Chạy "n2a queue resume".\n`);
      else io.out(`Đã làm ${s.done} chương, ${s.failed} lỗi.\n`);
    }
    if (s.interrupted) return 130;
    // Nothing left to do: expired kept-voice caches go now (the app does this too). A failure only warns; --json prints nothing extra.
    if (lib.queueInfo().pendingJobs === 0) {
      try {
        const r = await lib.sweepWork();
        if (r.removed > 0 && !json) io.err(`Đã dọn cache quá hạn của ${r.removed} chương (${(r.freedBytes / 1048576).toFixed(1)} MB).\n`);
      } catch (e) {
        io.err(`Không dọn được cache quá hạn: ${(e as Error).message}\n`);
      }
    }
    return s.failed > 0 || s.edgeBlocked || s.lostLock ? 1 : 0;
  } finally {
    lib.close();
  }
}
