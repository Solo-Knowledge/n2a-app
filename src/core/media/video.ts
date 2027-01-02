// Normalizes source videos and background sounds so every asset has the same format and can be joined with `-c copy`.
// Never imports core/library. Children run through `runTool` (argument arrays, no shell).
import { rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { FfmpegError, type FfmpegTools, runTool } from "./ffmpeg";

export const VIDEO_W = 1280;
export const VIDEO_H = 720;
export const VIDEO_FPS = 30;
export const VIDEO_GOP = 60;
export const VIDEO_CRF = 23;
export const VIDEO_PRESET = "veryfast";
export const MIX_RATE = 48000;
export const ASSET_AUDIO_KBPS = 128;
export const OUT_AUDIO_KBPS = 160;
/**
 * The default AAC coder: on real speech `-aac_coder fast` measured about 20% slower, not quicker. The speed comes from
 * encoding the voice in parallel parts (see audio-parts.ts), not from the coder.
 */
export const OUT_AAC_ARGS: readonly string[] = [
  "-c:a", "aac", "-b:a", `${OUT_AUDIO_KBPS}k`, "-ar", String(MIX_RATE), "-ac", "2",
];
export const ASSET_MIN_S = 2;
export const CHAPTER_GAP_MS = 1500;
export const DURATION_TOLERANCE_S = 0.5;
/** Length of the mix preview: the start of the first chapter. */
export const PREVIEW_S = 30;

/** A source file cannot be used; the message is meant for the user. */
export class AssetInvalid extends Error {
  override name = "AssetInvalid";
}

export type AssetInfo = { durationS: number; hasVideo: boolean; hasAudio: boolean; width?: number; height?: number; fps?: number };
type Progress = (doneS: number, totalS: number) => void;

type ProbeStream = { codec_type?: string; width?: number; height?: number; avg_frame_rate?: string; duration?: string; disposition?: { attached_pic?: number } };

function rate(r: string | undefined): number | undefined {
  const m = /^(\d+)\/(\d+)$/.exec(r ?? "");
  return m && Number(m[2]) > 0 ? Number(m[1]) / Number(m[2]) : undefined;
}

async function probeFull(tools: FfmpegTools, path: string, signal?: AbortSignal): Promise<AssetInfo & { videoS?: number }> {
  let json: { streams?: ProbeStream[]; format?: { duration?: string } };
  try {
    const out = await runTool("ffprobe", tools.ffprobe, ["-v", "error", "-show_streams", "-show_format", "-of", "json", path], signal);
    json = JSON.parse(out.toString("utf8"));
  } catch (e) {
    if (e instanceof FfmpegError || e instanceof SyntaxError) throw new AssetInvalid("Không đọc được file.");
    throw e;
  }
  const streams = json.streams ?? [];
  // A cover picture inside an mp3 is not a video.
  const video = streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic);
  const audio = streams.find((s) => s.codec_type === "audio");
  const formatS = Number.parseFloat(json.format?.duration ?? "");
  const videoS = Number.parseFloat(video?.duration ?? "");
  const durationS = Number.isFinite(formatS) ? formatS : Number.isFinite(videoS) ? videoS : 0;
  return {
    durationS,
    hasVideo: !!video,
    hasAudio: !!audio,
    ...(video ? { width: video.width, height: video.height, fps: rate(video.avg_frame_rate) } : {}),
    ...(Number.isFinite(videoS) ? { videoS } : {}),
  };
}

export async function probeAsset(tools: FfmpegTools, path: string, signal?: AbortSignal): Promise<AssetInfo> {
  const { videoS: _unused, ...info } = await probeFull(tools, path, signal);
  return info;
}

