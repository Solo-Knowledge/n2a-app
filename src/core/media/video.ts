// Normalizes source videos and background sounds so every asset has the same format and can be joined with `-c copy`.
// Never imports core/library. Children run through `runTool` (argument arrays, no shell).
import { rm } from "node:fs/promises";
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
export const ASSET_MIN_S = 2;
export const CHAPTER_GAP_MS = 1500;
export const DURATION_TOLERANCE_S = 0.5;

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
