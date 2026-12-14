// Saving a story from a source into the library (spec phase 6a, 4.5). `runDownloads` joins this file in the next task.
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isWebp, webpToPng } from "../media/ffmpeg";
import type { Source, SourceCtx } from "../sources/types";
import type { Library } from "./library";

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