/** Runs ffmpeg with `-progress pipe:1` and reports `out_time_us` against `totalS`. Removes `output` on failure or abort. */
async function encode(
  tools: FfmpegTools,
  args: string[],
  output: string,
  totalS: number,
  onProgress: Progress | undefined,
  signal?: AbortSignal,
): Promise<void> {
  let pending = "";
  const onStdout = (b: Buffer) => {
    pending += b.toString("utf8");
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) {
      const m = /^out_time_us=(\d+)$/.exec(line.trim());
      if (m) onProgress?.(Math.min(Number(m[1]) / 1e6, totalS), totalS);
    }
  };
  try {
    await runTool("ffmpeg", tools.ffmpeg, ["-v", "error", "-y", "-nostdin", "-progress", "pipe:1", "-nostats", ...args, output], signal, onStdout);
  } catch (e) {
    await rm(output, { force: true });
    throw e;
  }
}

/** Checks the written file; removes it and throws when it is too short. */
async function verify(tools: FfmpegTools, output: string, need: "video" | "audio", signal?: AbortSignal): Promise<number> {
  try {
    const info = await probeAsset(tools, output, signal);
    if (!(need === "video" ? info.hasVideo : info.hasAudio)) throw new AssetInvalid(need === "video" ? "File không có hình." : "File không có tiếng.");
    if (info.durationS < ASSET_MIN_S) throw new AssetInvalid(`Quá ngắn (dưới ${ASSET_MIN_S} giây).`);
    return info.durationS;
  } catch (e) {
    await rm(output, { force: true });
    throw e;
  }
}

export const VIDEO_FILTER = `scale=${VIDEO_W}:${VIDEO_H}:force_original_aspect_ratio=increase,crop=${VIDEO_W}:${VIDEO_H},setsar=1,fps=${VIDEO_FPS}`;

/** Source video → 1280x720 30 fps h264 + aac 48k stereo, audio padded/cut to the picture's length. Writes `output` directly. */
export async function normalizeVideo(
  tools: FfmpegTools,
  o: { input: string; output: string; onProgress?: Progress },
  signal?: AbortSignal,
): Promise<{ durationS: number }> {
  const info = await probeFull(tools, o.input, signal);
  if (!info.hasVideo) throw new AssetInvalid("File không có hình.");
  const picS = info.videoS ?? info.durationS;
  if (picS < ASSET_MIN_S) throw new AssetInvalid(`Quá ngắn (dưới ${ASSET_MIN_S} giây).`);
  const args = ["-i", o.input];
  if (!info.hasAudio) args.push("-f", "lavfi", "-i", `anullsrc=r=${MIX_RATE}:cl=stereo`);
  args.push(
    "-map", "0:v:0", "-map", info.hasAudio ? "0:a:0" : "1:a:0",
    "-vf", VIDEO_FILTER,
    "-c:v", "libx264", "-preset", VIDEO_PRESET, "-crf", String(VIDEO_CRF), "-profile:v", "high", "-pix_fmt", "yuv420p",
    "-g", String(VIDEO_GOP), "-keyint_min", String(VIDEO_GOP), "-sc_threshold", "0",
    "-af", "apad",
    "-c:a", "aac", "-b:a", `${ASSET_AUDIO_KBPS}k`, "-ar", String(MIX_RATE), "-ac", "2",
    "-t", picS.toFixed(6),
    "-movflags", "+faststart", "-f", "mp4",
  );
  await encode(tools, args, o.output, picS, o.onProgress, signal);
  return { durationS: await verify(tools, o.output, "video", signal) };
}

/** Any sound → aac 48k stereo m4a. */
export async function normalizeSound(
  tools: FfmpegTools,
  o: { input: string; output: string; onProgress?: Progress },
  signal?: AbortSignal,
): Promise<{ durationS: number }> {
  const info = await probeFull(tools, o.input, signal);
  if (!info.hasAudio) throw new AssetInvalid("File không có tiếng.");
  if (info.durationS < ASSET_MIN_S) throw new AssetInvalid(`Quá ngắn (dưới ${ASSET_MIN_S} giây).`);
  const args = [
    "-i", o.input, "-map", "0:a:0", "-vn",
    "-c:a", "aac", "-b:a", `${ASSET_AUDIO_KBPS}k`, "-ar", String(MIX_RATE), "-ac", "2",
    "-f", "ipod",
  ];
  await encode(tools, args, o.output, info.durationS, o.onProgress, signal);
  return { durationS: await verify(tools, o.output, "audio", signal) };
}

