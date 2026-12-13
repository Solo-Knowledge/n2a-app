import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { FAKE_SAMPLE_RATE, silentWav } from "../providers/fake";
import { decodeToPcm, encodeAudio, encodeVideo, FFmpegMissing, type FfmpegTools, probeDuration, probeImage, resolveFfmpeg } from "./ffmpeg";

let tools: FfmpegTools;
let dir: string;

beforeAll(async () => {
  tools = await resolveFfmpeg();
});
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "n2a-ffmpeg-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function wav(path: string, seconds: number): string {
  writeFileSync(path, silentWav(Math.round(seconds * FAKE_SAMPLE_RATE), FAKE_SAMPLE_RATE));
  return path;
}

test("probeDuration measures a wav", async () => {
  expect(Math.abs((await probeDuration(tools, wav(join(dir, "a.wav"), 2))) - 2)).toBeLessThan(0.05);
});

test("missing tools raise FFmpegMissing", async () => {
  const none = { env: {}, bundled: async () => ({}), which: () => null };
  await expect(resolveFfmpeg(none)).rejects.toThrow(FFmpegMissing);
  await expect(resolveFfmpeg(none)).rejects.toThrow(/ffmpeg/);
});

test("an env var pointing at a missing file raises FFmpegMissing", async () => {
  const env = { N2A_FFMPEG: join(dir, "nope"), N2A_FFPROBE: tools.ffprobe };
  await expect(resolveFfmpeg({ env, bundled: async () => tools, which: () => null })).rejects.toThrow(FFmpegMissing);
});

test("env var wins over the bundled binary", async () => {
  const fake = wav(join(dir, "my-ffmpeg"), 0);
  const got = await resolveFfmpeg({ env: { N2A_FFMPEG: fake }, bundled: async () => tools, which: () => null });
  expect(got).toEqual({ ffmpeg: fake, ffprobe: tools.ffprobe });
});

test("PATH is the last resort", async () => {
  const got = await resolveFfmpeg({ env: {}, bundled: async () => ({}), which: (n) => (n === "ffmpeg" ? tools.ffmpeg : tools.ffprobe) });
  expect(got).toEqual(tools);
});

test("bundled ffmpeg has the encoders phases 1a and 1b need", () => {
  const out = execFileSync(tools.ffmpeg, ["-hide_banner", "-encoders"]).toString();
  for (const enc of ["libmp3lame", "libx264", "aac"]) expect(out).toMatch(new RegExp(` ${enc} `));
});

test("decodeToPcm lays segments out sample-exactly, with pauses", async () => {
  const a = wav(join(dir, "a.wav"), 1);
  const b = wav(join(dir, "b.wav"), 2);
  const pcm = join(dir, "all.pcm");
  const { layout, totalMs } = await decodeToPcm(tools, [{ path: a, pauseMs: 600 }, { path: b, pauseMs: 1500 }], pcm);
  expect(layout.map((l) => l.startMs)).toEqual([0, 1600]);
  expect(layout.map((l) => l.audioMs)).toEqual([1000, 2000]);
  expect(totalMs).toBe(5100);
  expect(statSync(pcm).size).toBe(5100 * 48);
});

test("decodeToPcm mixes wav and mp3", async () => {
  const a = wav(join(dir, "a.wav"), 1);
  const src = wav(join(dir, "src.wav"), 1);
  const mp3 = join(dir, "b.mp3");
  execFileSync(tools.ffmpeg, ["-v", "error", "-y", "-i", src, mp3]);
  const { totalMs } = await decodeToPcm(tools, [{ path: a, pauseMs: 0 }, { path: mp3, pauseMs: 0 }], join(dir, "all.pcm"));
  expect(Math.abs(totalMs - 2000)).toBeLessThan(150);
});

test("a segment that is not audio fails decoding", async () => {
  const bad = join(dir, "bad.wav");
  writeFileSync(bad, "not audio at all");
  await expect(decodeToPcm(tools, [{ path: bad, pauseMs: 0 }], join(dir, "all.pcm"))).rejects.toThrow(/ffmpeg/);
});

test("abort mid-decode rejects with AbortError", async () => {
  const segs = Array.from({ length: 30 }, (_, i) => ({ path: wav(join(dir, `s${i}.wav`), 1), pauseMs: 0 }));
  const c = new AbortController();
  setTimeout(() => c.abort(), 0);
  await expect(decodeToPcm(tools, segs, join(dir, "all.pcm"), c.signal)).rejects.toMatchObject({ name: "AbortError" });
});

