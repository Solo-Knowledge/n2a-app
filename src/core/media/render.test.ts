import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { type FfmpegTools, resolveFfmpeg } from "./ffmpeg";
import { makeMedia } from "./test-media";
import { chapterSpans, ffmetadata } from "./timeline";
import { audioGraph, CHAPTER_GAP_MS, loopList, normalizeSound, normalizeVideo, renderVideo } from "./video";

let tools: FfmpegTools;
let dir: string;
beforeAll(async () => {
  tools = await resolveFfmpeg();
});
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "n2a-render-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const vol = { voice: 100, sound: 25, original: 0 };

test("loopList repeats in order until the total is reached", () => {
  const l = loopList([{ path: "a", durationS: 4 }, { path: "b", durationS: 4 }], 10);
  expect(l.split("\n").filter((x) => x.startsWith("file"))).toEqual(["file 'a'", "file 'b'", "file 'a'"]);
});

test("loopList quotes a single quote", () => {
  expect(loopList([{ path: "/x/Hà'n/a.mp4", durationS: 4 }], 1)).toContain("file '/x/Hà'\\''n/a.mp4'");
});

test("audioGraph leaves out layers with volume 0 or missing", () => {
  const base = { chapters: 2, durationsMs: [1000, 2000], gapMs: 1500 };
  const g = audioGraph({ ...base, volume: vol, hasSound: false });
  expect(g).not.toContain("[0:a]");
  expect(g).toContain("amix=inputs=1:normalize=0:duration=first");
  expect(g).toContain("alimiter");
  const g2 = audioGraph({ ...base, volume: { voice: 100, sound: 25, original: 50 }, hasSound: true });
  expect(g2).toContain("amix=inputs=3:normalize=0:duration=first");
  expect(g2).toContain("[0:a]");
  expect(g2).toContain("[1:a]");
  expect(g2).toContain("apad=whole_dur=2.500,atrim=0:2.500");
  expect(g2).toContain("apad=whole_dur=2.000,atrim=0:2.000");
});

async function setup(root: string, secs: number[]) {
  const work = join(root, "work");
  mkdirSync(work, { recursive: true });
  const names: string[] = [];
  for (let i = 0; i < secs.length; i++) {
    const n = `c${i + 1}.mp3`;
    await makeMedia(tools, join(work, n), { seconds: secs[i]!, video: false, tone: 300 + i * 100 });
    names.push(n);
  }
  const videos: { path: string; durationS: number }[] = [];
  for (let i = 0; i < 2; i++) {
    const src = join(root, `v${i}-src.mp4`);
    await makeMedia(tools, src, { seconds: 2, tone: 500 });
    const out = join(root, `v${i}.mp4`);
    videos.push({ path: out, durationS: (await normalizeVideo(tools, { input: src, output: out })).durationS });
  }
  const ssrc = join(root, "s-src.wav");
  await makeMedia(tools, ssrc, { seconds: 2, video: false });
  const sout = join(root, "s.m4a");
  const sounds = [{ path: sout, durationS: (await normalizeSound(tools, { input: ssrc, output: sout })).durationS }];
  const { spans, totalMs } = chapterSpans(secs.map((s, i) => ({ title: `Chương ${i + 1}`, durationMs: s * 1000 })));
  return { work, names, videos, sounds, spans, totalMs, durations: secs.map((s) => s * 1000) };
}

const probe = (p: string) =>
  JSON.parse(execFileSync(tools.ffprobe, ["-v", "error", "-show_streams", "-show_chapters", "-show_format", "-of", "json", p]).toString()) as {
    streams: { codec_type: string; codec_name: string; nb_frames?: string }[];
    chapters: { start_time: string }[];
    format: { duration: string };
  };

test("3 chapters + 2 short sources loop to the voice length with 3 chapter marks", async () => {
  const s = await setup(dir, [3.1, 3.2, 3.3]);
  const output = join(s.work, "out.part.mp4");
  const progress: number[] = [];
  const r = await renderVideo(
    tools,
    {
      workDir: s.work,
      chapters: s.names.map((file, i) => ({ file, durationMs: s.durations[i]! })),
      videos: s.videos,
      sounds: s.sounds,
      volume: vol,
      ffmeta: ffmetadata(s.spans),
      totalMs: s.totalMs,
      output,
    },
    { onProgress: (ms) => progress.push(ms) },
  );
  expect(r.chapters).toBe(3);
  expect(Math.abs(r.durationS - s.totalMs / 1000)).toBeLessThanOrEqual(0.5);
  const p = probe(output);
  expect(p.chapters.map((c) => Number(c.start_time))).toEqual(s.spans.map((x) => x.startMs / 1000));
  const v = p.streams.find((x) => x.codec_type === "video")!;
  expect(v.codec_name).toBe("h264");
  expect(Math.abs(Number(v.nb_frames) - 30 * (s.totalMs / 1000))).toBeLessThanOrEqual(30);
  expect(CHAPTER_GAP_MS).toBe(1500);
  expect(progress.length).toBeGreaterThan(0);
});

test("workDir and source paths with ' and Vietnamese letters work", async () => {
  const root = join(dir, "Hà'n Việt");
  mkdirSync(root);
  const s = await setup(root, [2.5, 2.5]);
  const output = join(s.work, "out.part.mp4");
  const r = await renderVideo(
    tools,
    {
      workDir: s.work,
      chapters: s.names.map((file, i) => ({ file, durationMs: s.durations[i]! })),
      videos: s.videos,
      sounds: [],
      volume: vol,
      ffmeta: ffmetadata(s.spans),
      totalMs: s.totalMs,
      output,
    },
    {},
  );
  expect(r.chapters).toBe(2);
  expect(existsSync(output)).toBe(true);
});

test("abort removes the output", async () => {
  const s = await setup(dir, [3, 3]);
  const output = join(s.work, "out.part.mp4");
  const ac = new AbortController();
  const run = renderVideo(
    tools,
    {
      workDir: s.work,
      chapters: s.names.map((file, i) => ({ file, durationMs: s.durations[i]! })),
      videos: s.videos,
      sounds: s.sounds,
      volume: vol,
      ffmeta: ffmetadata(s.spans),
      totalMs: s.totalMs,
      output,
    },
    {},
    ac.signal,
  );
  ac.abort();
  await expect(run).rejects.toBeDefined();
  expect(existsSync(output)).toBe(false);
});

test.skipIf(!process.env.N2A_PERF)("perf: one hour of 60 chapters", async () => {
  const root = dir;
  const work = join(root, "work");
  mkdirSync(work);
  await makeMedia(tools, join(work, "base.mp3"), { seconds: 60, video: false });
  const names: string[] = [];
  for (let i = 0; i < 60; i++) {
    const n = `c${i}.mp3`;
    writeFileSync(join(work, n), execFileSync("cat", [join(work, "base.mp3")]));
    names.push(n);
  }
  const src = join(root, "v-src.mp4");
  await makeMedia(tools, src, { seconds: 10 });
  const v = join(root, "v.mp4");
  const vd = (await normalizeVideo(tools, { input: src, output: v })).durationS;
  const { spans, totalMs } = chapterSpans(names.map((_, i) => ({ title: `C${i}`, durationMs: 60000 })));
  const t0 = Date.now();
  await renderVideo(
    tools,
    { workDir: work, chapters: names.map((file) => ({ file, durationMs: 60000 })), videos: [{ path: v, durationS: vd }], sounds: [], volume: vol, ffmeta: ffmetadata(spans), totalMs, output: join(work, "out.mp4") },
    {},
  );
  console.log(`perf: 1h video rendered in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}, 600000);
