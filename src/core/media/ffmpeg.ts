// Measures and joins audio with ffmpeg/ffprobe. Children are spawned with an argument array, never a shell.
import { spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import { delimiter, join } from "node:path";

export const SAMPLE_RATE = 24000;
const BYTES_PER_MS = (SAMPLE_RATE * 2) / 1000; // s16le mono

export type FfmpegTools = { ffmpeg: string; ffprobe: string };
export type Segment = { path: string; pauseMs: number };

export class FFmpegMissing extends Error {
  override name = "FFmpegMissing";
  constructor() {
    super("Không tìm thấy ffmpeg/ffprobe. Đặt biến N2A_FFMPEG/N2A_FFPROBE hoặc cài ffmpeg vào PATH.");
  }
}

/** ffmpeg/ffprobe exited with an error. */
export class FfmpegError extends Error {
  override name = "FfmpegError";
}

type ToolName = keyof FfmpegTools;
const ENV_VARS: Record<ToolName, string> = { ffmpeg: "N2A_FFMPEG", ffprobe: "N2A_FFPROBE" };

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

/** Paths from the ffmpeg-static / ffprobe-static packages; {} when they are not installed (e.g. a trimmed install). */
async function bundledTools(): Promise<Partial<FfmpegTools>> {
  const found: Partial<FfmpegTools> = {};
  try {
    const m = (await import("ffmpeg-static")) as { default: string | null };
    if (m.default) found.ffmpeg = m.default;
  } catch {
    // not installed
  }
  try {
    const m = (await import("ffprobe-static")) as { default: { path?: string } };
    if (m.default?.path) found.ffprobe = m.default.path;
  } catch {
    // not installed
  }
  return found;
}

function whichOnPath(name: string): string | null {
  const exts = process.platform === "win32" ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";") : [""];
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = join(dir, name + ext);
      if (isFile(candidate)) return candidate;
    }
  }
  return null;
}

/** `<resources>/tools` of an installed Electron app. */
function installedToolsDir(): string | undefined {
  const r = (process as unknown as { resourcesPath?: string }).resourcesPath;
  return r ? join(r, "tools") : undefined;
}

/** Order per tool: env var (must exist) → next to the executable (`exeDir`) → installed tools folder → bundled npm binary → PATH. */
export async function resolveFfmpeg(
  deps: {
    env?: Record<string, string | undefined>;
    /** Folder of the running executable; the standalone Windows build ships ffmpeg.exe/ffprobe.exe there. */
    exeDir?: string;
    /** The installer puts ffmpeg.exe/ffprobe.exe in `<resources>\tools`; defaults to that folder of the running app. */
    toolsDir?: string;
    bundled?: () => Promise<Partial<FfmpegTools>>;
    which?: (name: string) => string | null;
  } = {},
): Promise<FfmpegTools> {
  const env = deps.env ?? process.env;
  const bundled = await (deps.bundled ?? bundledTools)();
  const which = deps.which ?? whichOnPath;
  const find = (name: ToolName): string => {
    const fromEnv = env[ENV_VARS[name]];
    if (fromEnv) {
      if (isFile(fromEnv)) return fromEnv;
      throw new FFmpegMissing();
    }
    for (const dir of [deps.exeDir, deps.toolsDir ?? installedToolsDir()]) {
      if (!dir) continue;
      const beside = join(dir, name + (process.platform === "win32" ? ".exe" : ""));
      if (isFile(beside)) return beside;
    }
    const b = bundled[name];
    if (b && existsSync(b)) return b;
    const onPath = which(name);
    if (onPath) return onPath;
    throw new FFmpegMissing();
  };
  return { ffmpeg: find("ffmpeg"), ffprobe: find("ffprobe") };
}

function run(name: ToolName, path: string, args: string[], signal?: AbortSignal): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const child = spawn(path, args, { signal, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (b: Buffer) => out.push(b));
    child.stderr.on("data", (b: Buffer) => err.push(b));
    // On abort Node emits "error" before the child has exited; wait for "close" so the child no longer
    // holds files open (Windows cannot delete them otherwise). Spawn failures never reach "close".
    child.on("error", (e) => {
      if (!signal?.aborted) reject(e);
    });
    child.on("close", (code) => {
      if (signal?.aborted) return reject(signal.reason);
      if (code === 0) return resolve(Buffer.concat(out));
      const tail = Array.from(Buffer.concat(err).toString("utf8")).slice(-500).join("");
      reject(new FfmpegError(`${name} lỗi (mã ${code}): ${tail}`));
    });
  });
}

