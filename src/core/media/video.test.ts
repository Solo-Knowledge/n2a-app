import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { type FfmpegTools, resolveFfmpeg } from "./ffmpeg";
import { makeMedia } from "./test-media";
import { AssetInvalid, ffmpegMajor, graphFileOption, normalizeSound, normalizeVideo, probeAsset, VIDEO_GOP } from "./video";

let tools: FfmpegTools;
let dir: string;
beforeAll(async () => {
  tools = await resolveFfmpeg();
});
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "n2a-video-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

type Stream = { codec_type: string; codec_name: string; width?: number; height?: number; pix_fmt?: string; r_frame_rate?: string; sample_rate?: string; channels?: number; duration?: string };
function streams(path: string): Stream[] {
  const out = execFileSync(tools.ffprobe, ["-v", "error", "-show_streams", "-of", "json", path]).toString();
  return (JSON.parse(out) as { streams: Stream[] }).streams;
}
const dur = (s: Stream) => Number(s.duration);

async function norm(name: string, o: Parameters<typeof makeMedia>[2]): Promise<string> {
  const src = join(dir, `${name}-src.mp4`);
  await makeMedia(tools, src, o);
  const out = join(dir, `${name}.mp4`);
  await normalizeVideo(tools, { input: src, output: out });
  return out;
}

test("normalizeVideo makes 1280x720 30fps h264 + aac 48k stereo of the same length", async () => {
  const src = join(dir, "s.mp4");
  await makeMedia(tools, src, { seconds: 3, w: 640, h: 480, fps: 25, audio: "full" });
  const out = join(dir, "o.mp4");
  const r = await normalizeVideo(tools, { input: src, output: out });
  const [v, a] = [streams(out).find((s) => s.codec_type === "video")!, streams(out).find((s) => s.codec_type === "audio")!];
  expect([v.width, v.height, v.r_frame_rate, v.codec_name, v.pix_fmt]).toEqual([1280, 720, "30/1", "h264", "yuv420p"]);
  expect([a.codec_name, a.sample_rate, a.channels]).toEqual(["aac", "48000", 2]);
  expect(Math.abs(r.durationS - 3)).toBeLessThan(0.1);
  expect(Math.abs((await probeAsset(tools, out)).durationS - 3)).toBeLessThan(0.1);
});

test("a portrait source without sound is cropped to 1280x720 and gets a silent track as long as the picture", async () => {
  const out = await norm("p", { seconds: 3, w: 720, h: 1280, audio: "none" });
  const s = streams(out);
  const v = s.find((x) => x.codec_type === "video")!;
  const a = s.find((x) => x.codec_type === "audio")!;
  expect([v.width, v.height]).toEqual([1280, 720]);
  expect(Math.abs(dur(a) - dur(v))).toBeLessThanOrEqual(1 / 30);
});

test("sound shorter than the picture is padded to the picture's length", async () => {
  const out = await norm("sh", { seconds: 3, audio: "short" });
  const s = streams(out);
  expect(Math.abs(dur(s.find((x) => x.codec_type === "audio")!) - dur(s.find((x) => x.codec_type === "video")!))).toBeLessThanOrEqual(1 / 30);
});

test("every normalized file starts with a key frame and has a key frame every 60 frames", async () => {
  const out = await norm("k", { seconds: 6, audio: "full" });
  const j = JSON.parse(
    execFileSync(tools.ffprobe, ["-v", "error", "-select_streams", "v", "-show_frames", "-show_entries", "frame=key_frame", "-of", "json", out]).toString(),
  ) as { frames: { key_frame: number }[] };
  expect(j.frames.length).toBeGreaterThan(VIDEO_GOP);
  j.frames.forEach((f, i) => expect(f.key_frame).toBe(i % VIDEO_GOP === 0 ? 1 : 0));
});

