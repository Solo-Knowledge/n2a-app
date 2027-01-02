// Orchestration: read → split → synthesize each chunk (retries, coverage check, cache) → assemble.
import { createHash } from "node:crypto";
import { mkdir, open, readdir, readFile, rename, rm, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { decodeFile, decodeToPcm, encodeAudio, FfmpegError, type FfmpegTools, probeDuration } from "./media/ffmpeg";
import { type PauseLevel, type PauseMark, type Pauses, shapePauses, type ShapedSegment, type VoiceSegment } from "./media/pauses";
import { publishPair, srtPath } from "./output-files";
import { buildCues, formatSrt } from "./subtitles/srt";
import { alignSentences, timeChunk, type TimedSentence } from "./subtitles/timeline";
import {
  cacheKeyPart,
  PermanentProviderError,
  type ProviderSentence,
  type SynthesisSettings,
  TransientProviderError,
  type TTSProvider,
} from "./providers/base";
import { type Chunk, CHUNKER_VERSION, chunkParagraphs, contentSignature, LONG_PAUSE_MS, PARAGRAPH_PAUSE_MS } from "./text/chunker";
import { limiter } from "./limiter";
import { loadText } from "./text/loader";
import { normalizeForSpeech } from "./text/normalize";
import { cleanText, endsSentence, splitParagraphs } from "./text/paragraphs";
import { speechParagraphs } from "./text/speech";

export const CHARS_PER_SECOND = 11.5; // letters+digits per second, measured with edge (god-eater-chapter1, 2026-11-30)
export const MIN_COVERAGE = 0.4;
export const MIN_CHECK_CHARS = 20;

export class ChunkFailed extends Error {
  override name = "ChunkFailed";
  constructor(
    readonly chunkIndex: number,
    readonly total: number,
    readonly reason: string,
  ) {
    super(`Đoạn ${chunkIndex + 1}/${total} thất bại: ${reason}`);
  }
}

class CoverageError extends Error {}

export type ConvertResult = {
  /** The hash folder under the work root that held this render's chunks (what `keepWork` leaves behind). */
  workDir: string;
  output: string;
  subtitles: string;
  durationS: number;
  chunksTotal: number;
  chunksFromCache: number;
  /** Chunks whose subtitles were split by the pipeline (no provider timing, or alignment failed). */
  chunksSelfSplit: number;
};

const CACHE_FORMAT_VERSION = 1;

/** Reads the `.json` beside a cached audio file. `undefined` = missing or unreadable (the chunk is re-read). */
async function readTimingCache(path: string): Promise<{ sentences: ProviderSentence[] | null } | undefined> {
  try {
    const j = JSON.parse(await readFile(path, "utf8")) as { v?: unknown; sentences?: unknown };
    if (j.v !== CACHE_FORMAT_VERSION) return undefined;
    if (j.sentences === null) return { sentences: null };
    if (!Array.isArray(j.sentences)) return undefined;
    for (const s of j.sentences) {
      if (typeof s?.text !== "string" || !Number.isFinite(s.offsetMs) || !Number.isFinite(s.durationMs)) return undefined;
    }
    return { sentences: j.sentences as ProviderSentence[] };
  } catch {
    return undefined;
  }
}

export type ConvertOptions = {
  tools: FfmpegTools;
  /** Base for relative input/output paths and for the default work root. Default: process.cwd(). */
  cwd?: string;
  /** Default: <cwd>/.n2a */
  workRoot?: string;
  keepWork?: boolean;
  /** How many chunks go to the provider at once; a function is read again whenever a slot frees. Default 2. */
  concurrency?: number | (() => number);
  /** Awaited before EVERY provider call, retries included (after the backoff). A rejection other than an abort stops the run. */
  beforeCall?: (signal: AbortSignal) => Promise<void>;
  maxRetries?: number;
  backoffMs?: number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
  /** Called before each of the 5 steps that write the mp3 + srt pair (tests inject failures). */
  onPublishStep?: (step: number) => void | Promise<void>;
  /**
   * Outcome of every chunk that went to the provider (cache hits are not reported): "ok", "permanent"
   * (rejected, never retried) or "transient" (still failing after all retries). The library uses it to detect a blocked service.
   */
  onChunkResult?: (outcome: "ok" | "permanent" | "transient") => void;
  /** The reading the user edited by hand, made from the loaded text (`core/text/speech.ts`). Absent: the automatic one. */
  speech?: (raw: string) => string[];
  /** Called once when every chunk has its audio and none failed, before the audio is merged (the library records "voice complete"). */
  onVoiceReady?: () => void;
  /** Shorten the silences of the merged audio to these levels. Absent or null: as the provider read it. */
  pauses?: Pauses | null;
};

type Seg = { path: string; pauseMs: number; after: PauseLevel | null };

/** Sentence marks of a chunk, or null when the provider's timing does not fit its text. */
function marksOf(c: Chunk, sentences: ProviderSentence[] | null): PauseMark[] | null {
  const aligned = sentences && sentences.length > 0 ? alignSentences(c.text, sentences) : null;
  if (!aligned) return null;
  const marks: PauseMark[] = [];
  let pos = 0;
  for (let i = 0; i + 1 < aligned.length; i++) {
    const slice = Array.from(aligned[i]!.text);
    pos += slice.length;
    let end = pos;
    for (let k = slice.length - 1; k >= 0 && /\s/u.test(slice[k]!); k--) end--;
    const a = aligned[i]!.sentence;
    marks.push({
      fromMs: a.offsetMs + a.durationMs,
      toMs: aligned[i + 1]!.sentence.offsetMs,
      level: c.paragraphEnds.includes(end) ? "paragraph" : "sentence",
    });
  }
  return marks;
}

const sha16 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex").slice(0, 16);

/** What decides whether a chapter's cached chunks are still reused: chunk size, the provider's cache tag and the chunker version. */
export function cacheIdentity(p: { maxChunkChars: number; cacheTag?: string }): string {
  return sha16(JSON.stringify({ m: p.maxChunkChars, t: p.cacheTag ?? "", c: CHUNKER_VERSION }));
}

const defaultSleep = (ms: number, signal?: AbortSignal) => delay(ms, undefined, { signal });

function isAbort(e: unknown, signal?: AbortSignal): boolean {
  return signal?.aborted === true || (e instanceof Error && e.name === "AbortError");
}

export async function convert(
  input: string,
  output: string,
  provider: TTSProvider,
  settings: SynthesisSettings,
  o: ConvertOptions,
): Promise<ConvertResult> {
  const { tools } = o;
  // `signal` also stops the other chunks after an unexpected error (e.g. disk full), like asyncio.gather.
  const stop = new AbortController();
  const signal = o.signal ? AbortSignal.any([o.signal, stop.signal]) : stop.signal;
  let unexpected: { error: unknown } | undefined;
  const cwd = o.cwd ?? process.cwd();
  const maxRetries = o.maxRetries ?? 3;
  const backoffMs = o.backoffMs ?? 1000;
  const sleep = o.sleep ?? defaultSleep;
  signal?.throwIfAborted();

  const raw = await loadText(resolve(cwd, input), input);
  const cleaned = cleanText(raw);
  const paragraphs = o.speech ? speechParagraphs(o.speech(raw)) : normalizeForSpeech(splitParagraphs(cleaned));
  const chunks = chunkParagraphs(paragraphs, provider.maxChunkChars);
  const work = join(o.workRoot ?? join(cwd, ".n2a"), sha16(cleaned));
  await mkdir(work, { recursive: true });
  const existing = await readdir(work);

  const speak = chunks.filter((c) => c.speak);
  const total = speak.length;
  const files = new Map<number, string>();
  const timings = new Map<number, ProviderSentence[] | null>();
  const failures = new Map<number, string>();
  let fromCache = 0;
  let done = 0;
  const report = () => o.onProgress?.(++done, total);
  const limit = limiter(o.concurrency ?? 2);
  // The total is known before the first call, which may wait long for the provider's limit.
  if (total > 0) o.onProgress?.(0, total);

  async function checkCoverage(path: string, chunk: Chunk): Promise<void> {
    const chars = Array.from(contentSignature(chunk.text)).length;
    if (chars < MIN_CHECK_CHARS) return;
    let actual: number;
    try {
      actual = await probeDuration(tools, path, signal);
    } catch (e) {
      if (isAbort(e, signal) || !(e instanceof FfmpegError)) throw e;
      throw new CoverageError("audio không hợp lệ");
    }
    const expected = chars / (CHARS_PER_SECOND * settings.rate);
    if (actual < MIN_COVERAGE * expected) {
      throw new CoverageError(
        `audio ngắn bất thường (${actual.toFixed(1)}s, dự kiến khoảng ${expected.toFixed(1)}s)`,
      );
    }
  }

  async function synth(chunk: Chunk): Promise<void> {
    const prefix = `${String(chunk.index).padStart(5, "0")}-${sha16(`${provider.name}\0${provider.cacheTag ? `${provider.cacheTag}\0` : ""}${cacheKeyPart(settings)}\0${chunk.text}`)}`;
    const jsonName = `${prefix}.json`;
    const cached = existing.find((f) => f.startsWith(`${prefix}.`) && !f.endsWith(".part") && f !== jsonName);
    // Audio without a readable .json (e.g. a 1a cache) is not a finished chunk: read it again.
    const timing = cached ? await readTimingCache(join(work, jsonName)) : undefined;
    if (cached && timing) {
      files.set(chunk.index, join(work, cached));
      timings.set(chunk.index, timing.sentences);
      fromCache++;
      report();
      return;
    }
    await limit(async () => {
      let reason = "";
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        if (attempt > 0) await sleep(backoffMs * 2 ** (attempt - 1), signal);
        signal?.throwIfAborted();
        if (o.beforeCall) {
          try {
            await o.beforeCall(signal);
          } catch (e) {
            if (isAbort(e, signal)) throw e;
            unexpected ??= { error: e };
            stop.abort();
            throw e;
          }
        }
        try {
          const audio = await provider.synthesize(chunk.text, settings, signal);
          const final = join(work, `${prefix}.${audio.format}`);
          const part = `${final}.part`;
          const jsonPart = `${join(work, jsonName)}.part`;
          const sentences = audio.sentences?.length ? audio.sentences : null;
          await writeFile(part, audio.data);
          try {
            await writeFile(jsonPart, JSON.stringify({ v: CACHE_FORMAT_VERSION, sentences }), "utf8");
            await checkCoverage(part, chunk);
          } catch (e) {
            await unlink(part).catch(() => {});
            await unlink(jsonPart).catch(() => {});
            throw e;
          }
          // The audio file is renamed last: its presence means the chunk is done.
          await rename(jsonPart, join(work, jsonName));
          await rename(part, final);
          files.set(chunk.index, final);
          timings.set(chunk.index, sentences);
          o.onChunkResult?.("ok");
          report();
          return;
        } catch (e) {
          if (isAbort(e, signal)) throw e;
          if (e instanceof PermanentProviderError) {
            failures.set(chunk.index, e.message || e.name);
            o.onChunkResult?.("permanent");
            return;
          }
          if (e instanceof TransientProviderError || e instanceof CoverageError) {
            reason = e.message || e.name;
            continue;
          }
          unexpected ??= { error: e };
          stop.abort();
          throw e;
        }
      }
      failures.set(chunk.index, `${reason} (đã thử ${1 + maxRetries} lần)`);
      o.onChunkResult?.("transient");
    });
  }

  const settled = await Promise.allSettled(speak.map(synth));
  o.signal?.throwIfAborted();
  if (unexpected) throw unexpected.error;
  const rejected = settled.find((s) => s.status === "rejected");
  if (rejected) throw rejected.reason;

  if (failures.size > 0) {
    const idx = Math.min(...failures.keys());
    throw new ChunkFailed(speak.findIndex((c) => c.index === idx), total, failures.get(idx)!);
  }

  o.onVoiceReady?.();

  const segments: Seg[] = [];
  const segChunks: Chunk[] = [];
  for (const c of chunks) {
    if (c.speak) {
      const after: PauseLevel | null =
        c.pauseAfterMs === LONG_PAUSE_MS ? "scene" : c.pauseAfterMs === PARAGRAPH_PAUSE_MS ? "paragraph" : endsSentence(c.text) ? "sentence" : null;
      segments.push({ path: files.get(c.index)!, pauseMs: c.pauseAfterMs, after });
      segChunks.push(c);
    } else if (segments.length > 0) {
      const last = segments.at(-1)!;
      last.pauseMs += c.pauseAfterMs;
      last.after = "scene";
    }
  }
  const outputPath = resolve(cwd, output);
  const pcm = join(work, "all.pcm");
  let selfSplit = 0;
  let durationMs: number;
  try {
    let layout: { startMs: number; audioMs: number }[];
    let totalMs: number;
    let shaped: ShapedSegment[] | null = null;
    if (o.pauses) {
      const fh = await open(pcm, "w");
      try {
        async function* voices(): AsyncGenerator<VoiceSegment> {
          for (let i = 0; i < segments.length; i++) {
            const buf = await decodeFile(tools, segments[i]!.path, signal);
            const samples = new Int16Array(buf.length >> 1);
            for (let k = 0; k < samples.length; k++) samples[k] = buf.readInt16LE(k * 2);
            yield {
              pcm: samples,
              marks: marksOf(segChunks[i]!, timings.get(segChunks[i]!.index) ?? null),
              after: segments[i]!.after,
              pauseMs: segments[i]!.pauseMs,
            };
          }
        }
        const r = await shapePauses(voices(), o.pauses, async (a) => {
          await fh.write(Buffer.from(a.buffer, a.byteOffset, a.byteLength));
        });
        layout = shaped = r.layout;
        totalMs = r.totalMs;
      } finally {
        await fh.close();
      }
    } else {
      ({ layout, totalMs } = await decodeToPcm(tools, segments, pcm, signal));
    }
    durationMs = totalMs;
    const sentences: TimedSentence[] = [];
    segChunks.forEach((c, i) => {
      const at = shaped?.[i]?.at;
      const given = timings.get(c.index) ?? null;
      const t = timeChunk({
        text: c.text,
        startMs: layout[i]!.startMs,
        audioMs: layout[i]!.audioMs,
        sentences: at && given ? given.map((x) => ({ ...x, offsetMs: at(x.offsetMs), durationMs: at(x.offsetMs + x.durationMs) - at(x.offsetMs) })) : given,
      });
      if (t.selfSplit) selfSplit++;
      sentences.push(...t.sentences);
    });
    const srt = formatSrt(buildCues(sentences, totalMs));
    await publishPair(
      outputPath,
      srt,
      (partMain) => encodeAudio(tools, { pcm, durationMs: totalMs, output: partMain }, signal),
      o.onPublishStep,
    );
  } finally {
    await rm(pcm, { force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
  }

  if (!o.keepWork) await rm(work, { recursive: true, force: true }).catch(() => {});
  return {
    workDir: work,
    output: outputPath,
    subtitles: srtPath(outputPath),
    durationS: durationMs / 1000,
    chunksTotal: total,
    chunksFromCache: fromCache,
    chunksSelfSplit: selfSplit,
  };
}
