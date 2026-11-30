// Orchestration: read → split → synthesize each chunk (retries, coverage check, cache) → assemble.
import { createHash } from "node:crypto";
import { mkdir, readdir, rename, rm, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { assemble, FfmpegError, type FfmpegTools, probeDuration, type Segment } from "./media/ffmpeg";
import {
  cacheKeyPart,
  PermanentProviderError,
  type SynthesisSettings,
  TransientProviderError,
  type TTSProvider,
} from "./providers/base";
import { type Chunk, chunkParagraphs, contentSignature } from "./text/chunker";
import { loadText } from "./text/loader";
import { cleanText, splitParagraphs } from "./text/paragraphs";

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

export type ConvertResult = { output: string; durationS: number; chunksTotal: number; chunksFromCache: number };

export type ConvertOptions = {
  tools: FfmpegTools;
  /** Base for relative input/output paths and for the default work root. Default: process.cwd(). */
  cwd?: string;
  /** Default: <cwd>/.n2a */
  workRoot?: string;
  keepWork?: boolean;
  concurrency?: number;
  maxRetries?: number;
  backoffMs?: number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
};

const sha16 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex").slice(0, 16);

const defaultSleep = (ms: number, signal?: AbortSignal) => delay(ms, undefined, { signal });

function isAbort(e: unknown, signal?: AbortSignal): boolean {
  return signal?.aborted === true || (e instanceof Error && e.name === "AbortError");
}

function limiter(n: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= n) await new Promise<void>((r) => waiting.push(r));
    active++;
    try {
      return await fn();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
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

  const cleaned = cleanText(await loadText(resolve(cwd, input), input));
  const chunks = chunkParagraphs(splitParagraphs(cleaned), provider.maxChunkChars);
  const work = join(o.workRoot ?? join(cwd, ".n2a"), sha16(cleaned));
  await mkdir(work, { recursive: true });
  const existing = await readdir(work);

  const speak = chunks.filter((c) => c.speak);
  const total = speak.length;
  const files = new Map<number, string>();
  const failures = new Map<number, string>();
  let fromCache = 0;
  let done = 0;
  const report = () => o.onProgress?.(++done, total);
  const limit = limiter(o.concurrency ?? 2);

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
    const prefix = `${String(chunk.index).padStart(5, "0")}-${sha16(`${provider.name}\0${cacheKeyPart(settings)}\0${chunk.text}`)}`;
    const cached = existing.find((f) => f.startsWith(`${prefix}.`) && !f.endsWith(".part"));
    if (cached) {
      files.set(chunk.index, join(work, cached));
      fromCache++;
      report();
      return;
    }
    await limit(async () => {
      let reason = "";
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        if (attempt > 0) await sleep(backoffMs * 2 ** (attempt - 1), signal);
        signal?.throwIfAborted();
        try {
          const audio = await provider.synthesize(chunk.text, settings, signal);
          const final = join(work, `${prefix}.${audio.format}`);
          const part = `${final}.part`;
          await writeFile(part, audio.data);
          try {
            await checkCoverage(part, chunk);
          } catch (e) {
            await unlink(part).catch(() => {});
            throw e;
          }
          await rename(part, final);
          files.set(chunk.index, final);
          report();
          return;
        } catch (e) {
          if (isAbort(e, signal)) throw e;
          if (e instanceof PermanentProviderError) {
            failures.set(chunk.index, e.message || e.name);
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

  const segments: Segment[] = [];
  for (const c of chunks) {
    if (c.speak) segments.push({ path: files.get(c.index)!, pauseMs: c.pauseAfterMs });
    else if (segments.length > 0) segments.at(-1)!.pauseMs += c.pauseAfterMs;
  }
  const outputPath = resolve(cwd, output);
  const durationS = await assemble(tools, segments, outputPath, signal);

  if (!o.keepWork) await rm(work, { recursive: true, force: true }).catch(() => {});
  return { output: outputPath, durationS, chunksTotal: total, chunksFromCache: fromCache };
}