export type RenderInput = {
  workDir: string;
  chapters: { file: string; durationMs: number }[];
  videos: { path: string; durationS: number }[];
  sounds: { path: string; durationS: number }[];
  volume: { voice: number; sound: number; original: number };
  ffmeta: string;
  totalMs: number;
  output: string;
};

/** One `file '...'` line of a concat-demuxer list, path escaped. */
export const concatFileLine = (path: string): string => `file '${path.replace(/'/g, "'\\''")}'\n`;

/** Text of a concat-demuxer list that repeats `items` in order until their total length reaches `totalS`. */
export function loopList(items: { path: string; durationS: number }[], totalS: number): string {
  let out = "ffconcat version 1.0\n";
  if (items.length === 0 || !items.some((i) => i.durationS > 0)) return out;
  let sum = 0;
  for (let i = 0; sum < totalS; i = (i + 1) % items.length) {
    const it = items[i]!;
    out += concatFileLine(it.path);
    sum += it.durationS;
  }
  return out;
}

const sec = (ms: number) => (ms / 1000).toFixed(3);
const vol = (v: number) => (v / 100).toFixed(4);

/** Looped layers follow their timestamps, so a loop seam does not make them drift. */
const LOOPED = `aresample=${MIX_RATE}:async=1:min_hard_comp=0.001:first_pts=0,aformat=channel_layouts=stereo`;

/**
 * `filter_complex` text: voice chapters joined (`lengthsMs` already hold each gap), optionally cut to `window`
 * (sample exact), mixed with the optional layers, output label `[mix]`. A layer with a null input or volume 0 is left out.
 */
export function audioGraph(o: {
  lengthsMs: number[];
  inputs: { original: number | null; sound: number | null; firstChapter: number };
  volume: RenderInput["volume"];
  window?: { offsetMs: number; lengthMs: number };
}): string {
  const n = o.lengthsMs.length;
  const lines: string[] = [];
  for (let i = 0; i < n; i++) {
    const len = sec(o.lengthsMs[i]!);
    lines.push(`[${o.inputs.firstChapter + i}:a]aresample=${MIX_RATE},aformat=channel_layouts=stereo,apad=whole_dur=${len},atrim=0:${len}[c${i}]`);
  }
  const names = Array.from({ length: n }, (_, i) => `[c${i}]`).join("");
  let cut = "";
  if (o.window) {
    const start = Math.round((o.window.offsetMs * MIX_RATE) / 1000);
    const end = start + Math.round((o.window.lengthMs * MIX_RATE) / 1000);
    cut = `,atrim=start_sample=${start}:end_sample=${end},asetpts=PTS-STARTPTS`;
  }
  lines.push(`${names}concat=n=${n}:v=0:a=1${cut},volume=${vol(o.volume.voice)}[voice]`);
  const layers = ["[voice]"];
  if (o.inputs.sound !== null && o.volume.sound > 0) {
    lines.push(`[${o.inputs.sound}:a]${LOOPED},volume=${vol(o.volume.sound)}[bg]`);
    layers.push("[bg]");
  }
  if (o.inputs.original !== null && o.volume.original > 0) {
    lines.push(`[${o.inputs.original}:a]${LOOPED},volume=${vol(o.volume.original)}[orig]`);
    layers.push("[orig]");
  }
  lines.push(`${layers.join("")}amix=inputs=${layers.length}:normalize=0:duration=first,alimiter=limit=0.95[mix]`);
  return `${lines.join(";\n")}\n`;
}

/** Major version from `ffmpeg -version`; null for builds named "git-…", "N-…" or by date. */
export function ffmpegMajor(versionText: string): number | null {
  const m = /version\s+[nN]?(\d+)\./.exec(versionText);
  const major = m ? Number(m[1]) : Number.NaN;
  // A date-stamped snapshot ("2023-12-01-git-…") reads as 2023: not a version number.
  return Number.isInteger(major) && major < 100 ? major : null;
}

