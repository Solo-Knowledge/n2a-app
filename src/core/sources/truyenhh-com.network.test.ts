// Real truyenhh.com, one polite request at a time. Run with `npm run test:network -- truyenhh`.
// Its job: notice that the site changed its layout before a user does.
import { describe, expect, test } from "vitest";
import { PoliteClient } from "./http";
import { outsideAllowed } from "./net-guard";
import { makeTruyenhhCom } from "./truyenhh-com";
import type { SourceCtx, TocEntry } from "./types";

const src = makeTruyenhhCom();

/** Reads every page in order, handing each on (what the downloader does). */
async function walk(url: string, ctx: SourceCtx, onPage: (entries: TocEntry[], page: number, pages: number) => Promise<void>): Promise<void> {
  const reader = await src.openToc(url, ctx);
  for (let k = 1; k <= reader.pages; k++) {
    const p = await reader.read(k, ctx);
    await onPage(p.entries, p.page, p.pages);
  }
}
const ctx: SourceCtx = { http: new PoliteClient({ userAgent: "n2a/network-test" }), priority: "interactive" };
const STORY = "https://truyenhh.com/truyen/tien-nhiem-deu-la-alpha/";

describe.skipIf(!outsideAllowed())("truyenhh.com (network)", () => {
  test("suggestions has a non-empty row", async () => {
    const rows = await src.suggestions(ctx);
    expect(rows.some((r) => r.items.length > 0)).toBe(true);
  });

  test("searching 'tiền nhiệm đều là alpha' finds the story", async () => {
    const hits = await src.search("tiền nhiệm đều là alpha", ctx);
    expect(hits.map((h) => h.url)).toContain(STORY);
  });

  test("the story has 10 chapters", async () => {
    const info = await src.story(STORY, ctx);
    expect(info.chapters).toBe(10);
    const toc: number[] = [];
    await walk(STORY, ctx, async (entries) => { toc.push(...entries.map((e) => e.index)); });
    expect(toc).toHaveLength(10);
  });

  test("chapter 1 is open and long", async () => {
    const one = await src.chapter(`${STORY}chuong-1/`, ctx);
    expect(one.kind).toBe("ok");
    if (one.kind === "ok") expect(one.text.length).toBeGreaterThanOrEqual(1000);
  });
});
