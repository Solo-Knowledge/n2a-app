// Measures and joins audio with ffmpeg/ffprobe. Children are spawned with an argument array, never a shell.
import { spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { mkdir, mkdtemp, open, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, extname, join } from "node:path";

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

/** Paths from the ffmpeg-static / ffprobe-static packages; {} when they are not installed (e.g. the Windows zip). */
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

/** Order per tool: env var (must exist) → next to the executable (`exeDir`) → bundled npm binary → PATH. */
export async function resolveFfmpeg(
  deps: {
    env?: Record<string, string | undefined>;
    /** Folder of the running executable; the standalone Windows build ships ffmpeg.exe/ffprobe.exe there. */
    exeDir?: string;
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
    if (deps.exeDir) {
      const beside = join(deps.exeDir, name + (process.platform === "win32" ? ".exe" : ""));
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

/** `<dir>/<stem>.part.mp3`: the file the final mp3 is encoded into before being renamed. */
export function partPath(output: string): string {
  return join(dirname(output), `${basename(output, extname(output))}.part.mp3`);
}

/**
 * Decodes every segment to 24 kHz mono PCM, appends `pauseMs` of silence after each, and encodes one mp3.
 * The mp3 is written to partPath(output) and renamed only on success, so `output` never holds a cut file.
 * Returns the output's duration in seconds.
 */
export async function assemble(
  tools: FfmpegTools,
  segments: Segment[],
  output: string,
  signal?: AbortSignal,
): Promise<number> {
  await mkdir(dirname(output), { recursive: true });
  const part = partPath(output);
  const tmp = await mkdtemp(join(tmpdir(), "n2a-pcm-"));
  try {
    const pcm = join(tmp, "all.pcm");
    const fh = await open(pcm, "w");
    try {
      for (const seg of segments) {
        const decoded = await run(
          "ffmpeg",
          tools.ffmpeg,
          ["-v", "error", "-i", seg.path, "-f", "s16le", "-ac", "1", "-ar", String(SAMPLE_RATE), "-"],
          signal,
        );
        await fh.write(decoded);
        if (seg.pauseMs > 0) await fh.write(Buffer.alloc(seg.pauseMs * BYTES_PER_MS));
      }
    } finally {
      await fh.close();
    }
    await run(
      "ffmpeg",
      tools.ffmpeg,
      ["-v", "error", "-y", "-f", "s16le", "-ar", String(SAMPLE_RATE), "-ac", "1", "-i", pcm,
       "-c:a", "libmp3lame", "-b:a", "64k", "-f", "mp3", part],
      signal,
    );
    signal?.throwIfAborted();
    await rename(part, output);
  } catch (e) {
    await rm(part, { force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
    throw e;
  } finally {
    await rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
  }
  return probeDuration(tools, output, signal);
}