/**
 * The option that reads the filter graph from a file. ffmpeg 7 has `-/filter_complex` and deprecates
 * `-filter_complex_script`, which still works in 7 and 8. ffmpeg-static ships 6.1 on Windows, so 6 is the floor.
 * A build with no readable version is asked (`helpText` = `ffmpeg -h full`): the script option while it is listed,
 * `-/filter_complex` once a newer build has dropped it.
 */
export function graphFileOption(versionText: string, helpText?: string): string {
  const major = ffmpegMajor(versionText);
  if (major !== null && major < 6) throw new FfmpegError("Cần ffmpeg 6 trở lên.");
  if (major !== null) return major >= 7 ? "-/filter_complex" : "-filter_complex_script";
  return helpText === undefined || /^\s*-filter_complex_script\b/m.test(helpText) ? "-filter_complex_script" : "-/filter_complex";
}

/** Probe results by binary: path + size + mtime, so a binary replaced at the same path is asked again. */
const graphOptions = new Map<string, string>();

async function graphOptionOf(tools: FfmpegTools, signal?: AbortSignal): Promise<string> {
  const st = await stat(tools.ffmpeg);
  const key = `${tools.ffmpeg}|${st.size}|${st.mtimeMs}`;
  const known = graphOptions.get(key);
  if (known) return known;
  const option = await probeGraphOption(tools, signal);
  graphOptions.set(key, option);
  return option;
}

async function probeGraphOption(tools: FfmpegTools, signal?: AbortSignal): Promise<string> {
  const version = (await runTool("ffmpeg", tools.ffmpeg, ["-version"], signal)).toString("utf8");
  if (ffmpegMajor(version) !== null) return graphFileOption(version);
  const help = (await runTool("ffmpeg", tools.ffmpeg, ["-hide_banner", "-h", "full"], signal)).toString("utf8");
  return graphFileOption(version, help);
}

/** Joins the chapters' voice with looped source video (copied, not re-encoded) into `input.output`. */
export async function renderVideo(
  tools: FfmpegTools,
  input: RenderInput,
  o: { onProgress?: (doneMs: number) => void },
  signal?: AbortSignal,
): Promise<{ durationS: number; chapters: number }> {
  const { workDir, chapters } = input;
  const totalS = input.totalMs / 1000;
  const graphOption = await graphOptionOf(tools, signal);
  const hasSound = input.sounds.length > 0;
  const graph = audioGraph({
    lengthsMs: chapters.map((c, i) => c.durationMs + (i === chapters.length - 1 ? 0 : CHAPTER_GAP_MS)),
    inputs: { original: 0, sound: hasSound ? 1 : null, firstChapter: hasSound ? 2 : 1 },
    volume: input.volume,
  });
  await writeFile(join(workDir, "video.list"), loopList(input.videos, totalS));
  if (hasSound) await writeFile(join(workDir, "sound.list"), loopList(input.sounds, totalS));
  await writeFile(join(workDir, "chapters.ffmeta"), input.ffmeta);
  await writeFile(join(workDir, "graph.txt"), graph);

  const args = ["-v", "error", "-y", "-nostdin", "-f", "concat", "-safe", "0", "-i", "video.list"];
  if (hasSound) args.push("-f", "concat", "-safe", "0", "-i", "sound.list");
  for (const c of chapters) args.push("-i", c.file);
  args.push("-i", "chapters.ffmeta");
  const metaIndex = (hasSound ? 2 : 1) + chapters.length;
  // `:g` only: a bare `-map_metadata -1` also wipes the titles of the chapter marks.
  args.push(
    graphOption, "graph.txt",
    "-map", "0:v", "-map", "[mix]", "-c:v", "copy",
    ...OUT_AAC_ARGS,
    "-map_chapters", String(metaIndex), "-map_metadata:g", "-1",
    "-t", totalS.toFixed(3), "-f", "mp4",
    "-progress", "pipe:1", "-nostats", input.output,
  );
  let pending = "";
  const onStdout = (b: Buffer) => {
    pending += b.toString("utf8");
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) {
      const m = /^out_time_us=(\d+)$/.exec(line.trim());
      if (m) o.onProgress?.(Math.min(Number(m[1]) / 1000, input.totalMs));
    }
  };
  const fail = async (reason: string): Promise<never> => {
    await rm(input.output, { force: true });
    throw new FfmpegError(reason);
  };
  try {
    await runTool("ffmpeg", tools.ffmpeg, args, signal, onStdout, workDir);
  } catch (e) {
    await rm(input.output, { force: true });
    throw e;
  }
  let json: { streams?: { codec_type?: string }[]; chapters?: unknown[]; format?: { duration?: string } };
  try {
    const out = await runTool("ffprobe", tools.ffprobe, ["-v", "error", "-show_streams", "-show_chapters", "-show_format", "-of", "json", input.output], signal);
    json = JSON.parse(out.toString("utf8"));
  } catch (e) {
    await rm(input.output, { force: true });
    throw e;
  }
  const durationS = Number.parseFloat(json.format?.duration ?? "");
  if (!Number.isFinite(durationS) || Math.abs(durationS - totalS) > DURATION_TOLERANCE_S) {
    return fail(`Video dựng ra dài ${Number.isFinite(durationS) ? durationS.toFixed(1) : "?"} giây, lệch so với ${totalS.toFixed(1)} giây dự kiến.`);
  }
  const found = json.chapters?.length ?? 0;
  if (found !== chapters.length) return fail(`Video dựng ra có ${found} mốc chương, cần ${chapters.length}.`);
  const kinds = (json.streams ?? []).map((s) => s.codec_type);
  if (kinds.filter((k) => k === "video").length !== 1 || kinds.filter((k) => k === "audio").length !== 1) {
    return fail("Video dựng ra phải có đúng một luồng hình và một luồng tiếng.");
  }
  return { durationS, chapters: found };
}

