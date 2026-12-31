import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { SourceLayoutChanged } from "./errors";
import { PoliteClient } from "./http";
import { builtinSources, sourceById } from "./index";
import type { SourceCtx, TocEntry } from "./types";
import { makeWebnovelVn } from "./webnovel-vn";

const dir = join(__dirname, "fixtures", "webnovel-vn");
const fx = (n: string) => readFileSync(join(dir, n), "utf8");
const BASE = "https://webnovel.vn/";

function rig(pages: (path: string) => string | undefined) {
  const requested: string[] = [];
  const fetchFn = (async (input: string | URL | Request) => {
    const u = new URL(String(input));
    if (u.pathname === "/robots.txt") return new Response(fx("robots.txt"));
    requested.push(u.pathname + u.search);
    const body = pages(u.pathname + u.search);
    return body === undefined ? new Response("nope", { status: 404 }) : new Response(body, { status: 200 });
  }) as typeof fetch;
  const http = new PoliteClient({ userAgent: "n2a/test", fetch: fetchFn, minGapMs: 0, sleep: async () => {} });
  const ctx: SourceCtx = { http, priority: "interactive" };
  return { ctx, requested };
}

const src = makeWebnovelVn();

/** Reads every page in order, handing each on (what the downloader does). */
async function walk(url: string, ctx: SourceCtx, onPage: (entries: TocEntry[], page: number, pages: number) => Promise<void>): Promise<void> {
  const reader = await src.openToc(url, ctx);
  for (let k = 1; k <= reader.pages; k++) {
    const p = await reader.read(k, ctx);
    await onPage(p.entries, p.page, p.pages);
  }
}