export async function probeDuration(tools: FfmpegTools, path: string, signal?: AbortSignal): Promise<number> {
  const out = await run(
    "ffprobe",
    tools.ffprobe,
    ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
    signal,
  );
  const seconds = Number.parseFloat(out.toString("utf8").trim());
  if (!Number.isFinite(seconds)) throw new FfmpegError(`ffprobe không đọc được thời lượng: ${path}`);
  return seconds;
}

export type SegmentLayout = { startMs: number; audioMs: number };
export type PcmResult = { layout: SegmentLayout[]; totalMs: number };

/**
 * Decodes every segment to 24 kHz mono PCM into `pcmPath`, appending `pauseMs` of silence after each.
 * Positions are exact: 1 ms is 48 bytes. `layout[i]` is where segment i's audio starts and how long it is
 * (the pause is not part of `audioMs`).
 */
export async function decodeToPcm(
  tools: FfmpegTools,
  segments: Segment[],
  pcmPath: string,
  signal?: AbortSignal,
): Promise<PcmResult> {
  const layout: SegmentLayout[] = [];
  let bytes = 0;
  const fh = await open(pcmPath, "w");
  try {
    for (const seg of segments) {
      const decoded = await run(
        "ffmpeg",
        tools.ffmpeg,
        ["-v", "error", "-i", seg.path, "-f", "s16le", "-ac", "1", "-ar", String(SAMPLE_RATE), "-"],
        signal,
      );
      layout.push({ startMs: bytes / BYTES_PER_MS, audioMs: decoded.length / BYTES_PER_MS });
      await fh.write(decoded);
      bytes += decoded.length;
      if (seg.pauseMs > 0) {
        const pause = seg.pauseMs * BYTES_PER_MS;
        await fh.write(Buffer.alloc(pause));
        bytes += pause;
      }
    }
  } finally {
    await fh.close();
  }
  return { layout, totalMs: bytes / BYTES_PER_MS };
}

export type ImageInfo = { path: string; codec: "mjpeg" | "png" | "gif"; fps: number; format: "jpeg_pipe" | "png_pipe" | "gif" };

function parseRate(r: unknown): number {
  const m = /^(\d+)\/(\d+)$/.exec(String(r ?? ""));
  if (!m || Number(m[2]) === 0) return 0;
  return Number(m[1]) / Number(m[2]);
}

