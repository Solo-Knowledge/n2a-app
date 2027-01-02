import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { type FfmpegTools, FfmpegError, resolveFfmpeg } from "./media/ffmpeg";
import { partMainPath, partSrtPath, srtPath } from "./output-files";
import { cacheIdentity, ChunkFailed, convert, type ConvertOptions } from "./pipeline";
import { PermanentProviderError, synthesisSettings, TransientProviderError, type SynthesisSettings } from "./providers/base";
import { FAKE_CHARS_PER_SECOND, FakeProvider } from "./providers/fake";
import { chunkParagraphs } from "./text/chunker";
import { cleanText, splitParagraphs } from "./text/paragraphs";

const PHRASE = "PHRASE5";
let tools: FfmpegTools;
let dir: string;
let sleeps: number[];

beforeAll(async () => {
  tools = await resolveFfmpeg();
});
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "n2a-pipeline-"));
  sleeps = [];
  const paras = ["Chương 1: Tận thế trùng sinh"];
  for (let i = 0; i < 30; i++) {
    const marker = i === 5 ? ` ${PHRASE}` : "";
    paras.push(`Đoạn văn số ${i}${marker}, hắn nhìn ra ngoài cửa sổ và thấy Thần Minh trên bầu trời đêm.`);
  }
  writeFileSync(join(dir, "c1.txt"), paras.join("\n\n"), "utf8");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const out = () => join(dir, "out.mp3");

function run(provider: FakeProvider, settings: SynthesisSettings = synthesisSettings("fake-vi"), o: Partial<ConvertOptions> = {}) {
  return convert("c1.txt", "out.mp3", provider, settings, {
    tools,
    cwd: dir,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    ...o,
  });
}

function speakChunks() {
  return chunkParagraphs(splitParagraphs(cleanText(readFileSync(join(dir, "c1.txt"), "utf8"))), 200);
}

function workFiles(): string[] {
  const root = join(dir, ".n2a");
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => statSync(join(root, f)).isFile());
}

const fake = (o: ConstructorParameters<typeof FakeProvider>[0] = {}) => new FakeProvider({ maxChunkChars: 200, ...o });

test("end to end with the fake provider", async () => {
  const result = await run(fake());
  const chunks = speakChunks();
  const expected = chunks.reduce((s, c) => s + Array.from(c.text).length / FAKE_CHARS_PER_SECOND + c.pauseAfterMs / 1000, 0);
  expect(existsSync(result.output)).toBe(true);
  expect(Math.abs(result.durationS - expected)).toBeLessThan(0.5);
  expect(result.chunksTotal).toBe(chunks.length);
  expect(workFiles()).toEqual([]);
  expect(result.output).toBe(out());
  const info = JSON.parse(execFileSync(tools.ffprobe, ["-v", "error", "-show_streams", "-of", "json", out()], { encoding: "utf8" })) as { streams: { codec_name: string }[] };
  expect(info.streams.map((s) => s.codec_name)).toEqual(["mp3"]);
  expect(result.subtitles).toBe(join(dir, "out.srt"));
  expect(readFileSync(srtPath(out()), "utf8")).toContain("-->");
});

test.each([2, 3, 4, 5])("a publish failure at step %i leaves no .part.mp3 or .part.srt", async (step) => {
  const err = await run(fake(), undefined, {
    onPublishStep: (n) => {
      if (n === step) throw new Error(`bước ${n}`);
    },
  }).catch((e) => e);
  expect(err).toBeInstanceOf(Error);
  expect(existsSync(join(dir, "out.part.mp3"))).toBe(false);
  expect(existsSync(join(dir, "out.part.srt"))).toBe(false);
});

test("transient errors are retried with backoff", async () => {
  await run(fake({ failures: { [PHRASE]: [new TransientProviderError("x"), new TransientProviderError("x")] } }));
  expect(sleeps).toEqual([1000, 2000]);
});

test("transient errors exhausted", async () => {
  const p = fake({ failures: { [PHRASE]: Array.from({ length: 4 }, () => new TransientProviderError("x")) } });
  const err = await run(p).catch((e) => e);
  expect(err).toBeInstanceOf(ChunkFailed);
  expect(err.chunkIndex).toBe(speakChunks().find((c) => c.text.includes(PHRASE))!.index);
  expect(err.reason).toBe("x (đã thử 4 lần)");
  expect(existsSync(out())).toBe(false);
  expect(workFiles()).toHaveLength((speakChunks().length - 1) * 2);
});

test("permanent errors are not retried", async () => {
  const p = fake({ failures: { [PHRASE]: Array.from({ length: 4 }, () => new PermanentProviderError("x")) } });
  await expect(run(p)).rejects.toBeInstanceOf(ChunkFailed);
  expect(p.calls.filter((t) => t.includes(PHRASE))).toHaveLength(1);
});