describe("webnovel-vn", () => {
  test("suggestions gives Bảng xếp hạng and Truyện mới ra mắt, not Sách hội viên", async () => {
    const { ctx } = rig(() => fx("home.html"));
    const rows = await src.suggestions(ctx);
    expect(rows.map((r) => r.title)).toEqual(["Bảng xếp hạng", "Truyện mới ra mắt"]);
    for (const r of rows) {
      expect(r.items.length).toBeGreaterThanOrEqual(5);
      expect(r.items[0]!.url).toMatch(/^https:\/\/webnovel\.vn\/[^/]+\/$/);
      expect(r.items[0]!.name.length).toBeGreaterThan(0);
      expect(r.items[0]!.cover).toMatch(/^https:\/\/cdn\.webnovel\.vn\//);
    }
    expect(rows[0]!.items[0]!.name).toBe("Huyền Giám Tiên Tộc");
  });

  test("search encodes the query and an empty query makes no request", async () => {
    const { ctx, requested } = rig(() => fx("search.html"));
    const hits = await src.search("  huyền giám & co  ", ctx);
    expect(requested).toEqual(["/tim-kiem/?tukhoa=huy%E1%BB%81n%20gi%C3%A1m%20%26%20co"]);
    expect(hits[0]).toMatchObject({ url: "https://webnovel.vn/huyen-giam-tien-toc/", name: "Huyền Giám Tiên Tộc", author: "Quý Việt Nhân", chapters: 3635 });
    expect(hits[0]!.cover).toMatch(/^https:\/\//);
    const none = rig(() => fx("search.html"));
    expect(await src.search("   ", none.ctx)).toEqual([]);
    expect(none.requested).toEqual([]);
  });

  test("search with no hits returns [] (search-empty), a page without the result list throws SourceLayoutChanged", async () => {
    expect(await src.search("zzqxw", rig(() => fx("search-empty.html")).ctx)).toEqual([]);
    await expect(src.search("x", rig(() => fx("story.html")).ctx)).rejects.toBeInstanceOf(SourceLayoutChanged);
  });

  test("story reads name, author, cover, description, genres and an approximate chapter count from data-max", async () => {
    const info = await src.story(`${BASE}huyen-giam-tien-toc/`, rig(() => fx("story.html")).ctx);
    expect(info).toMatchObject({
      name: "Huyền Giám Tiên Tộc",
      author: "Quý Việt Nhân",
      description: "Mô tả giả.",
      genres: ["Tiên Hiệp", "Huyền Huyễn"],
      chaptersApprox: true,
      chapters: 182 * 20,
    });
    expect(info.cover).toMatch(/^https:\/\/cdn\.webnovel\.vn\/.*huyen-giam-tien-toc/);
  });

  test("toc walks every page in order", async () => {
    const { ctx, requested } = rig((p) => (p === "/huyen-giam-tien-toc/182/" ? fx("toc-last.html") : fx("story.html")));
    const seen: number[] = [];
    let last: { index: number; url: string }[] = [];
    let pages = 0;
    await walk(`${BASE}huyen-giam-tien-toc/`, ctx, async (entries, page, total) => {
      seen.push(page);
      pages = total;
      last = entries;
    });
    expect(seen).toEqual(Array.from({ length: 182 }, (_, i) => i + 1));
    expect(pages).toBe(182);
    expect(requested[0]).toBe("/huyen-giam-tien-toc/");
    expect(requested[1]).toBe("/huyen-giam-tien-toc/2/");
    expect(last.at(-1)!.index).toBe(3635);
    expect(last.at(-1)!.url).toMatch(/^https:\/\/webnovel\.vn\/huyen-giam-tien-toc\/chuong-3635\/$/);
  });

  test("reads the last page straight after page 1", async () => {
    const { ctx, requested } = rig((p) => (p === "/huyen-giam-tien-toc/182/" ? fx("toc-last.html") : fx("story.html")));
    const reader = await src.openToc(`${BASE}huyen-giam-tien-toc/`, ctx);
    expect(requested).toHaveLength(1);
    const last = await reader.read(reader.pages, ctx);
    expect(requested).toEqual(["/huyen-giam-tien-toc/", "/huyen-giam-tien-toc/182/"]);
    expect(last.page).toBe(182);
    expect(last.entries.at(-1)!.index).toBe(3635);
  });

  test("read(1) costs no request", async () => {
    const { ctx, requested } = rig(() => fx("story.html"));
    const reader = await src.openToc(`${BASE}huyen-giam-tien-toc/`, ctx);
    const before = requested.length;
    const p = await reader.read(1, ctx);
    expect(p.page).toBe(1);
    expect(requested).toHaveLength(before);
  });

  test("an open chapter gives its paragraphs; a locked one gives locked", async () => {
    const open = await src.chapter(`${BASE}huyen-giam-tien-toc/chuong-1/`, rig(() => fx("chapter-open.html")).ctx);
    expect(open.kind).toBe("ok");
    if (open.kind !== "ok") return;
    const paras = open.text.split(/\n\s*\n/);
    expect(paras).toHaveLength(12);
    expect(paras[0]).toMatch(/^Đoạn giả số 1\./);
    expect(open.text).not.toMatch(/<|&#/);
    expect(open.title).toBe("Lần đầu tiến vào");
    expect(await src.chapter(`${BASE}huyen-giam-tien-toc/chuong-3000/`, rig(() => fx("chapter-locked.html")).ctx)).toEqual({ kind: "locked" });
  });

  test("entities in chapter text are decoded", async () => {
    const html = `<html><body><div id="chapter-c">Một &#039;hai&#039; &amp; ba<br><br>Bốn<br>năm</div></body></html>`;
    const r = await src.chapter(`${BASE}x/chuong-1/`, rig(() => html).ctx);
    expect(r).toMatchObject({ kind: "ok", text: "Một 'hai' & ba\n\nBốn\n\nnăm" });
  });

  test("a chapter page without #chapter-c throws SourceLayoutChanged", async () => {
    await expect(src.chapter(`${BASE}x/chuong-1/`, rig(() => fx("story.html")).ctx)).rejects.toBeInstanceOf(SourceLayoutChanged);
  });

  test("owns accepts https://webnovel.vn/... only", () => {
    expect(src.owns("https://webnovel.vn/a/")).toBe(true);
    expect(src.owns("http://webnovel.vn/a/")).toBe(false);
    expect(src.owns("file:///etc/passwd")).toBe(false);
    expect(src.owns("https://webnovel.vn.evil.com/a/")).toBe(false);
    expect(src.owns("https://evil.com/webnovel.vn/")).toBe(false);
    expect(src.owns("https://webnovel.vn@evil.com/")).toBe(false);
    const e2e = makeWebnovelVn("http://127.0.0.1:5000/");
    expect(e2e.owns("http://127.0.0.1:5000/a/")).toBe(true);
    expect(e2e.owns("https://webnovel.vn/a/")).toBe(false);
  });

  test("the e2e base is read only when N2A_E2E=1", () => {
    const env = { N2A_SOURCE_BASE_WEBNOVEL_VN: "http://127.0.0.1:5000/" };
    expect(builtinSources(env)[0]!.owns("http://127.0.0.1:5000/a/")).toBe(false);
    expect(builtinSources({ ...env, N2A_E2E: "1" })[0]!.owns("http://127.0.0.1:5000/a/")).toBe(true);
    expect(sourceById("webnovel-vn").id).toBe("webnovel-vn");
    expect(() => sourceById("nope")).toThrow();
  });
});
