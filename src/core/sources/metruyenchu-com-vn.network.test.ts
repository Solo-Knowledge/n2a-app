// Real metruyenchu.com.vn, one polite request at a time. Run with `npm run test:network -- metruyenchu`.
// Its job: notice that the site changed its layout before a user does. The site is slow (6-13 s a page), hence the timeouts.
import { describe, expect, test } from "vitest";
import { PoliteClient } from "./http";
import { outsideAllowed } from "./net-guard";
import { makeMetruyenchuComVn } from "./metruyenchu-com-vn";
import type { SourceCtx, TocEntry } from "./types";

const src = makeMetruyenchuComVn();

/** Reads every page in order, handing each on (what the downloader does). */
async function walk(url: string, ctx: SourceCtx, onPage: (entries: TocEntry[], page: number, pages: number) => Promise<void>): Promise<void> {
  const reader = await src.openToc(url, ctx);
  for (let k = 1; k <= reader.pages; k++) {
    const p = await reader.read(k, ctx);
    await onPage(p.entries, p.page, p.pages);
  }
}
const ctx: SourceCtx = { http: new PoliteClient({ userAgent: "n2a/network-test" }), priority: "interactive" };
const STORY = "https://metruyenchu.com.vn/tuyet-dau-mua";
const SLOW = 60_000;

/** Chapter addresses end in a random code, so they always come from the toc. */
let toc: TocEntry[] | null = null;
async function tocOf(): Promise<TocEntry[]> {
  if (toc) return toc;
  const all: TocEntry[] = [];
  await walk(STORY, ctx, async (entries) => { all.push(...entries); });
  toc = all;
  return all;
}

describe.skipIf(!outsideAllowed())("metruyenchu.com.vn (network)", () => {
  test("suggestions has a non-empty row", async () => {
    const rows = await src.suggestions(ctx);
    expect(rows.some((r) => r.items.length > 0)).toBe(true);
  }, SLOW);

  test("searching 'tuyết đầu mùa' finds the story", async () => {
    const hits = await src.search("tuyết đầu mùa", ctx);
    expect(hits.map((h) => h.url)).toContain(STORY);
  }, SLOW);

  test("the story's toc has 10 chapters", async () => {
    expect(await tocOf()).toHaveLength(10);
  }, SLOW);

  test("chapter 1 is open and long", async () => {
    const one = await src.chapter((await tocOf())[0]!.url, ctx);
    expect(one.kind).toBe("ok");
    if (one.kind === "ok") expect(one.text.length).toBeGreaterThanOrEqual(1000);
  }, SLOW);

  test("chapter 10, the last one, is locked", async () => {
    const last = await src.chapter((await tocOf())[9]!.url, ctx);
    expect(last.kind).toBe("locked");
  }, SLOW);
});
