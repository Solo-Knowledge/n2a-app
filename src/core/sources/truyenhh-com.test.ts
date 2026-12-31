import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { SourceLayoutChanged, SourceRefused } from "./errors";
import { PoliteClient } from "./http";
import { makeTruyenhhCom } from "./truyenhh-com";
import type { SourceCtx, TocEntry } from "./types";

const dir = join(__dirname, "fixtures", "truyenhh-com");
const fx = (n: string) => readFileSync(join(dir, n), "utf8");
const BASE = "https://truyenhh.com/";
const S = "https://truyenhh.com/truyen/tien-nhiem-deu-la-alpha/";
const L = "https://truyenhh.com/truyen/muc-than-ky/";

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

/** Toc page k (2..39) of muc-than-ky: story-long.html with its rows shifted by 50 * (k - 1) and its pager marking k. */
function longPage(k: number): string {
  const off = 50 * (k - 1);
  return fx("story-long.html")
    .replace(/data-o="(\d+)"/g, (_, n) => `data-o="${Number(n) + off}"`)
    .replace(/\/chuong-(\d+)\/"><i class="far fa-angle-right"/g, (_, n) => `/chuong-${Number(n) + off}/"><i class="far fa-angle-right"`)
    .replace('<span class="cp-btn current" aria-current="page">1</span>', `<span class="cp-btn current" aria-current="page">${k}</span>`)
    .replace("Trang <b>1</b>", `Trang <b>${k}</b>`);
}
const longToc = (p: string) => {
  if (p === "/truyen/muc-than-ky/") return fx("story-long.html");
  if (p === "/truyen/muc-than-ky/?tc=40") return fx("toc-last.html");
  const k = /\?tc=(\d+)$/.exec(p);
  return k ? longPage(Number(k[1])) : undefined;
};
const withTotal = (html: string, v: string | null) =>
  html.replace(/ data-total="\d+"/, v === null ? "" : ` data-total="${v}"`);
const src = makeTruyenhhCom();

/** Reads every page in order, handing each on (what the downloader does). */
async function walk(url: string, ctx: SourceCtx, onPage: (entries: TocEntry[], page: number, pages: number) => Promise<void>): Promise<void> {
  const reader = await src.openToc(url, ctx);
  for (let k = 1; k <= reader.pages; k++) {
    const p = await reader.read(k, ctx);
    await onPage(p.entries, p.page, p.pages);
  }
}

describe("truyenhh-com", () => {
  test("id, name and home", () => {
    expect(src).toMatchObject({ id: "truyenhh-com", name: "truyenhh.com", home: BASE });
  });

  test("suggestions gives Đề cử hôm nay and Truyện hot, names without the hidden '(đã hoàn thành)'", async () => {
    const rows = await src.suggestions(rig(() => fx("home.html")).ctx);
    expect(rows.map((r) => r.title)).toEqual(["Đề cử hôm nay", "Truyện hot"]);
    for (const r of rows) {
      expect(r.items.length).toBeGreaterThanOrEqual(5);
      for (const it of r.items) {
        expect(it.url).toMatch(/^https:\/\/truyenhh\.com\/truyen\/[^/]+\/$/);
        expect(it.cover).toMatch(/^https:\/\/truyenhh\.com\/wp-content\/uploads\//);
        expect(it.name.length).toBeGreaterThan(0);
        expect(it.name).not.toContain("(đã hoàn thành)");
      }
    }
    expect(rows[0]!.items[0]!.name).toBe("Nhặt Được Nữ Tổng Tài Xinh Đẹp Làm Vợ");
  });

  test("suggestions on a block page throws SourceLayoutChanged", async () => {
    await expect(src.suggestions(rig(() => BLOCK).ctx)).rejects.toBeInstanceOf(SourceLayoutChanged);
  });

  test("search encodes &, # and + in the trimmed query (robots.txt forbids /?s=, search alone skips it)", async () => {
    const { ctx, requested } = rig(() => fx("search-empty.html"));
    await src.search("  a & b#c+d  ", ctx);
    expect(requested).toEqual(["/?s=a%20%26%20b%23c%2Bd"]);
  });

  test("search reads hits from .sr-list only", async () => {
    const hits = await src.search("tien nhiem", rig(() => fx("search.html")).ctx);
    const hit = hits.find((h) => h.url === S);
    expect(hit).toMatchObject({ url: S, name: "Tiền Nhiệm Đều Là Alpha", author: "Ngôn Triều Mộ", chapters: 10 });
    expect(hit!.cover).toMatch(/^https:\/\/truyenhh\.com\/wp-content\/uploads\//);
    expect(hits.some((h) => h.name.includes("Siêu Cấp Cưng Chiều"))).toBe(false);
    for (const h of hits) expect(h.url).toMatch(/^https:\/\/truyenhh\.com\/truyen\/[^/]+\/$/);
  });

  test("a blank query makes no request; search-empty gives []", async () => {
    const none = rig(() => fx("search.html"));
    expect(await src.search("   ", none.ctx)).toEqual([]);
    expect(none.requested).toEqual([]);
    expect(await src.search("zzqxw", rig(() => fx("search-empty.html")).ctx)).toEqual([]);
  });

  test("a block page served as 200 is SourceLayoutChanged, never 'no results'", async () => {
    await expect(src.search("x", rig(() => BLOCK).ctx)).rejects.toBeInstanceOf(SourceLayoutChanged);
    await expect(src.search("x", rig(() => fx("story.html")).ctx)).rejects.toBeInstanceOf(SourceLayoutChanged);
  });

  test("an .sr-list with no readable hit and no empty-state is SourceLayoutChanged", async () => {
    const emptyList = `<div class="sr-list"></div>`;
    await expect(src.search("x", rig(() => emptyList).ctx)).rejects.toBeInstanceOf(SourceLayoutChanged);
    const brokenItems = `<div class="sr-list"><div class="sr-item"><h3 class="sr-title"><span>Mục Thần Ký</span></h3></div><div class="sr-item"></div></div>`;
    await expect(src.search("x", rig(() => brokenItems).ctx)).rejects.toBeInstanceOf(SourceLayoutChanged);
    const brokenWithEmpty = `<div class="empty-search-state">Không có</div><div class="sr-list"><div class="sr-item"></div></div>`;
    await expect(src.search("x", rig(() => brokenWithEmpty).ctx)).rejects.toBeInstanceOf(SourceLayoutChanged);
    const listWithEmpty = `<div class="sr-list"><div class="empty-search-state">Không có</div></div>`;
    expect(await src.search("x", rig(() => listWithEmpty).ctx)).toEqual([]);
  });

  test("a count written with a thousands dot is read whole", async () => {
    const html = `<div class="sr-list"><div class="sr-item"><a class="sr-cover" href="${L}"><img src="/wp-content/uploads/a.jpg"></a>
      <h3 class="sr-title"><a href="${L}">Mục Thần Ký</a></h3>
      <div class="sr-meta"><span><i class="far fa-feather-alt"></i>Trạch Trư</span><span><i class="far fa-list-ol"></i>1.988 chương</span><span><i class="far fa-eye"></i>1.234</span></div></div></div>`;
    const hits = await src.search("muc", rig(() => html).ctx);
    expect(hits).toEqual([{ url: L, name: "Mục Thần Ký", cover: "https://truyenhh.com/wp-content/uploads/a.jpg", author: "Trạch Trư", chapters: 1988 }]);
  });

  test("story reads name, author, cover, description, genres and the exact chapter count", async () => {
    const info = await src.story(S, rig(() => fx("story.html")).ctx);
    expect(info).toMatchObject({
      url: S,
      name: "Tiền Nhiệm Đều Là Alpha",
      author: "Ngôn Triều Mộ",
      description: "Mô tả giả.",
      genres: ["Đam Mỹ", "Đoản Văn", "Khoa Huyễn", "Sủng"],
      chapters: 10,
      chaptersApprox: false,
    });
    expect(info.cover).toBe("https://truyenhh.com/wp-content/uploads/2026/12/bia-truyen-tien-nhiem-deu-la-alpha-d188ff.jpg");
    const long = await src.story(L, rig(() => fx("story-long.html")).ctx);
    expect(long).toMatchObject({ name: "Mục Thần Ký", author: "Trạch Trư", chapters: 1988, chaptersApprox: false });
  });

  test("story on a block page throws SourceLayoutChanged", async () => {
    await expect(src.story(S, rig(() => BLOCK).ctx)).rejects.toBeInstanceOf(SourceLayoutChanged);
  });

  test("toc of a short story: one request, one page", async () => {
    const { ctx, requested } = rig(() => fx("story.html"));
    const calls: [TocEntry[], number, number][] = [];
    await walk(S, ctx, async (e, p, n) => void calls.push([e, p, n]));
    expect(requested).toEqual(["/truyen/tien-nhiem-deu-la-alpha/"]);
    expect(calls).toHaveLength(1);
    const [entries, page, pages] = calls[0]!;
    expect([page, pages]).toEqual([1, 1]);
    expect(entries).toHaveLength(10);
    expect(entries[0]).toEqual({ url: `${S}chuong-1/`, title: "Chương 1", index: 1 });
  });

  test("toc of a long story walks 40 pages through ?tc=N", async () => {
    const { ctx, requested } = rig(longToc);
    const seen: number[] = [];
    const all: TocEntry[] = [];
    await walk(L, ctx, async (e, p, n) => {
      expect(n).toBe(40);
      seen.push(p);
      all.push(...e);
    });
    expect(seen).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
    expect(requested[0]).toBe("/truyen/muc-than-ky/");
    expect(requested[1]).toBe("/truyen/muc-than-ky/?tc=2");
    expect(requested.at(-1)).toBe("/truyen/muc-than-ky/?tc=40");
    expect(all).toHaveLength(39 * 50 + 38); // = data-total 1988
    // The source skips number 1951, so the last data-o is 1989 although data-total is 1988.
    expect(all.at(-1)).toEqual({ url: `${L}chuong-1989/`, title: "Chương 1989", index: 1989 });
    expect(all.find((e) => e.index === 46)!.title).toBe("Rồng kìa");
  });

  test("reads the last page straight after page 1", async () => {
    const { ctx, requested } = rig(longToc);
    const reader = await src.openToc(L, ctx);
    expect(requested).toHaveLength(1);
    const last = await reader.read(reader.pages, ctx);
    expect(requested).toHaveLength(2);
    expect(requested[1]).toBe("/truyen/muc-than-ky/?tc=40");
    expect(last.entries.at(-1)!.index).toBe(1989);
  });

  test("read(1) costs no request", async () => {
    const { ctx, requested } = rig(longToc);
    const reader = await src.openToc(L, ctx);
    await reader.read(1, ctx);
    expect(requested).toHaveLength(1);
  });

  test("reading the same page again is not a repeat", async () => {
    const { ctx } = rig(longToc);
    const reader = await src.openToc(L, ctx);
    await reader.read(5, ctx);
    await expect(reader.read(5, ctx)).resolves.toMatchObject({ page: 5 });
  });

  test("a wrong page number still throws SourceLayoutChanged when pages are read out of order", async () => {
    const { ctx } = rig(() => fx("story-long.html"));
    const reader = await src.openToc(L, ctx);
    await expect(reader.read(7, ctx)).rejects.toBeInstanceOf(SourceLayoutChanged);
  });

  test("an aborted signal stops the toc before the next page", async () => {
    const ac = new AbortController();
    const { ctx, requested } = rig(() => fx("story-long.html"), ac.signal);
    await expect(
      walk(L, ctx, async () => {
        ac.abort();
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(requested).toEqual(["/truyen/muc-than-ky/"]);
  });

  test("a long story whose pager cannot be read throws before onPage (never a truncated toc)", async () => {
    const noPager = fx("story-long.html").replace(/<nav class="chuong-pager"[\s\S]*?<\/nav>/, "");
    expect(noPager).not.toContain("chuong-pager");
    let called = false;
    await expect(walk(L, rig(() => noPager).ctx, async () => void (called = true))).rejects.toBeInstanceOf(SourceLayoutChanged);
    expect(called).toBe(false);
  });

  test.each([null, "", " ", "abc", "0", "-3", "12.5"])("a paged toc with data-total %j throws before onPage", async (v) => {
    const html = withTotal(fx("story-long.html"), v);
    let called = false;
    await expect(walk(L, rig(() => html).ctx, async () => void (called = true))).rejects.toBeInstanceOf(SourceLayoutChanged);
    expect(called).toBe(false);
  });

  test("a pager that cannot hold data-total chapters throws before onPage", async () => {
    const html = withTotal(fx("story-long.html"), "2001"); // 40 pages * 50 rows = 2000 < 2001
    let called = false;
    await expect(walk(L, rig(() => html).ctx, async () => void (called = true))).rejects.toBeInstanceOf(SourceLayoutChanged);
    expect(called).toBe(false);
  });

  test("a site that ignores ?tc= (page 1 every time) throws, page 2 is never handed on", async () => {
    const pages: number[] = [];
    await expect(walk(L, rig(() => fx("story-long.html")).ctx, async (_e, p) => void pages.push(p))).rejects.toBeInstanceOf(SourceLayoutChanged);
    expect(pages).toEqual([1]);
  });

  test("a page that marks itself k but repeats urls already seen throws", async () => {
    // Marker says 2 but the rows are page 1's.
    const fake = fx("story-long.html")
      .replace('<span class="cp-btn current" aria-current="page">1</span>', '<span class="cp-btn current" aria-current="page">2</span>')
      .replace("Trang <b>1</b>", "Trang <b>2</b>");
    const pages: number[] = [];
    const ctx = rig((p) => (p.endsWith("?tc=2") ? fake : longToc(p))).ctx;
    await expect(walk(L, ctx, async (_e, p) => void pages.push(p))).rejects.toBeInstanceOf(SourceLayoutChanged);
    expect(pages).toEqual([1]);
  });

  test("a page without a current-page marker throws", async () => {
    const bare = longPage(2).replace(/<span class="cp-btn current"[^>]*>\d+<\/span>/, "").replace(/Trang <b>\d+<\/b>/, "");
    const pages: number[] = [];
    const ctx = rig((p) => (p.endsWith("?tc=2") ? bare : longToc(p))).ctx;
    await expect(walk(L, ctx, async (_e, p) => void pages.push(p))).rejects.toBeInstanceOf(SourceLayoutChanged);
    expect(pages).toEqual([1]);
  });

  test.each([null, "", "abc"])("story with data-total %j throws SourceLayoutChanged (never 0 chapters)", async (v) => {
    await expect(src.story(S, rig(() => withTotal(fx("story.html"), v)).ctx)).rejects.toBeInstanceOf(SourceLayoutChanged);
  });

  test("a short toc with data-total \"\" throws instead of reading 0", async () => {
    let called = false;
    const html = withTotal(fx("story.html"), "");
    await expect(walk(S, rig(() => html).ctx, async () => void (called = true))).rejects.toBeInstanceOf(SourceLayoutChanged);
    expect(called).toBe(false);
  });

  test("a toc block page throws SourceLayoutChanged", async () => {
    await expect(walk(S, rig(() => BLOCK).ctx, async () => {})).rejects.toBeInstanceOf(SourceLayoutChanged);
  });

  test("an open chapter gives its paragraphs and no title when the heading is only the number", async () => {
    const r = await src.chapter(`${S}chuong-1/`, rig(() => fx("chapter-open.html")).ctx);
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    const paras = r.text.split("\n\n");
    expect(paras).toHaveLength(12);
    expect(paras[0]).toMatch(/^Đoạn giả số 1\./);
    expect(r.title).toBeUndefined();
  });

  test("the chapter title drops the 'Chương N:' prefix", async () => {
    const html = `<span class="rh-chuong">Chương 46: Rồng kìa</span><div class="chuong-content"><p>x</p></div>`;
    expect(await src.chapter(`${L}chuong-46/`, rig(() => html).ctx)).toEqual({ kind: "ok", text: "x", title: "Rồng kìa" });
  });

  test("ads, scripts and styles in the chapter body never reach the text; entities are decoded", async () => {
    const html =
      '<div class="chuong-content"><p>Một &amp; hai</p><p>ba</p><div class="th-qc">QC</div><script>x</script>' +
      '<style>.a{}</style><div class="th-aff-slot">Mua ngay</div></div>';
    expect(await src.chapter(`${S}chuong-1/`, rig(() => html).ctx)).toEqual({ kind: "ok", text: "Một & hai\n\nba", title: undefined });
  });

  test("an empty .chuong-content gives empty text", async () => {
    const html = '<div class="chuong-content"> <div class="th-qc">QC</div> </div>';
    expect(await src.chapter(`${S}chuong-1/`, rig(() => html).ctx)).toEqual({ kind: "ok", text: "", title: undefined });
  });

  test("a chapter page without .chuong-content, or a block page throws SourceLayoutChanged", async () => {
    const url = `${S}chuong-1/`;
    await expect(src.chapter(url, rig(() => fx("story.html")).ctx)).rejects.toBeInstanceOf(SourceLayoutChanged);
    await expect(src.chapter(url, rig(() => BLOCK).ctx)).rejects.toBeInstanceOf(SourceLayoutChanged);
  });

  test("only search skips robots.txt: a disallowed chapter path is refused", async () => {
    const { ctx, requested } = rig(() => fx("chapter-open.html"));
    await expect(src.chapter(`${BASE}kho-luu-tru/x/`, ctx)).rejects.toBeInstanceOf(SourceRefused);
    expect(requested).toEqual([]);
  });

  test("owns accepts https://truyenhh.com/... only", () => {
    expect(src.owns("https://truyenhh.com/truyen/a/")).toBe(true);
    expect(src.owns("http://truyenhh.com/truyen/a/")).toBe(false);
    expect(src.owns("file:///etc/passwd")).toBe(false);
    expect(src.owns("https://truyenhh.com.evil.com/a/")).toBe(false);
    expect(src.owns("https://evil.com/truyenhh.com/")).toBe(false);
    expect(src.owns("https://truyenhh.com@evil.com/")).toBe(false);
    const e2e = makeTruyenhhCom("http://127.0.0.1:5000/");
    expect(e2e.owns("http://127.0.0.1:5000/truyen/a/")).toBe(true);
    expect(e2e.owns("https://truyenhh.com/truyen/a/")).toBe(false);
  });
});