test("truncated audio is retried then fails", async () => {
  const p = fake({ truncate: [PHRASE] });
  const err = await run(p).catch((e) => e);
  expect(err).toBeInstanceOf(ChunkFailed);
  expect(err.reason).toContain("audio ngắn bất thường");
  expect(p.calls.filter((t) => t.includes(PHRASE))).toHaveLength(4);
  expect(err.message).toMatch(/^Đoạn \d+\/\d+ thất bại: /);
});

test("resume uses the cache", async () => {
  await expect(
    run(fake({ failures: { [PHRASE]: Array.from({ length: 4 }, () => new TransientProviderError("x")) } })),
  ).rejects.toBeInstanceOf(ChunkFailed);
  const clean = fake();
  const result = await run(clean);
  expect(result.chunksFromCache).toBe(result.chunksTotal - 1);
  expect(clean.calls).toHaveLength(1);
  expect(clean.calls[0]).toContain(PHRASE);
});

test("onVoiceReady fires once after all chunks, not when a chunk fails", async () => {
  let calls = 0;
  let finished = false;
  const p = run(fake(), undefined, { onVoiceReady: () => { calls++; expect(finished).toBe(false); } });
  await p;
  finished = true;
  expect(calls).toBe(1);
  rmSync(join(dir, ".n2a"), { recursive: true, force: true });
  let failedCalls = 0;
  await expect(
    run(fake({ failures: { [PHRASE]: Array.from({ length: 4 }, () => new TransientProviderError("x")) } }), undefined, { onVoiceReady: () => failedCalls++ }),
  ).rejects.toBeInstanceOf(ChunkFailed);
  expect(failedCalls).toBe(0);
});

test("changing settings invalidates the cache", async () => {
  await run(fake(), synthesisSettings("fake-vi", { rate: 1 }), { keepWork: true });
  const result = await run(fake(), synthesisSettings("fake-vi", { rate: 1.2 }));
  expect(result.chunksFromCache).toBe(0);
});

test("a provider cacheTag is part of the chunk cache key; without one the old key stays", async () => {
  const tagged = (tag: string) => Object.assign(fake(), { cacheTag: tag });
  await run(tagged("a"), undefined, { keepWork: true });
  expect((await run(tagged("b"), undefined, { keepWork: true })).chunksFromCache).toBe(0);
  const again = await run(tagged("b"), undefined, { keepWork: true });
  expect(again.chunksFromCache).toBe(again.chunksTotal);
  // A provider with no tag (Edge) keeps the key it always had: a run without a tag does not reuse tagged audio.
  expect((await run(fake(), undefined, { keepWork: true })).chunksFromCache).toBe(0);
  const plain = await run(fake());
  expect(plain.chunksFromCache).toBe(plain.chunksTotal);
});

test("progress is reported at the start and once per chunk", async () => {
  const seen: [number, number][] = [];
  const result = await run(fake(), undefined, { onProgress: (d, t) => seen.push([d, t]) });
  expect(seen.at(-1)).toEqual([result.chunksTotal, result.chunksTotal]);
  expect(seen[0]).toEqual([0, result.chunksTotal]); // the total first, before any call
  expect(seen).toHaveLength(result.chunksTotal + 1);
});

test("abort mid-run stops, keeps finished chunks, and a rerun uses them", async () => {
  const c = new AbortController();
  let n = 0;
  const p = fake({ onCall: () => ++n === 5 && c.abort() });
  await expect(run(p, undefined, { signal: c.signal })).rejects.toMatchObject({ name: "AbortError" });
  expect(existsSync(out())).toBe(false);
  const result = await run(fake());
  expect(result.chunksFromCache).toBeGreaterThan(0);
});

test("abort during a retry backoff does not call the provider again", async () => {
  const c = new AbortController();
  const p = fake({ failures: { [PHRASE]: [new TransientProviderError("x")] }, maxChunkChars: 200 });
  const err = await run(p, undefined, {
    signal: c.signal,
    concurrency: 1,
    sleep: async (_ms, signal) => {
      c.abort();
      signal?.throwIfAborted();
    },
  }).catch((e) => e);
  expect(err.name).toBe("AbortError");
  expect(p.calls.filter((t) => t.includes(PHRASE))).toHaveLength(1);
});

test("beforeCall runs before every call, retries included, after the backoff", async () => {
  const log: string[] = [];
  let asked = 0;
  const p = fake({ failures: { [PHRASE]: [new TransientProviderError("x")] }, maxChunkChars: 200 });
  await run(p, undefined, {
    sleep: async (ms) => void log.push(`sleep ${ms}`),
    beforeCall: async () => {
      asked++;
      log.push("ask");
    },
  });
  expect(asked).toBe(p.calls.length);
  const i = log.indexOf("sleep 1000");
  expect(i).toBeGreaterThan(-1);
  expect(log[i + 1]).toBe("ask");
});

