import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { type FfmpegTools, resolveFfmpeg } from "./ffmpeg";
import { makeMedia } from "./test-media";
import { chapterSpans, ffmetadata } from "./timeline";
import { audioGraph, CHAPTER_GAP_MS, loopList, normalizeSound, normalizeVideo, OUT_AAC_ARGS, PREVIEW_S, renderMixPreview, renderVideo } from "./video";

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
  const base = { lengthsMs: [2500, 2000] };
  const g = audioGraph({ ...base, inputs: { original: 0, sound: null, firstChapter: 1 }, volume: vol });
  expect(g).not.toContain("[0:a]");
  expect(g).toContain("amix=inputs=1:normalize=0:duration=first");
  expect(g).toContain("alimiter");
  const g2 = audioGraph({ ...base, inputs: { original: 0, sound: 1, firstChapter: 2 }, volume: { voice: 100, sound: 25, original: 50 } });
  expect(g2).toContain("amix=inputs=3:normalize=0:duration=first");
  expect(g2).toContain("[0:a]");
  expect(g2).toContain("[1:a]");
  expect(g2).toContain("apad=whole_dur=2.500,atrim=0:2.500");
  expect(g2).toContain("apad=whole_dur=2.000,atrim=0:2.000");
});

test("audioGraph cuts the joined voice to the window, sample exact", () => {
  const g = audioGraph({ lengthsMs: [2500, 2000], inputs: { original: null, sound: null, firstChapter: 0 }, volume: vol, window: { offsetMs: 64, lengthMs: 1000 } });
  expect(g).toContain("atrim=start_sample=3072:end_sample=51072,asetpts=PTS-STARTPTS");
});

test("looped layers follow timestamps so they do not drift on every loop", () => {
  const g = audioGraph({ lengthsMs: [2000], inputs: { original: 0, sound: 1, firstChapter: 2 }, volume: { voice: 100, sound: 25, original: 50 } });
  expect(g.match(/aresample=48000:async=1:min_hard_comp=0\.001:first_pts=0/g)).toHaveLength(2);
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
    chapters: { start_time: string; tags?: { title?: string } }[];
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
  expect(p.chapters.map((c) => c.tags?.title)).toEqual(["Chương 1", "Chương 2", "Chương 3"]);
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

test("the mix is encoded with the default AAC coder", () => {
  expect(OUT_AAC_ARGS.join(" ")).toBe("-c:a aac -b:a 160k -ar 48000 -ac 2");
});

// A pure tone is far slower to encode than real sound, so the timing uses a voice-like source (syllables, pauses) and noise as rain.
const SPEECH =
  "aevalsrc='(0.25*sin(2*PI*(140+25*sin(2*PI*0.7*t))*t)+0.12*sin(2*PI*(700+200*sin(2*PI*2.3*t))*t)+0.08*(random(0)-0.5))*pow(abs(sin(2*PI*2.1*t)),0.7)*lt(mod(t,4.1),3.5)':s=24000";
const RAIN = "anoisesrc=r=48000:a=0.2:c=pink";

test.skipIf(!process.env.N2A_PERF)("perf: 4 hours, 20 chapters, 2 videos, 1 sound", async () => {
  const root = dir;
  const work = join(root, "work");
  mkdirSync(work);
  await makeMedia(tools, join(work, "base.mp3"), { seconds: 720, video: false, source: SPEECH });
  const names: string[] = [];
  for (let i = 0; i < 20; i++) {
    const n = `c${i}.mp3`;
    copyFileSync(join(work, "base.mp3"), join(work, n));
    names.push(n);
  }
  const videos: { path: string; durationS: number }[] = [];
  for (let i = 0; i < 2; i++) {
    const src = join(root, `v-src${i}.mp4`);
    await makeMedia(tools, src, { seconds: 60, tone: 440 + i * 100 });
    const v = join(root, `v${i}.mp4`);
    videos.push({ path: v, durationS: (await normalizeVideo(tools, { input: src, output: v })).durationS });
  }
  const sndSrc = join(root, "s-src.wav");
  await makeMedia(tools, sndSrc, { seconds: 120, video: false, source: RAIN });
  const snd = join(root, "s.m4a");
  const sounds = [{ path: snd, durationS: (await normalizeSound(tools, { input: sndSrc, output: snd })).durationS }];
  const { spans, totalMs } = chapterSpans(names.map((_, i) => ({ title: `C${i}`, durationMs: 720000 })));
  const t0 = Date.now();
  await renderVideo(
    tools,
    { workDir: work, chapters: names.map((file) => ({ file, durationMs: 720000 })), videos, sounds, volume: vol, ffmeta: ffmetadata(spans), totalMs, output: join(work, "out.mp4") },
    {},
  );
  const seconds = (Date.now() - t0) / 1000;
  console.log(`perf: 4h video rendered in ${seconds.toFixed(1)} s`);
  expect(seconds).toBeLessThanOrEqual(300);
}, 1_200_000);

describe("renderMixPreview", () => {
  const preview = async (root: string, secs: number, o: { videos: boolean; sound: boolean; original: number }) => {
    const s = await setup(root, [secs]);
    const buf = await renderMixPreview(tools, {
      workDir: s.work,
      chapter: { file: s.names[0]!, durationMs: s.durations[0]! },
      videos: o.videos ? s.videos : [],
      sounds: o.sound ? s.sounds : [],
      volume: { voice: 100, sound: 25, original: o.original },
    });
    const out = join(root, "preview.mp3");
    writeFileSync(out, buf);
    return probe(out);
  };

  test("a long chapter gives 30 s of mp3", async () => {
    const p = await preview(dir, 40, { videos: true, sound: true, original: 0 });
    expect(p.streams.find((x) => x.codec_type === "audio")!.codec_name).toBe("mp3");
    expect(Math.abs(Number(p.format.duration) - PREVIEW_S)).toBeLessThan(0.2);
  }, 60_000);

  test("a chapter shorter than 30 s gives its own length", async () => {
    const p = await preview(dir, 5, { videos: true, sound: true, original: 0 });
    expect(Math.abs(Number(p.format.duration) - 5)).toBeLessThan(0.2);
  });

  test("original > 0 without any source video still renders", async () => {
    const p = await preview(dir, 5, { videos: false, sound: false, original: 50 });
    expect(Math.abs(Number(p.format.duration) - 5)).toBeLessThan(0.2);
  });

  test("preview works in a path with ' and Vietnamese letters", async () => {
    const root = join(dir, "Hà'n Việt");
    mkdirSync(root);
    const p = await preview(root, 4, { videos: true, sound: true, original: 50 });
    expect(Math.abs(Number(p.format.duration) - 4)).toBeLessThan(0.2);
  });
});
