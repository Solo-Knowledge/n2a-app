import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { FAKE_SAMPLE_RATE, silentWav } from "../providers/fake";
import { assemble, FfmpegError, FFmpegMissing, type FfmpegTools, partPath, probeDuration, resolveFfmpeg } from "./ffmpeg";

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

test("assemble includes pauses and creates parent dirs", async () => {
  const a = wav(join(dir, "a.wav"), 1);
  const b = wav(join(dir, "b.wav"), 2);
  const out = join(dir, "a", "b", "out.mp3");
  const duration = await assemble(tools, [{ path: a, pauseMs: 600 }, { path: b, pauseMs: 1500 }], out);
  expect(existsSync(out)).toBe(true);
  expect(existsSync(partPath(out))).toBe(false);
  expect(Math.abs(duration - 5.1)).toBeLessThan(0.1);
  expect(Math.abs((await probeDuration(tools, out)) - 5.1)).toBeLessThan(0.1);
});

test("assemble mixes wav and mp3", async () => {
  const a = wav(join(dir, "a.wav"), 1);
  const src = wav(join(dir, "src.wav"), 1);
  const mp3 = join(dir, "b.mp3");
  execFileSync(tools.ffmpeg, ["-v", "error", "-y", "-i", src, mp3]);
  const duration = await assemble(tools, [{ path: a, pauseMs: 0 }, { path: mp3, pauseMs: 0 }], join(dir, "out.mp3"));
  expect(Math.abs(duration - 2)).toBeLessThan(0.15);
});

test("partPath sits next to the output", () => {
  expect(partPath(join("x", "c1.mp3"))).toBe(join("x", "c1.part.mp3"));
  expect(partPath(join("x", "outdir"))).toBe(join("x", "outdir.part.mp3"));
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

test("a failed encode leaves no output", async () => {
  const bad = join(dir, "bad.wav");
  writeFileSync(bad, "not audio at all");
  const out = join(dir, "out.mp3");
  await expect(assemble(tools, [{ path: bad, pauseMs: 0 }], out)).rejects.toThrow(FfmpegError);
  expect(existsSync(out)).toBe(false);
  expect(existsSync(partPath(out))).toBe(false);
});

test("abort mid-assemble rejects with AbortError and leaves no output", async () => {
  const segs = Array.from({ length: 30 }, (_, i) => ({ path: wav(join(dir, `s${i}.wav`), 1), pauseMs: 0 }));
  const out = join(dir, "out.mp3");
  const c = new AbortController();
  setTimeout(() => c.abort(), 0);
  await expect(assemble(tools, segs, out, c.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(existsSync(out)).toBe(false);
  expect(existsSync(partPath(out))).toBe(false);
});

test("paths with spaces and Vietnamese letters", async () => {
  const sub = join(dir, "thư mục có dấu cách");
  mkdirSync(sub);
  const out = join(sub, "chương 1.mp3");
  await assemble(tools, [{ path: wav(join(sub, "đoạn 1.wav"), 1), pauseMs: 0 }], out);
  expect(existsSync(out)).toBe(true);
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
