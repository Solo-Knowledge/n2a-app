import { extname, parse as parsePath, resolve, sep } from "node:path";
import { parseArgs, type ParseArgsConfig } from "node:util";
import { FfmpegError, FFmpegMissing, type FfmpegTools, type ImageInfo, probeImage, resolveFfmpeg } from "../core/media/ffmpeg";
import { roundHalfEven } from "../core/num";
import { srtPath } from "../core/output-files";
import { ChunkFailed, convert } from "../core/pipeline";
import { ProviderError, ProviderNotConfigured, synthesisSettings, UnknownProviderError, type Voice } from "../core/providers/base";
import { customTtsProviders, getProvider } from "../core/providers/index";
import { InputError } from "../core/text/loader";
import { LIBRARY_COMMANDS, LIBRARY_HELP, runLibraryCommand } from "./library-cli";
import { UsageError } from "./usage";
import { VERSION_LABEL } from "./version";

export type Io = { out(s: string): void; err(s: string): void };
export type RunOptions = {
  /** Base for relative paths and the .n2a cache. Default: process.cwd(). */
  cwd?: string;
  /** Aborted on Ctrl+C. */
  signal?: AbortSignal;
  tools?: () => Promise<FfmpegTools>;
  /** Library commands: environment, stdin reader, thumbnail font, provider factory (tests inject the fake one). */
  env?: Record<string, string | undefined>;
  readStdin?: () => Promise<Uint8Array>;
  fontPath?: string;
  providerFactory?: (name: string) => import("../core/providers/base").TTSProvider;
  /** Library commands: options merged over the CLI's own (tests inject the fake AI providers). */
  libraryOptions?: import("../core/library/index").LibraryOptions;
};

export const DEFAULT_VOICE = "vi-VN-HoaiMyNeural";
const RESUME_HINT = "Chạy lại cùng lệnh để tiếp tục từ đoạn đã xong.";

export const HELP_TEXT = `n2a — chuyển tiểu thuyết tiếng Việt thành sách nói

Cách dùng:
  n2a convert INPUT [-o OUTPUT.mp4] [--image FILE] [--provider edge] [--voice ${DEFAULT_VOICE}]
                    [--rate 1.0] [--concurrency 2] [--keep-work]
  n2a voices [--provider ID] [--lang vi] [--json]
  n2a --version
  (thư viện, truyện, chương, job: xem phần "Thư viện" bên dưới)

Lệnh:
  convert          chuyển file .txt thành video .mp4 + phụ đề .srt
  voices           liệt kê giọng đọc

Tuỳ chọn của convert:
  -o, --output     file .mp4 kết quả (mặc định: cạnh file vào, đuôi .mp4);
                   file .srt cùng tên được đặt cạnh
  --image          ảnh JPG/PNG/GIF làm hình video (mặc định: nền tối)
  --provider       dịch vụ đọc: edge hoặc id provider custom (mặc định: edge)
  --voice          giọng đọc (mặc định: ${DEFAULT_VOICE})
  --rate           hệ số tốc độ (1.0 = bình thường)
  --concurrency    số đoạn gửi đi cùng lúc (mặc định: 2)
  --keep-work      giữ thư mục .n2a sau khi xong

Tuỳ chọn của voices:
  --provider       chỉ liệt kê giọng của một provider (edge hoặc id provider custom);
                   không có thì liệt kê mọi provider đọc, mỗi dòng có id provider ở đầu
  --lang           lọc theo mã ngôn ngữ (mặc định: vi; "" = tất cả)
  --json           in mảng JSON { provider, id, name, language, gender }

Tuỳ chọn chung:
  -h, --help       In hướng dẫn này
  -v, --version    In phiên bản

${LIBRARY_HELP}`;

const HELP = { help: { type: "boolean", short: "h" } } as const;

const CONVERT_OPTIONS = {
  ...HELP,
  output: { type: "string", short: "o" },
  image: { type: "string" },
  provider: { type: "string", default: "edge" },
  voice: { type: "string", default: DEFAULT_VOICE },
  rate: { type: "string", default: "1.0" },
  concurrency: { type: "string", default: "2" },
  "keep-work": { type: "boolean", default: false },
} as const satisfies ParseArgsConfig["options"];

