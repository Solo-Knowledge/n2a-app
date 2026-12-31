import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { SourceLayoutChanged } from "./errors";
import { PoliteClient } from "./http";
import { makeMetruyenchuComVn } from "./metruyenchu-com-vn";
import type { SourceCtx, TocEntry } from "./types";

const dir = join(__dirname, "fixtures", "metruyenchu-com-vn");
const fx = (n: string) => readFileSync(join(dir, n), "utf8");
const B = "https://metruyenchu.com.vn/";
const S = `${B}tuyet-dau-mua`;
const L = `${B}hoa-son-tai-khoi`;
const O = `${B}pham-vo-thanh-noi`;
const LIST = "/get/listchap/118615?page=";

function rig(pages: (path: string) => string | undefined, signal?: AbortSignal) {
  const requested: string[] = [];
  const fetchFn = (async (input: string | URL | Request) => {
    const u = new URL(String(input));
    if (u.pathname === "/robots.txt") return new Response(fx("robots.txt"));
    requested.push(u.pathname + u.search);
    const body = pages(u.pathname + u.search);
    return body === undefined ? new Response("nope", { status: 404 }) : new Response(body, { status: 200 });
  }) as typeof fetch;
  const http = new PoliteClient({ userAgent: "n2a/test", fetch: fetchFn, minGapMs: 0, sleep: async () => {} });
  const ctx: SourceCtx = { http, priority: "interactive", signal };
  return { ctx, requested };
}

const BLOCK = "<html><body>Just a moment...</body></html>";

/** The HTML inside a toc JSON fixture. */
const dataOf = (name: string) => (JSON.parse(fx(name)) as { data: string }).data;
const json = (data: unknown) => JSON.stringify({ data });

