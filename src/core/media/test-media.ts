// Test-only helper: builds small media files with ffmpeg's lavfi sources, so no media file is ever committed.
import { runTool, type FfmpegTools } from "./ffmpeg";

export async function makeMedia(
  tools: FfmpegTools,
  path: string,
  o: {
    seconds: number;
    w?: number;
    h?: number;
    fps?: number;
    audio?: "none" | "short" | "full";
    tone?: number;
    /** lavfi source used instead of the tone; it must carry its own sample rate. */
    source?: string;
    /** false makes an audio-only file. */
    video?: boolean;
  },
): Promise<void> {
  const audio = o.audio ?? "full";
  const withVideo = o.video !== false;
  const args = ["-v", "error", "-y"];
  if (withVideo) args.push("-f", "lavfi", "-i", `testsrc2=size=${o.w ?? 320}x${o.h ?? 240}:rate=${o.fps ?? 25}:duration=${o.seconds}`);
  if (audio !== "none") {
    const len = audio === "short" ? 1 : o.seconds;
    args.push("-f", "lavfi", "-i", o.source ?? `sine=frequency=${o.tone ?? 440}:sample_rate=44100:duration=${len}`);
  }
  if (withVideo) args.push("-c:v", "libx264", "-pix_fmt", "yuv420p");
  if (audio !== "none") args.push("-c:a", path.endsWith(".mp3") ? "libmp3lame" : path.endsWith(".wav") ? "pcm_s16le" : "aac");
  args.push("-t", String(o.seconds), path);
  await runTool("ffmpeg", tools.ffmpeg, args);
}
