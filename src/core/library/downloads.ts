// Saving a story from a source (spec phase 6a, 4.5) and the background download of its table of contents and text (4.4).
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isWebp, webpToPng } from "../media/ffmpeg";
import { SourceNotFound, SourceTransient } from "../sources/errors";
import type { PoliteClient } from "../sources/http";
import type { Source, SourceCtx } from "../sources/types";
import { type DrainMemo, drainPending, type FetchOptions, isStop, storyExists } from "./chapter-fetch";
import type { Library } from "./library";
import { checkStory, syncStory } from "./source-check";

/** Downloads the cover into `.cover-tmp/` as a file `addStory` can read (a WebP becomes PNG). Throws when it cannot be had. */
async function fetchCover(lib: Library, url: string, ctx: SourceCtx, written: string[]): Promise<string> {
  const { bytes } = await ctx.http.getBytes(url, { signal: ctx.signal, priority: ctx.priority });
  const dir = lib.coverTmpDir();
  await mkdir(dir, { recursive: true });
  const base = join(dir, randomUUID());
  const raw = `${base}.bin`;
  written.push(raw);
  await writeFile(raw, bytes);
  if (!isWebp(bytes)) return raw;
  if (!lib.opts.tools) throw new Error("Chưa cấu hình ffmpeg.");
  const png = `${base}.png`;
  written.push(png);
  await webpToPng(await lib.opts.tools(), raw, png, ctx.signal);
  return png;
}

export async function saveFromSource(
  lib: Library,
  source: Source,
  url: string,
  ctx: SourceCtx,
): Promise<{ slug: string; created: boolean; warnings: string[] }> {
  const existing = lib.findSourced(source.id, url);
  if (existing) return { slug: existing.slug, created: false, warnings: [] };
  const info = await source.story(url, ctx);
  const warnings: string[] = [];
  const written: string[] = [];
  let thumbnail: string | undefined;
  if (info.cover) {
    try {
      thumbnail = await fetchCover(lib, info.cover, ctx, written);
    } catch (e) {
      if (ctx.signal?.aborted) throw e;
      warnings.push(`Không tải được ảnh bìa, dùng ảnh tự vẽ: ${(e as Error).message}`);
    }
  }
  try {
    let added;
    try {
      added = await lib.addStory({ name: info.name, description: info.description, thumbnail, sourceUrl: url, source: source.id });
    } catch (e) {
      if (thumbnail === undefined || (e as Error).name !== "InputError") throw e;
      // The image was not readable: fall back to the drawn thumbnail.
      warnings.push(`Ảnh bìa không đọc được, dùng ảnh tự vẽ: ${(e as Error).message}`);
      added = await lib.addStory({ name: info.name, description: info.description, sourceUrl: url, source: source.id });
    }
    return { slug: added.slug, created: true, warnings: [...warnings, ...added.warnings] };
  } finally {
    for (const f of written) await rm(f, { force: true }).catch(() => {});
  }
}

export type RunOptions = FetchOptions & {
  sources: Source[];
  http: PoliteClient;
  enabled: (sourceId: string) => boolean;
};
type Work = ReturnType<Library["sourceWork"]>[number];

/**
 * Downloads, oldest story first, the contents and the text of the stories saved from a source, until nothing is left
 * to do; then emits `idle`. Never creates a job. A story deleted meanwhile is skipped; an abort leaves the chapter in
 * hand `chua-tai` and writes nothing.
 */