/** Toc page k (3..18) of hoa-son-tai-khoi: toc-2 with chapter numbers shifted by 100 * (k - 2), new url tails and `a.active` k. */
function longPage(k: number): string {
  const off = 100 * (k - 2);
  const html = dataOf("toc-2.json")
    .replace(/chuong-(\d+)-([^']+)'/g, (_, n, tail) => `chuong-${Number(n) + off}-${tail}p${k}'`)
    .replace(/>Chương (\d+)</g, (_, n) => `>Chương ${Number(n) + off}<`)
    .replace("<a class='active'  href='javascript:void(0)'>2</a>", `<a class='active'  href='javascript:void(0)'>${k}</a>`);
  return json(html);
}
const longToc = (p: string) => {
  if (p === "/hoa-son-tai-khoi") return fx("story-long.html");
  if (p === `${LIST}2`) return fx("toc-2.json");
  if (p === `${LIST}19`) return fx("toc-last.json");
  const k = /\?page=(\d+)$/.exec(p);
  return k && p.startsWith(LIST) ? longPage(Number(k[1])) : undefined;
};

/** Runs toc and collects what was handed on. */
async function collect(url: string, pages: (p: string) => string | undefined) {
  const r = rig(pages);
  const calls: [TocEntry[], number, number][] = [];
  const run = walk(url, r.ctx, async (e, p, n) => void calls.push([e, p, n]));
  return { run, calls, requested: r.requested };
}

/** A toc page body (JSON) with `n` entries starting at chapter `from`, marking page `active`. */
function listPage(from: number, n: number, active: number): string {
  const lis = Array.from({ length: n }, (_, i) => `<li><a href='/hoa-son-tai-khoi/chuong-${from + i}-x${from + i}'>Chương ${from + i}</a></li>`).join("");
  return json(`<div class='clearfix'><ul>${lis}</ul></div><div class='paging'><a class='active'  href='javascript:void(0)'>${active}</a></div>`);
}

/** story-long with its pager cut to two pages. */
const twoPages = (html: string) =>
  html.replace(/<div class='paging'>[\s\S]*?<\/div>/, "<div class='paging'><a class='active'  href='javascript:void(0)'>1</a><a href='javascript:void(0)' onclick='page(118615,2);'>2</a></div>");
const noPaging = (html: string) => html.replace(/<div class='paging'>[\s\S]*?<\/div>/, "");
const withCount = (html: string, n: number) => html.replace(/<b>Số chương :<\/b> \d+/, `<b>Số chương :</b> ${n}`);

const src = makeMetruyenchuComVn();

/** Reads every page in order, handing each on (what the downloader does). */
async function walk(url: string, ctx: SourceCtx, onPage: (entries: TocEntry[], page: number, pages: number) => Promise<void>): Promise<void> {
  const reader = await src.openToc(url, ctx);
  for (let k = 1; k <= reader.pages; k++) {
    const p = await reader.read(k, ctx);
    await onPage(p.entries, p.page, p.pages);
  }
}

describe("metruyenchu-com-vn", () => {
  test("id, name and home", () => {
    expect(src).toMatchObject({ id: "metruyenchu-com-vn", name: "metruyenchu.com.vn", home: B });
  });

  // suggestions, search

  test("suggestions gives 'Truyện hot' (14) and 'Truyện đã hoàn thành' (12), each with url, name and cover", async () => {
    const rows = await src.suggestions(rig(() => fx("home.html")).ctx);
    expect(rows.map((r) => r.title)).toEqual(["Truyện hot", "Truyện đã hoàn thành"]);
    expect(rows.map((r) => r.items.length)).toEqual([14, 12]);
    expect(rows[0]!.items[0]!.name).toBe("Toàn Dân Hải Đảo Cầu Sinh: Ta Có Thể Nghe Được Vạn Vật Tiếng Lòng");
    expect(rows[1]!.items[0]!.name).toBe("Thiên Kim Thiên Hộ");
    for (const r of rows) {
      for (const it of r.items) {
        expect(it.url.startsWith(B)).toBe(true);
        expect(it.cover!.startsWith(`${B}media/book/`)).toBe(true);
        expect(it.name.length).toBeGreaterThan(0);
      }
    }
  });

  test("search reads name, url, cover, chapters", async () => {
    const hits = await src.search("tuyết đầu mùa", rig(() => fx("search.html")).ctx);
    expect(hits).toHaveLength(2);
    expect(hits[0]).toMatchObject({ url: S, name: "Tuyết Đầu Mùa", chapters: 10, author: undefined });
    expect(hits[0]!.cover).toBe(`${B}media/book/tuyet-dau-mua-WiXwS2Xx.jpg`);
    expect(hits[1]).toMatchObject({ author: "Zhihu", chapters: 10, name: "Anh Quên Lời Hẹn Ngày Tuyết Đầu Mùa" });
  });

  test("search encodes & # +; a blank query makes no request; search-empty gives []", async () => {
    const enc = rig(() => fx("search-empty.html"));
    expect(await src.search("  a & b#c+d  ", enc.ctx)).toEqual([]);
    expect(enc.requested).toEqual(["/search?q=a%20%26%20b%23c%2Bd"]);
    const none = rig(() => fx("search.html"));
    expect(await src.search("   ", none.ctx)).toEqual([]);
    expect(none.requested).toEqual([]);
  });

  test("a result page with neither items nor 'Không có kết quả nào' throws SourceLayoutChanged", async () => {
    await expect(src.search("x", rig(() => fx("story.html")).ctx)).rejects.toBeInstanceOf(SourceLayoutChanged);
    const emptyList = `<div class="title-list"><p>Có 2 kết quả</p></div><div class="truyen-list"></div>`;
    await expect(src.search("x", rig(() => emptyList).ctx)).rejects.toBeInstanceOf(SourceLayoutChanged);
    const broken = `<div class="truyen-list"><div class="item"><h3>Không link</h3></div></div>`;
    await expect(src.search("x", rig(() => broken).ctx)).rejects.toBeInstanceOf(SourceLayoutChanged);
  });

  // story

  test("story reads name, cover, genres, description and an approximate count", async () => {
    const info = await src.story(S, rig(() => fx("story.html")).ctx);
    expect(info).toMatchObject({
      url: S,
      name: "Tuyết Đầu Mùa",
      genres: ["Ngôn Tình", "Ngược", "Sủng"],
      description: "Mô tả giả.",
      chapters: 10,
      chaptersApprox: true,
    });
    expect(info.author).toBeUndefined();
    expect(info.cover).toBe(`${B}media/book/tuyet-dau-mua-WiXwS2Xx.jpg`);
    const long = await src.story(L, rig(() => fx("story-long.html")).ctx);
    expect(long).toMatchObject({ name: "Hoa Sơn Tái Khởi", author: "LuotNovel", chapters: 1937 });
  });

  test("a story page without a name or without 'Số chương' throws SourceLayoutChanged", async () => {
    const noName = fx("story.html").replace(/<h1 itemprop="name">[^<]*<\/h1>/, "");
    await expect(src.story(S, rig(() => noName).ctx)).rejects.toBeInstanceOf(SourceLayoutChanged);
    const noCount = fx("story.html").replace(/<li><b>Số chương :<\/b> \d+<\/li>/, "");
    await expect(src.story(S, rig(() => noCount).ctx)).rejects.toBeInstanceOf(SourceLayoutChanged);
  });

  // toc

  test("a one-page story: one request, onPage(10 entries, 1, 1), index 1..10", async () => {
    const { run, calls, requested } = await collect(S, () => fx("story.html"));
    await run;
    expect(requested).toEqual(["/tuyet-dau-mua"]);
    expect(calls).toHaveLength(1);
    const [entries, page, pages] = calls[0]!;
    expect([page, pages]).toEqual([1, 1]);
    expect(entries.map((e) => e.index)).toEqual(Array.from({ length: 10 }, (_, i) => i + 1));
    expect(entries[0]).toEqual({ url: `${S}/chuong-1-jkRuUPbe6fph`, title: "Chương 1", index: 1 });
  });

  test("story-odd: 74 entries although the page says 73, index 1..74, entry 46 keeps its whole title", async () => {
    const { run, calls } = await collect(O, () => fx("story-odd.html"));
    await run;
    expect(calls).toHaveLength(1);
    const entries = calls[0]![0];
    expect(entries).toHaveLength(74);
    expect(entries.map((e) => e.index)).toEqual(Array.from({ length: 74 }, (_, i) => i + 1));
    expect(entries[45]!.title).toBe("Tạ lỗi tin");
  });

  test("a long story: 19 pages in order, index 1..1856 without a gap, first url has chuong-80-, last chuong-1937-", async () => {
    const { run, calls, requested } = await collect(L, longToc);
    await run;
    expect(calls.map((c) => c[1])).toEqual(Array.from({ length: 19 }, (_, i) => i + 1));
    for (const c of calls) expect(c[2]).toBe(19);
    expect(requested).toEqual(["/hoa-son-tai-khoi", ...Array.from({ length: 18 }, (_, i) => `${LIST}${i + 2}`)]);
    const all = calls.flatMap((c) => c[0]);
    expect(all.map((e) => e.index)).toEqual(Array.from({ length: 1856 }, (_, i) => i + 1));
    expect(all[0]!.url).toContain("/hoa-son-tai-khoi/chuong-80-");
    expect(all.at(-1)!.url).toContain("/hoa-son-tai-khoi/chuong-1937-");
    expect(all[0]!.url.startsWith(B)).toBe(true);
  });

  test("reads the last page straight after page 1", async () => {
    const { ctx, requested } = rig(longToc);
    const reader = await src.openToc(L, ctx);
    expect(requested).toHaveLength(1);
    const last = await reader.read(reader.pages, ctx);
    expect(requested).toHaveLength(2);
    expect(last.entries.at(-1)!.index).toBe(1856);
  });

  test("read(1) costs no request", async () => {
    const { ctx, requested } = rig(longToc);
    const reader = await src.openToc(L, ctx);
    await reader.read(1, ctx);
    expect(requested).toHaveLength(1);
  });

  test("a wrong page number still throws SourceLayoutChanged when pages are read out of order", async () => {
    const { ctx } = rig((p) => (p === "/hoa-son-tai-khoi" ? fx("story-long.html") : fx("toc-2.json")));
    const reader = await src.openToc(L, ctx);
    await expect(reader.read(7, ctx)).rejects.toBeInstanceOf(SourceLayoutChanged);
  });

  test("titles lose the 'Chương N:' prefix; a chapter with only a number keeps 'Chương N'", async () => {
    const odd = await collect(O, () => fx("story-odd.html"));
    await odd.run;
    expect(odd.calls[0]![0][0]!.title).toBe("bị bắt cóc tiểu nữ hài");
    const long = await collect(L, () => noPaging(withCount(fx("story-long.html"), 100)));
    await long.run;
    expect(long.calls[0]![0][0]!.title).toBe("Chương 80");
  });

  test("the site answering page 1 again (toc-over.json as page 3) throws and hands on nothing for that page", async () => {
    const { run, calls } = await collect(L, (p) => (p === `${LIST}3` ? fx("toc-over.json") : longToc(p)));
    await expect(run).rejects.toBeInstanceOf(SourceLayoutChanged);
    expect(calls.map((c) => c[1])).toEqual([1, 2]);
  });

  test("a page whose active number is not the one asked, a repeated url, a middle page of 99, or an empty page throws", async () => {
    const page2 = dataOf("toc-2.json");
    const wrongActive = json(page2.replace("<a class='active'  href='javascript:void(0)'>2</a>", "<a class='active'  href='javascript:void(0)'>3</a>"));
    const firstUrl = /href='([^']+)'/.exec(fx("story-long.html").slice(fx("story-long.html").indexOf("chapter-list")))![1]!;
    const repeated = json(page2.replace(/href='[^']+'/, `href='${firstUrl}'`));
    const short = json(page2.replace(/<li><a [^<]*<\/a><\/li>/, ""));
    const empty = json(page2.replace(/<ul>[\s\S]*<\/ul>/, "<ul></ul>"));
    for (const bad of [wrongActive, repeated, short, empty]) {
      const { run, calls } = await collect(L, (p) => (p === `${LIST}2` ? bad : longToc(p)));
      await expect(run).rejects.toBeInstanceOf(SourceLayoutChanged);
      expect(calls.map((c) => c[1])).toEqual([1]);
    }
  });

  test("the last page may hold any number from 1 to 100", async () => {
    for (const n of [1, 57, 100]) {
      const { run, calls } = await collect(L, (p) => (p === `${LIST}2` ? listPage(180, n, 2) : twoPages(fx("story-long.html"))));
      await run;
      expect(calls.map((c) => [c[0].length, c[1], c[2]])).toEqual([
        [100, 1, 2],
        [n, 2, 2],
      ]);
    }
    const over = await collect(L, (p) => (p === `${LIST}2` ? listPage(180, 101, 2) : twoPages(fx("story-long.html"))));
    await expect(over.run).rejects.toBeInstanceOf(SourceLayoutChanged);
  });

  test("100 chapters without .paging: accepted when 'Số chương' is 100, refused when it is 101", async () => {
    const ok = await collect(L, () => noPaging(withCount(fx("story-long.html"), 100)));
    await ok.run;
    expect(ok.calls.map((c) => [c[0].length, c[1], c[2]])).toEqual([[100, 1, 1]]);
    const bad = await collect(L, () => noPaging(withCount(fx("story-long.html"), 101)));
    await expect(bad.run).rejects.toBeInstanceOf(SourceLayoutChanged);
    expect(bad.calls).toEqual([]);
  });

  test("paging decides the pages even when 'Số chương' says 100", async () => {
    const { run, calls } = await collect(L, (p) => (p === `${LIST}2` ? listPage(180, 1, 2) : twoPages(withCount(fx("story-long.html"), 100))));
    await run;
    expect(calls.flatMap((c) => c[0])).toHaveLength(101);
  });

  describe("a pager that names only the next page (no 'Cuối' link)", () => {
    /** listPage whose pager also links to page `next`. */
    const naming = (from: number, n: number, active: number, next: number) =>
      json((JSON.parse(listPage(from, n, active)) as { data: string }).data.replace("</a></div>", `</a><a href='javascript:void(0)' onclick='page(118615,${next});'>${next}</a></div>`));
    const site = (page2: string) => (p: string) =>
      p === "/hoa-son-tai-khoi" ? twoPages(fx("story-long.html")) : p === `${LIST}2` ? page2 : p === `${LIST}3` ? naming(280, 100, 3, 4) : p === `${LIST}4` ? listPage(380, 7, 4) : undefined;

    test("every page is read, the toc is not cut at page 2", async () => {
      const { run, calls, requested } = await collect(L, site(naming(180, 100, 2, 3)));
      await run;
      expect(requested).toEqual(["/hoa-son-tai-khoi", `${LIST}2`, `${LIST}3`, `${LIST}4`]);
      expect(calls.map(([e, p, n]) => [e.length, p, n])).toEqual([[100, 1, 2], [100, 2, 3], [100, 3, 4], [7, 4, 4]]);
      expect(calls.flatMap(([e]) => e.map((x) => x.index))).toEqual(Array.from({ length: 307 }, (_, i) => i + 1));
    });

    test("a short page that names a later one is refused", async () => {
      const { run, calls } = await collect(L, site(naming(180, 99, 2, 3)));
      await expect(run).rejects.toBeInstanceOf(SourceLayoutChanged);
      expect(calls).toHaveLength(1);
    });
  });

  test("no input[name=bid] while there are more pages, JSON that does not parse, or data that is not a string throws SourceLayoutChanged", async () => {
    const noBid = fx("story-long.html").replace(/<input type="hidden" name="bid"[^>]*>/, "");
    const a = await collect(L, (p) => (p === "/hoa-son-tai-khoi" ? noBid : longToc(p)));
    await expect(a.run).rejects.toBeInstanceOf(SourceLayoutChanged);
    expect(a.calls).toEqual([]);
    for (const bad of ["<html>not json</html>", JSON.stringify({ data: 5 }), JSON.stringify({ nope: "x" }), "null"]) {
      const b = await collect(L, (p) => (p === `${LIST}2` ? bad : longToc(p)));
      await expect(b.run).rejects.toBeInstanceOf(SourceLayoutChanged);
      expect(b.calls.map((c) => c[1])).toEqual([1]);
    }
  });

  test("aborted between pages: AbortError and no further request", async () => {
    const ac = new AbortController();
    const { ctx, requested } = rig(longToc, ac.signal);
    await expect(
      walk(L, ctx, async () => {
        ac.abort();
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(requested).toEqual(["/hoa-son-tai-khoi"]);
  });

  // chapter

  test("chapter-p and chapter-br both give the 12 paragraphs separated by a blank line", async () => {
    for (const f of ["chapter-p.html", "chapter-br.html"]) {
      const r = await src.chapter(`${L}/chuong-80-x`, rig(() => fx(f)).ctx);
      expect(r.kind).toBe("ok");
      if (r.kind !== "ok") continue;
      const paras = r.text.split("\n\n");
      expect(paras).toHaveLength(12);
      expect(paras[0]).toBe("Đoạn giả số 1. Đây là văn bản giả dùng cho thử nghiệm.");
      expect(paras[11]).toBe("Đoạn giả số 12. Đây là văn bản giả dùng cho thử nghiệm.");
    }
  });

  test("the title loses its prefix; 'Chương 80' alone gives title undefined", async () => {
    const r = await src.chapter(`${L}/chuong-80-x`, rig(() => fx("chapter-p.html")).ctx);
    expect(r).toMatchObject({ kind: "ok", title: undefined });
    const html = `<h2 class="current-chapter"><a href="#">Chương 46: Rồng kìa</a></h2><div class="truyen"><p>x</p></div>`;
    expect(await src.chapter(`${L}/chuong-46-x`, rig(() => html).ctx)).toEqual({ kind: "ok", text: "x", title: "Rồng kìa" });
  });

  test("chapter-locked is { kind: 'locked' }, also when .truyen holds text next to #formcode", async () => {
    expect(await src.chapter(`${S}/chuong-10-x`, rig(() => fx("chapter-locked.html")).ctx)).toEqual({ kind: "locked" });
    const withText = fx("chapter-locked.html").replace('<div id="formcode">', 'Nhập mã để đọc tiếp.<div id="formcode">');
    expect(await src.chapter(`${S}/chuong-10-x`, rig(() => withText).ctx)).toEqual({ kind: "locked" });
  });

  test("chapter-empty is { kind: 'ok', text: '' }; so is .truyen holding only <p>&nbsp;</p>, <br> or blank div/span", async () => {
    expect(await src.chapter(`${L}/chuong-1882-x`, rig(() => fx("chapter-empty.html")).ctx)).toEqual({ kind: "ok", text: "", title: undefined });
    const blank = fx("chapter-empty.html").replace(/<div class="truyen">[\s\S]*?<\/div>/, '<div class="truyen"><p>&nbsp;</p><br><div> <span>&nbsp;</span></div></div>');
    expect(await src.chapter(`${L}/chuong-1882-x`, rig(() => blank).ctx)).toEqual({ kind: "ok", text: "", title: undefined });
  });

  test("no .truyen, no .current-chapter, or .truyen with only an <img> throws SourceLayoutChanged", async () => {
    const noBody = fx("chapter-p.html").replace('<div class="truyen">', '<div class="noi-dung">');
    const noTitle = fx("chapter-p.html").replace('class="current-chapter"', 'class="tieu-de"');
    const img = fx("chapter-empty.html").replace(/<div class="truyen">[\s\S]*?<\/div>/, '<div class="truyen"><img src="/a.png"></div>');
    for (const html of [noBody, noTitle, img]) {
      await expect(src.chapter(`${L}/chuong-80-x`, rig(() => html).ctx)).rejects.toBeInstanceOf(SourceLayoutChanged);
    }
  });

  test("scripts and styles inside .truyen are not read", async () => {
    const html = `<h2 class="current-chapter">Chương 1</h2><div class="truyen"><p>Một &amp; hai</p><script>var x = 1;</script><style>.a{}</style><p>ba</p></div>`;
    expect(await src.chapter(`${S}/chuong-1-x`, rig(() => html).ctx)).toEqual({ kind: "ok", text: "Một & hai\n\nba", title: undefined });
    const onlyScript = `<h2 class="current-chapter">Chương 1</h2><div class="truyen"><script>var x = 1;</script></div>`;
    expect(await src.chapter(`${S}/chuong-1-x`, rig(() => onlyScript).ctx)).toEqual({ kind: "ok", text: "", title: undefined });
  });

  test("BLOCK throws SourceLayoutChanged in suggestions, search, story, toc and chapter", async () => {
    const ctx = () => rig(() => BLOCK).ctx;
    await expect(src.suggestions(ctx())).rejects.toBeInstanceOf(SourceLayoutChanged);
    await expect(src.search("x", ctx())).rejects.toBeInstanceOf(SourceLayoutChanged);
    await expect(src.story(S, ctx())).rejects.toBeInstanceOf(SourceLayoutChanged);
    await expect(walk(S, ctx(), async () => {})).rejects.toBeInstanceOf(SourceLayoutChanged);
    await expect(src.chapter(`${S}/chuong-1-x`, ctx())).rejects.toBeInstanceOf(SourceLayoutChanged);
  });

  // owns

  test("owns only its own address", () => {
    expect(src.owns(`${B}a`)).toBe(true);
    expect(src.owns("https://metruyenchu.com.vn.evil.com/a")).toBe(false);
    expect(src.owns(`${B}@evil.com`)).toBe(false);
    expect(src.owns("https://metruyenchuvn.com/a")).toBe(false);
    const e2e = makeMetruyenchuComVn("http://127.0.0.1:5000");
    expect(e2e.owns("http://127.0.0.1:5000/a")).toBe(true);
    expect(e2e.owns(`${B}a`)).toBe(false);
  });
});