/** Demuxer chosen from the file's first bytes, so a wrong or missing extension changes nothing. */
async function sniffImageFormat(path: string): Promise<ImageInfo["format"] | null> {
  let head: Buffer;
  try {
    const fh = await open(path, "r");
    try {
      const buf = Buffer.alloc(8);
      const { bytesRead } = await fh.read(buf, 0, 8, 0);
      head = buf.subarray(0, bytesRead);
    } finally {
      await fh.close();
    }
  } catch {
    return null;
  }
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpeg_pipe";
  if (head.length >= 8 && head.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png_pipe";
  if (head.length >= 6 && /^GIF8[79]a$/.test(head.toString("latin1", 0, 6))) return "gif";
  return null;
}

/**
 * Returns the image's info, or null when the file is not a readable JPG/PNG/GIF. Decided by content:
 * the first bytes pick the format, ffprobe must see one video stream (mjpeg/png/gif, so no APNG), and
 * ffmpeg must decode a first frame (so a broken file is rejected).
 */
export async function probeImage(tools: FfmpegTools, path: string, signal?: AbortSignal): Promise<ImageInfo | null> {
  const format = await sniffImageFormat(path);
  if (!format) return null;
  try {
    const out = await run(
      "ffprobe",
      tools.ffprobe,
      ["-v", "error", "-f", format, "-show_entries", "stream=codec_type,codec_name,avg_frame_rate", "-of", "json", path],
      signal,
    );
    const streams = (JSON.parse(out.toString("utf8")) as { streams?: { codec_type?: string; codec_name?: string; avg_frame_rate?: string }[] }).streams ?? [];
    const only = streams[0];
    if (streams.length !== 1 || only?.codec_type !== "video" || !["mjpeg", "png", "gif"].includes(only.codec_name ?? "")) return null;
    await run("ffmpeg", tools.ffmpeg, ["-v", "error", "-f", format, "-i", path, "-frames:v", "1", "-f", "null", "-"], signal);
    return { path, codec: only.codec_name as ImageInfo["codec"], fps: parseRate(only.avg_frame_rate), format };
  } catch (e) {
    if (e instanceof FfmpegError || e instanceof SyntaxError) return null;
    throw e;
  }
}

/** A WebP file (RIFF….WEBP), by its first bytes. */
export function isWebp(b: Uint8Array): boolean {
  return b.length >= 12 && Buffer.from(b.subarray(0, 4)).toString("latin1") === "RIFF" && Buffer.from(b.subarray(8, 12)).toString("latin1") === "WEBP";
}

/**
 * Converts a still WebP (some image gateways answer with one) to PNG, file to file. Thumbnails stay JPG/PNG/GIF only:
 * the caller then checks the PNG with `probeImage` like any image. Throws `FfmpegError` when ffmpeg cannot decode it.
 */
export async function webpToPng(tools: FfmpegTools, src: string, dest: string, signal?: AbortSignal): Promise<void> {
  await run("ffmpeg", tools.ffmpeg, ["-v", "error", "-y", "-f", "webp_pipe", "-i", src, "-frames:v", "1", "-c:v", "png", "-f", "image2", "-update", "1", dest], signal);
}

export const VIDEO_WIDTH = 1280;
export const VIDEO_HEIGHT = 720;
const BACKGROUND = "0x101418";
export const MAX_GIF_FPS = 5;

/**
 * One ffmpeg pass: PCM + picture → H.264/AAC mp4 written to `output` (use a `.part` name; the caller renames).
 * Still pictures and the default background run at 1 frame/s; a GIF loops at its own rate, at most 5/s.
 * The length is set with `-t` from the PCM length, so it does not depend on the 1 fps video.
 */
export async function encodeVideo(
  tools: FfmpegTools,
  o: { pcm: string; durationMs: number; image: ImageInfo | null; output: string },
  signal?: AbortSignal,
): Promise<void> {
  const gif = o.image?.codec === "gif";
  const nominal = gif ? Math.min(MAX_GIF_FPS, o.image!.fps > 0 ? o.image!.fps : MAX_GIF_FPS) : 1;
  // Whole frames of equal length that add up to exactly the audio length (a last 1 s frame would run up to
  // almost 1 s past the audio). The rate stays within one frame of the nominal one.
  const seconds = o.durationMs / 1000;
  const frames = Math.max(1, Math.ceil(seconds * nominal - 1e-6));
  const fps = `${frames}/${seconds.toFixed(6)}`;
  const bg = `color=c=${BACKGROUND}:s=${VIDEO_WIDTH}x${VIDEO_HEIGHT}:r=${fps}`;
  const inputs: string[] = [];
  let filter: string;
  if (!o.image) {
    filter = `${bg},format=yuv420p[v]`;
  } else {
    inputs.push("-f", o.image.format, ...(gif ? [] : ["-framerate", fps]), "-stream_loop", "-1", "-i", o.image.path);
    const prep = gif ? `fps=${fps},` : "";
    filter =
      `${bg}[bg];[0:v]${prep}scale=${VIDEO_WIDTH}:${VIDEO_HEIGHT}:force_original_aspect_ratio=decrease[fg];` +
      `[bg][fg]overlay=(W-w)/2:(H-h)/2:format=auto,format=yuv420p[v]`;
  }
  const pcmIndex = o.image ? 1 : 0;
  await run(
    "ffmpeg",
    tools.ffmpeg,
    [
      "-v", "error", "-y",
      ...inputs,
      "-f", "s16le", "-ar", String(SAMPLE_RATE), "-ac", "1", "-i", o.pcm,
      "-filter_complex", filter,
      "-map", "[v]", "-map", `${pcmIndex}:a`,
      "-r", fps, "-frames:v", String(frames),
      "-c:v", "libx264", ...(gif ? [] : ["-tune", "stillimage"]), "-pix_fmt", "yuv420p", "-preset", "veryfast",
      "-c:a", "aac", "-b:a", "80k", "-ac", "1",
      "-t", seconds.toFixed(6),
      "-movflags", "+faststart",
      "-f", "mp4", o.output,
    ],
    signal,
  );
}

/**
 * PCM → mono 24 kHz CBR 64 kbit/s MP3 written to `output` (use a `.part` name; the caller renames).
 * The length is set with `-t` from the PCM length.
 */
export async function encodeAudio(
  tools: FfmpegTools,
  o: { pcm: string; durationMs: number; output: string },
  signal?: AbortSignal,
): Promise<void> {
  await run(
    "ffmpeg",
    tools.ffmpeg,
    [
      "-v", "error", "-y",
      "-f", "s16le", "-ar", String(SAMPLE_RATE), "-ac", "1", "-i", o.pcm,
      "-c:a", "libmp3lame", "-b:a", "64k", "-ac", "1", "-ar", "24000",
      "-t", (o.durationMs / 1000).toFixed(6),
      "-f", "mp3", o.output,
    ],
    signal,
  );
}