export async function runDownloads(lib: Library, o: RunOptions): Promise<void> {
  const ctx: SourceCtx = { http: o.http, signal: o.signal, priority: "background" };
  const stopped = new Set<string>(); // sources that refused this run
  const skipped = new Set<string>(); // `${storyId}:${kind}` taken this run
  for (;;) {
    if (o.signal.aborted) return;
    const w = lib
      .sourceWork() // chosen again after every story turn: a story downloaded now may be checked now
      .find((x) => !stopped.has(x.source) && !skipped.has(`${x.storyId}:${x.kind}`) && o.enabled(x.source) && o.sources.some((s) => s.id === x.source));
    if (!w) break;
    const source = o.sources.find((s) => s.id === w.source)!;
    skipped.add(`${w.storyId}:${w.kind}`); // a kind of work is taken once per story per run; what is left is for the next run
    try {
      if (w.kind === "download" || w.kind === "selected") await downloadStory(lib, source, w, ctx, o, stopped);
      else {
        if (w.kind === "check" || w.kind === "tail") await checkStory(lib, source, w, ctx, o);
        else await syncStory(lib, source, w, ctx, o);
        // A refusal or an untrusted toc is recorded as the story's error: do not hammer this source with the next story.
        if (!o.signal.aborted && storyExists(lib, w.storyId) && lib.storyById(w.storyId).fetch_error) stopped.add(source.id);
      }
    } catch (e) {
      if (o.signal.aborted) return;
      if (!storyExists(lib, w.storyId)) continue;
      o.onEvent({ type: "story-error", slug: w.slug, message: (e as Error).message });
    }
  }
  if (!o.signal.aborted) o.onEvent({ type: "idle" });
}

/** Thrown inside a toc page callback to end the story quietly: its error, if any, is already recorded. */
class StoryStopped extends Error {}

/**
 * One story: the table of contents page by page, and right after each page the text of its chapters still `chua-tai`
 * (one request at a time, so a toc page and its chapters alternate). After `LOCKED_STREAK` locked chapters in a row no
 * chapter page is opened any more: the chapters after them, and those later toc pages add, are inferred `bi-khoa`.
 */
async function downloadStory(lib: Library, source: Source, w: Work, ctx: SourceCtx, o: RunOptions, stopped: Set<string>): Promise<void> {
  const { slug, storyId } = w;
  const fail = (e: unknown) => {
    lib.setStoryFetchError(storyId, (e as Error).message);
    stopped.add(source.id);
    o.onEvent({ type: "story-error", slug, message: (e as Error).message });
  };
  const memo: DrainMemo = { streak: null, transient: 0 }; // the streaks go on across toc pages
  try {
    if (!w.tocDone && w.kind !== "selected") {
      o.onEvent({ type: "story-start", slug, phase: "toc" });
      try {
        const reader = await source.openToc(w.sourceUrl, ctx);
        for (let k = 1; k <= reader.pages; k++) {
          if (o.signal.aborted) break;
          const { entries, page, pages } = await reader.read(k, ctx);
          if (o.signal.aborted) break;
          if (!storyExists(lib, storyId)) throw new Error("Truyện đã bị xoá.");
          lib.appendTocEntries(storyId, entries);
          o.onEvent({ type: "toc-page", slug, page, pages });
          if ((await drainPending(lib, source, w, ctx, o, memo)) === "stopped") throw new StoryStopped();
        }
      } catch (e) {
        if (e instanceof StoryStopped) {
          if (storyExists(lib, storyId) && lib.storyById(storyId).fetch_error) stopped.add(source.id);
          return;
        }
        // The client has already retried. Without a persisted error the next tick would restart the toc from page 1 for ever;
        // "Tải tiếp" clears it. Only this story stops: the next one may be fine.
        if (!o.signal.aborted && (e instanceof SourceTransient || e instanceof SourceNotFound) && storyExists(lib, storyId)) {
          lib.setStoryFetchError(storyId, e.message);
          o.onEvent({ type: "story-error", slug, message: e.message });
          return;
        }
        throw e;
      }
      if (o.signal.aborted || !storyExists(lib, storyId)) return;
      lib.markTocDone(storyId);
    }
    if (lib.nextPendingChapter(storyId)) {
      o.onEvent({ type: "story-start", slug, phase: "text" });
      if ((await drainPending(lib, source, w, ctx, o, memo)) === "stopped") {
        // A long outage ended the story for this source: do not hammer it with the next story.
        if (storyExists(lib, storyId) && lib.storyById(storyId).fetch_error) stopped.add(source.id);
        return;
      }
    }
    o.onEvent({ type: "story-done", slug });
  } catch (e) {
    if (o.signal.aborted) return;
    if (isStop(e)) {
      if (storyExists(lib, storyId)) fail(e);
      return;
    }
    throw e;
  }
}