function makeImage(name: string, args: string[]): string {
  const path = join(dir, name);
  execFileSync(tools.ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=400x300:d=1:r=10", ...args, path]);
  return path;
}

function probeStreams(path: string) {
  const out = execFileSync(tools.ffprobe, [
    "-v", "error", "-show_entries", "stream=codec_type,codec_name,pix_fmt,width,height,duration:format=duration", "-of", "json", path,
  ]).toString();
  return JSON.parse(out) as { streams: Record<string, string>[]; format: { duration: string } };
}

const images: [string, () => string | null][] = [
  ["none", () => null],
  ["jpg", () => makeImage("a.jpg", ["-frames:v", "1"])],
  ["png with alpha", () => makeImage("a.png", ["-frames:v", "1", "-vf", "format=rgba,colorchannelmixer=aa=0.5"])],
  ["animated gif", () => makeImage("a.gif", [])],
  ["single-frame gif", () => makeImage("one.gif", ["-frames:v", "1"])],
];

test.each(images)("encodeVideo with %s gives a valid 1280x720 H.264+AAC mp4 of the PCM length", async (_name, make) => {
  const file = make();
  const image = file ? await probeImage(tools, file) : null;
  if (file) expect(image).not.toBeNull();
  const pcm = join(dir, "all.pcm");
  const { totalMs } = await decodeToPcm(tools, [{ path: wav(join(dir, "a.wav"), 2.5), pauseMs: 0 }], pcm);
  const out = join(dir, "out.part.mp4");
  await encodeVideo(tools, { pcm, durationMs: totalMs, image, output: out });
  const info = probeStreams(out);
  const v = info.streams.find((s) => s.codec_type === "video")!;
  const a = info.streams.find((s) => s.codec_type === "audio")!;
  expect(v).toMatchObject({ codec_name: "h264", pix_fmt: "yuv420p", width: 1280, height: 720 });
  expect(a.codec_name).toBe("aac");
  expect(Math.abs(Number(info.format.duration) - totalMs / 1000)).toBeLessThan(0.1);
  expect(Math.abs(Number(a.duration) - totalMs / 1000)).toBeLessThan(0.1);
});

test("probeImage accepts jpg, png, gif by content, even with a wrong extension", async () => {
  const jpg = makeImage("a.jpg", ["-frames:v", "1"]);
  const renamed = join(dir, "photo.txt");
  copyFileSync(jpg, renamed);
  expect((await probeImage(tools, jpg))?.codec).toBe("mjpeg");
  expect((await probeImage(tools, renamed))?.codec).toBe("mjpeg");
  expect((await probeImage(tools, makeImage("a.png", ["-frames:v", "1"])))?.codec).toBe("png");
  expect((await probeImage(tools, makeImage("a.gif", [])))?.codec).toBe("gif");
});

test("probeImage rejects what is not a jpg/png/gif", async () => {
  const txt = join(dir, "a.txt");
  writeFileSync(txt, "xin chào");
  const broken = join(dir, "broken.jpg");
  writeFileSync(broken, Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01]));
  const mp3 = join(dir, "a.mp3");
  execFileSync(tools.ffmpeg, ["-v", "error", "-y", "-i", wav(join(dir, "a.wav"), 1), mp3]);
  const mp3Cover = join(dir, "cover.mp3");
  execFileSync(tools.ffmpeg, ["-v", "error", "-y", "-i", mp3, "-i", makeImage("c.jpg", ["-frames:v", "1"]), "-map", "0", "-map", "1", "-c", "copy", mp3Cover]);
  const video = makeImage("v.mp4", ["-pix_fmt", "yuv420p"]);
  for (const f of [txt, broken, mp3, mp3Cover, video, join(dir, "missing.png"), dir]) {
    expect(await probeImage(tools, f), f).toBeNull();
  }
});

test("paths with spaces and Vietnamese letters", async () => {
  const sub = join(dir, "thư mục có dấu cách");
  mkdirSync(sub);
  const { totalMs } = await decodeToPcm(tools, [{ path: wav(join(sub, "đoạn 1.wav"), 1), pauseMs: 0 }], join(sub, "all.pcm"));
  const out = join(sub, "chương 1.part.mp4");
  await encodeVideo(tools, { pcm: join(sub, "all.pcm"), durationMs: totalMs, image: null, output: out });
  expect(existsSync(out)).toBe(true);
});

test("encodeAudio gives a mono 24 kHz CBR mp3 of the PCM length", async () => {
  const { totalMs } = await decodeToPcm(
    tools,
    [{ path: wav(join(dir, "a.wav"), 2), pauseMs: 300 }, { path: wav(join(dir, "b.wav"), 1), pauseMs: 0 }],
    join(dir, "all.pcm"),
  );
  const out = join(dir, "c.part.mp3");
  await encodeAudio(tools, { pcm: join(dir, "all.pcm"), durationMs: totalMs, output: out });
  const info = JSON.parse(
    execFileSync(tools.ffprobe, ["-v", "error", "-show_streams", "-show_format", "-of", "json", out]).toString(),
  ) as { streams: { codec_name: string; channels: number; sample_rate: string }[]; format: { bit_rate: string; duration: string } };
  const stream = info.streams[0]!;
  const fmt = info.format;
  expect(stream.codec_name).toBe("mp3");
  expect(stream.channels).toBe(1);
  expect(Number(stream.sample_rate)).toBe(24000);
  expect(Math.abs(Number(fmt.bit_rate) - 64000)).toBeLessThan(2000);
  expect(Math.abs(Number(fmt.duration) - totalMs / 1000)).toBeLessThan(0.1);
});

test("tools next to the executable are found before the bundled ones", async () => {
  const ext = process.platform === "win32" ? ".exe" : "";
  const side = join(dir, "bin");
  mkdirSync(side);
  const fakeFfmpeg = join(side, `ffmpeg${ext}`);
  const fakeFfprobe = join(side, `ffprobe${ext}`);
  writeFileSync(fakeFfmpeg, "x");
  writeFileSync(fakeFfprobe, "x");
  const got = await resolveFfmpeg({ env: {}, exeDir: side, bundled: async () => tools, which: () => null });
  expect(got).toEqual({ ffmpeg: fakeFfmpeg, ffprobe: fakeFfprobe });
});

test("env var still wins over the executable's folder", async () => {
  const side = join(dir, "bin");
  mkdirSync(side);
  writeFileSync(join(side, process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"), "x");
  const got = await resolveFfmpeg({ env: { N2A_FFMPEG: tools.ffmpeg }, exeDir: side, bundled: async () => tools, which: () => null });
  expect(got.ffmpeg).toBe(tools.ffmpeg);
});