test("cached chunks do not ask", async () => {
  await run(fake(), undefined, { keepWork: true });
  let asked = 0;
  const r = await run(fake(), undefined, { keepWork: true, beforeCall: async () => void asked++ });
  expect(r.chunksFromCache).toBeGreaterThan(0);
  expect(asked).toBe(0);
});

test("abort while beforeCall waits", async () => {
  const c = new AbortController();
  const p = fake();
  let results = 0;
  const err = await run(p, undefined, {
    signal: c.signal,
    onChunkResult: () => void results++,
    beforeCall: async (signal) => {
      c.abort();
      throw signal.reason;
    },
  }).catch((e) => e);
  expect(err.name).toBe("AbortError");
  expect(p.calls).toHaveLength(0);
  expect(results).toBe(0);
});

test(".part files are never used as cache", async () => {
  await run(fake(), undefined, { keepWork: true });
  const root = join(dir, ".n2a");
  const cached = workFiles().filter((f) => f.endsWith(".wav"));
  renameSync(join(root, cached[0]!), join(root, `${cached[0]}.part`));
  renameSync(join(root, cached[0]!.replace(/wav$/, "json")), join(root, `${cached[0]!.replace(/wav$/, "json")}.part`));
  rmSync(out());
  const result = await run(fake());
  expect(result.chunksFromCache).toBe(result.chunksTotal - 1);
});

test("a stale out.part.mp3 is overwritten", async () => {
  writeFileSync(partMainPath(out()), "garbage");
  await run(fake());
  expect(existsSync(out())).toBe(true);
  expect(existsSync(partMainPath(out()))).toBe(false);
});

test("a merge failure leaves no output", async () => {
  await run(fake(), undefined, { keepWork: true });
  const root = join(dir, ".n2a");
  writeFileSync(join(root, workFiles().find((f) => f.endsWith(".wav"))!), "not audio");
  rmSync(out());
  await expect(run(fake())).rejects.toBeInstanceOf(FfmpegError);
  expect(existsSync(out())).toBe(false);
  expect(existsSync(partMainPath(out()))).toBe(false);
});

test("abort at merge time leaves no output", async () => {
  const c = new AbortController();
  const err = await run(fake(), undefined, {
    signal: c.signal,
    onProgress: (d, t) => d === t && c.abort(),
  }).catch((e) => e);
  expect(err.name).toBe("AbortError");
  expect(existsSync(out())).toBe(false);
  expect(existsSync(partMainPath(out()))).toBe(false);
});

test("an unexpected error stops the remaining chunks", async () => {
  let calls = 0;
  const p = fake({
    onCall: () => {
      calls++;
      if (calls === 1) throw new Error("đĩa đầy");
    },
  });
  await expect(run(p, undefined, { concurrency: 1 })).rejects.toThrow("đĩa đầy");
  expect(calls).toBeLessThan(3);
});

test("cacheIdentity changes with chunk size and cache tag, not with an empty tag", () => {
  const a = cacheIdentity({ maxChunkChars: 1000 });
  expect(a).toMatch(/^[0-9a-f]{16}$/);
  expect(cacheIdentity({ maxChunkChars: 1000 })).toBe(a);
  expect(cacheIdentity({ maxChunkChars: 1000, cacheTag: "" })).toBe(a);
  expect(cacheIdentity({ maxChunkChars: 200 })).not.toBe(a);
  expect(cacheIdentity({ maxChunkChars: 1000, cacheTag: "x" })).not.toBe(a);
});

test("the result names the hash folder of this render", async () => {
  const r = await run(fake(), undefined, { keepWork: true });
  expect(r.workDir).toMatch(/[\\/][0-9a-f]{16}$/);
  expect(existsSync(r.workDir)).toBe(true);
  expect(r.workDir.startsWith(join(dir, ".n2a"))).toBe(true);
});

test("the text sent to the provider is normalized for speech", async () => {
  writeFileSync(join(dir, "c1.txt"), "Tiêu đề\n\nHắn thở dài:\n“Đi thôi.”\n...\nTrời đã tối.", "utf8");
  const provider = fake();
  const sent: string[] = [];
  const synthesize = provider.synthesize.bind(provider);
  provider.synthesize = (text, ...rest) => {
    sent.push(text);
    return synthesize(text, ...rest);
  };
  await run(provider);
  expect(sent.sort()).toEqual(["Hắn thở dài: “Đi thôi.” Trời đã tối.", "Tiêu đề."].sort());
});