test("two normalized files concat with -c copy without errors", async () => {
  const a = await norm("a", { seconds: 3, w: 640, h: 480, audio: "full" });
  const b = await norm("b", { seconds: 4, w: 720, h: 1280, audio: "none" });
  const list = join(dir, "list.txt");
  writeFileSync(list, `file '${a}'\nfile '${b}'\n`);
  const out = join(dir, "cat.mp4");
  execFileSync(tools.ffmpeg, ["-v", "error", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", out]);
  expect(Math.abs((await probeAsset(tools, out)).durationS - 7)).toBeLessThan(0.2);
});

test("normalizeSound turns an mp3 into aac 48k stereo m4a", async () => {
  const src = join(dir, "s.mp3");
  await makeMedia(tools, src, { seconds: 3, video: false, audio: "full" });
  const out = join(dir, "o.m4a");
  const r = await normalizeSound(tools, { input: src, output: out });
  const s = streams(out);
  expect(s).toHaveLength(1);
  expect([s[0]!.codec_type, s[0]!.codec_name, s[0]!.sample_rate, s[0]!.channels]).toEqual(["audio", "aac", "48000", 2]);
  expect(Math.abs(r.durationS - 3)).toBeLessThan(0.15);
});

test("rejects: no picture, too short, not media", async () => {
  const mp3 = join(dir, "a.mp3");
  await makeMedia(tools, mp3, { seconds: 3, video: false });
  const short = join(dir, "short.mp4");
  await makeMedia(tools, short, { seconds: 1 });
  const junk = join(dir, "junk.mp4");
  writeFileSync(junk, "not media at all");
  const shortSound = join(dir, "short.mp3");
  await makeMedia(tools, shortSound, { seconds: 1, video: false });
  const silent = join(dir, "silent.mp4");
  await makeMedia(tools, silent, { seconds: 3, audio: "none" });
  const out = join(dir, "out.mp4");
  const cases: [() => Promise<unknown>, string][] = [
    [() => normalizeVideo(tools, { input: mp3, output: out }), "File không có hình."],
    [() => normalizeVideo(tools, { input: short, output: out }), "Quá ngắn (dưới 2 giây)."],
    [() => normalizeVideo(tools, { input: junk, output: out }), "Không đọc được file."],
    [() => normalizeSound(tools, { input: junk, output: join(dir, "o.m4a") }), "Không đọc được file."],
    [() => normalizeSound(tools, { input: silent, output: join(dir, "o.m4a") }), "File không có tiếng."],
    [() => normalizeSound(tools, { input: shortSound, output: join(dir, "o.m4a") }), "Quá ngắn (dưới 2 giây)."],
  ];
  for (const [fn, msg] of cases) {
    const e = await fn().then(() => null, (x: unknown) => x);
    expect(e).toBeInstanceOf(AssetInvalid);
    expect((e as Error).message).toBe(msg);
  }
  expect(existsSync(out)).toBe(false);
  expect(existsSync(join(dir, "o.m4a"))).toBe(false);
  expect(readdirSync(dir).filter((f) => f.includes(".part"))).toEqual([]);
});

test("abort stops the encode and leaves no output", async () => {
  const src = join(dir, "long.mp4");
  await makeMedia(tools, src, { seconds: 20, w: 640, h: 360, audio: "full" });
  const out = join(dir, "o.mp4");
  const ac = new AbortController();
  const p = normalizeVideo(tools, { input: src, output: out, onProgress: () => ac.abort() }, ac.signal);
  await expect(p).rejects.toSatisfy((e: unknown) => !(e instanceof AssetInvalid));
  expect(existsSync(out)).toBe(false);
}, 60_000);

test("ffmpegMajor reads release builds and ignores git, N- and date-stamped builds", () => {
  expect(ffmpegMajor("ffmpeg version 7.0.2-static https://johnvansickle.com/ffmpeg/")).toBe(7);
  expect(ffmpegMajor("ffmpeg version 6.1.1-essentials_build-www.gyan.dev Copyright")).toBe(6);
  expect(ffmpegMajor("ffmpeg version n8.0.1 Copyright")).toBe(8);
  expect(ffmpegMajor("ffmpeg version N-112345-gabc Copyright")).toBeNull();
  expect(ffmpegMajor("ffmpeg version git-2024-01-01-abc Copyright")).toBeNull();
  expect(ffmpegMajor("ffmpeg version 2023-12-01-git-abc-full_build-www.gyan.dev")).toBeNull();
});

test("graphFileOption: -/filter_complex from 7, -filter_complex_script for 6 and unknown, error below 6", () => {
  expect(graphFileOption("ffmpeg version 7.0.2-static")).toBe("-/filter_complex");
  expect(graphFileOption("ffmpeg version 8.0.1-3ubuntu2")).toBe("-/filter_complex");
  expect(graphFileOption("ffmpeg version 6.1.1-essentials_build-www.gyan.dev")).toBe("-filter_complex_script");
  expect(graphFileOption("ffmpeg version 2023-12-01-git-abc")).toBe("-filter_complex_script");
  expect(() => graphFileOption("ffmpeg version 5.1.2")).toThrow("Cần ffmpeg 6 trở lên.");
});

test("graphFileOption for a build with no version number follows what ffmpeg -h full lists", () => {
  const listed = "Advanced options:\n-filter_complex graph_description  create a complex filtergraph\n-filter_complex_script filename  deprecated\n";
  const dropped = "Advanced options:\n-filter_complex graph_description  create a complex filtergraph\n";
  expect(graphFileOption("ffmpeg version N-123456-gabc", listed)).toBe("-filter_complex_script");
  expect(graphFileOption("ffmpeg version N-123456-gabc", dropped)).toBe("-/filter_complex");
});

test("graphFileOption on the real bundled ffmpeg -h full agrees with its version", async () => {
  // The Windows build prints over 1 MB of help: past execFileSync's default maxBuffer.
  const help = execFileSync(tools.ffmpeg, ["-hide_banner", "-h", "full"], { maxBuffer: 64 * 1024 * 1024 }).toString("utf8");
  const version = execFileSync(tools.ffmpeg, ["-version"]).toString("utf8");
  expect(/^\s*-filter_complex_script\b/m.test(help)).toBe(true);
  expect(["-/filter_complex", "-filter_complex_script"]).toContain(graphFileOption(version));
});