/**
 * The first PREVIEW_S seconds (or the whole chapter when shorter) of the mix as mp3, with the same `audioGraph` as a
 * video. Files are read from `workDir` (the chapter path may be relative to it); nothing but the two list files is written.
 */
export async function renderMixPreview(
  tools: FfmpegTools,
  o: {
    workDir: string;
    chapter: { file: string; durationMs: number };
    videos: { path: string; durationS: number }[];
    sounds: { path: string; durationS: number }[];
    volume: RenderInput["volume"];
  },
  signal?: AbortSignal,
): Promise<Buffer> {
  const ms = Math.min(o.chapter.durationMs, PREVIEW_S * 1000);
  const hasSound = o.sounds.length > 0;
  // Input 0 is the source video's own sound, or silence when there is none to use.
  const useOriginal = o.videos.length > 0 && o.volume.original > 0;
  const volume = { ...o.volume, original: useOriginal ? o.volume.original : 0 };
  const graph = audioGraph({
    lengthsMs: [ms],
    inputs: { original: useOriginal ? 0 : null, sound: hasSound ? 1 : null, firstChapter: hasSound ? 2 : 1 },
    volume,
  });
  const args = ["-v", "error", "-nostdin"];
  if (useOriginal) {
    await writeFile(join(o.workDir, "video.list"), loopList(o.videos, ms / 1000));
    args.push("-f", "concat", "-safe", "0", "-i", "video.list");
  } else args.push("-f", "lavfi", "-i", `anullsrc=r=${MIX_RATE}:cl=stereo`);
  if (hasSound) {
    await writeFile(join(o.workDir, "sound.list"), loopList(o.sounds, ms / 1000));
    args.push("-f", "concat", "-safe", "0", "-i", "sound.list");
  }
  args.push("-i", o.chapter.file, "-filter_complex", graph, "-map", "[mix]", "-c:a", "libmp3lame", "-b:a", `${OUT_AUDIO_KBPS}k`, "-t", (ms / 1000).toFixed(3), "-f", "mp3", "pipe:1");
  const data = await runTool("ffmpeg", tools.ffmpeg, args, signal, undefined, o.workDir);
  if (data.length === 0) throw new FfmpegError("Không tạo được bản nghe thử.");
  return data;
}