const VOICES_OPTIONS = {
  ...HELP,
  provider: { type: "string" },
  lang: { type: "string", default: "vi" },
  json: { type: "boolean", default: false },
} as const satisfies ParseArgsConfig["options"];

function parse<O extends NonNullable<ParseArgsConfig["options"]>>(args: string[], options: O) {
  try {
    return parseArgs({ args, options, allowPositionals: true, strict: true });
  } catch (e) {
    throw new UsageError((e as Error).message);
  }
}

function toFloat(name: string, s: string): number {
  const n = Number(s);
  if (s.trim() === "" || Number.isNaN(n)) throw new UsageError(`${name}: không phải số: '${s}'`);
  return n;
}

function toInt(name: string, s: string): number {
  if (!/^\s*[+-]?\d+\s*$/.test(s)) throw new UsageError(`${name}: không phải số nguyên: '${s}'`);
  return Number.parseInt(s, 10);
}

/**
 * True if `signal` is aborted now or within `ms`. On Ctrl+C the console may kill ffmpeg before Node handles
 * SIGINT, so an ffmpeg error can arrive just before the abort; it must still end as 130, not 1.
 */
export async function abortedSoon(signal: AbortSignal | undefined, ms = 200): Promise<boolean> {
  if (!signal) return false;
  if (signal.aborted) return true;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve(false);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(true);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** Rejects with the abort reason as soon as `signal` aborts, so a call that ignores the signal cannot hang. */
function untilAborted<T>(p: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return p;
  return Promise.race([
    p,
    new Promise<never>((_, reject) => {
      if (signal.aborted) reject(signal.reason);
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }),
  ]);
}

function isFsError(e: unknown): boolean {
  return e instanceof Error && typeof (e as NodeJS.ErrnoException).code === "string" && "syscall" in e;
}

function defaultOutput(input: string): string {
  const ext = extname(input);
  return (ext ? input.slice(0, -ext.length) : input) + ".mp4";
}

/**
 * Path as Python's `Path` prints it: "." segments and repeated or trailing separators dropped, ".." kept
 * ("./c1.mp3" → "c1.mp3"), the platform's separator used.
 */
export function normalizeDisplayPath(p: string): string {
  const { root } = parsePath(p);
  const parts = p.slice(root.length).split(/[\\/]+/).filter((s) => s !== "" && s !== ".");
  return root + parts.join(sep) || ".";
}

function formatDuration(seconds: number): string {
  const total = roundHalfEven(seconds);
  const mm = String(Math.floor(total / 60)).padStart(2, "0");
  const ss = String(total % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

async function cmdConvert(args: string[], io: Io, o: RunOptions): Promise<number> {
  const { values, positionals } = parse(args, CONVERT_OPTIONS);
  if (values.help) {
    io.out(HELP_TEXT);
    return 0;
  }
  if (positionals.length !== 1) throw new UsageError("convert cần đúng một INPUT");
  const input = positionals[0]!;
  const rate = toFloat("--rate", values.rate);
  const concurrency = toInt("--concurrency", values.concurrency);
  if (rate <= 0) {
    io.err("--rate phải lớn hơn 0 (1.0 = bình thường).\n");
    return 2;
  }
  if (concurrency < 1) {
    io.err("--concurrency phải từ 1 trở lên.\n");
    return 2;
  }
  const output = values.output ?? defaultOutput(input);
  if (extname(output).toLowerCase() !== ".mp4") {
    io.err(`-o phải là file .mp4: ${output}\n`);
    return 2;
  }
  const provider = getProvider(values.provider, o.env);
  const tools = await (o.tools ?? resolveFfmpeg)();
  let image: ImageInfo | null = null;
  if (values.image !== undefined) {
    image = await probeImage(tools, resolve(o.cwd ?? process.cwd(), values.image), o.signal);
    if (!image) {
      io.err(`--image phải là ảnh JPG, PNG hoặc GIF đọc được: ${values.image}\n`);
      return 2;
    }
  }
  try {
    const result = await convert(input, output, provider, synthesisSettings(values.voice, { rate }), {
      tools,
      cwd: o.cwd,
      signal: o.signal,
      image,
      keepWork: values["keep-work"],
      concurrency,
      onProgress: (done, total) => io.err(`\rđoạn ${done}/${total}${done === total ? "\n" : ""}`),
    });
    const cached = result.chunksFromCache ? `, ${result.chunksFromCache} đoạn lấy từ cache` : "";
    io.out(`Đã xong: ${normalizeDisplayPath(output)} + ${normalizeDisplayPath(srtPath(output))} (${formatDuration(result.durationS)}${cached})\n`);
    return 0;
  } catch (e) {
    if (await abortedSoon(o.signal, e instanceof FfmpegError ? 200 : 0)) throw e;
    if (e instanceof ChunkFailed || e instanceof ProviderError) {
      io.err(`\n${e.message}\n${RESUME_HINT}\n`);
      return 1;
    }
    if (e instanceof FfmpegError || isFsError(e)) {
      io.err(`\nLỗi khi ghi file hoặc ghép audio/video: ${(e as Error).message}\n${RESUME_HINT}\n`);
      return 1;
    }
    throw e;
  }
}

async function cmdVoices(args: string[], io: Io, o: RunOptions): Promise<number> {
  const { values, positionals } = parse(args, VOICES_OPTIONS);
  if (values.help) {
    io.out(HELP_TEXT);
    return 0;
  }
  if (positionals.length > 0) throw new UsageError(`voices không nhận tham số: ${positionals.join(" ")}`);
  const env = o.env ?? process.env;
  // No --provider: every TTS provider, Edge first, then the custom ones in config.json order.
  const ids = values.provider !== undefined ? [values.provider] : ["edge", ...customTtsProviders(env).map((p) => p.id)];
  const rows: (Voice & { provider: string })[] = [];
  try {
    for (const id of ids) {
      const voices = await untilAborted(getProvider(id, env).listVoices(values.lang || undefined), o.signal);
      rows.push(...voices.map((v) => ({ provider: id, ...v })));
    }
  } catch (e) {
    if (e instanceof ProviderError) {
      io.err(`${e.message}\n`);
      return 1;
    }
    throw e;
  }
  if (values.json) {
    io.out(`${JSON.stringify(rows.map(({ provider, id, name, language, gender }) => ({ provider, id, name, language, gender })))}\n`);
    return 0;
  }
  const prefix = (r: { provider: string }) => (values.provider !== undefined ? "" : `${r.provider}\t`);
  for (const v of rows) io.out(`${prefix(v)}${v.id}\t${v.gender || "-"}\t${v.name}\n`);
  return 0;
}

export async function run(argv: string[], io: Io, o: RunOptions = {}): Promise<number> {
  try {
    const [command, ...rest] = argv;
    if (command === "convert") return await cmdConvert(rest, io, o);
    if (command === "voices") return await cmdVoices(rest, io, o);
    if (command !== undefined && LIBRARY_COMMANDS.has(command)) {
      return await runLibraryCommand(argv, io, o);
    }
    if (command === "-v" || command === "--version") {
      if (rest.length > 0) throw new UsageError(rest[0]!);
      io.out(`${VERSION_LABEL}\n`);
      return 0;
    }
    if (command === undefined || command === "-h" || command === "--help") {
      if (rest.length > 0) throw new UsageError(rest[0]!);
      io.out(HELP_TEXT);
      return 0;
    }
    throw new UsageError(command);
  } catch (e) {
    if (o.signal?.aborted) {
      io.err(`\nĐã dừng. ${RESUME_HINT}\n`);
      return 130;
    }
    if (e instanceof UsageError) {
      io.err(`Tham số không hợp lệ: ${e.message}\nChạy "n2a --help" để xem cách dùng.\n`);
      return 2;
    }
    if (e instanceof InputError || e instanceof UnknownProviderError || e instanceof ProviderNotConfigured || e instanceof FFmpegMissing) {
      io.err(`${e.message}\n`);
      return 2;
    }
    throw e;
  }
}
