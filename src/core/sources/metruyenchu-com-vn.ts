// Source: metruyenchu.com.vn. Selectors come from the 2026-12-30 survey and the fixtures (spec
// docs/superpowers/specs/2026-12-30-nguon-metruyenchu-design.md); every required one that is missing throws
// SourceLayoutChanged instead of returning an empty list, so a block page served with HTTP 200 is never saved.
import { parse, type HTMLElement } from "node-html-parser";
import { SourceLayoutChanged } from "./errors";
import { clean, paragraphs } from "./html";
import type { ChapterResult, Source, SourceCtx, StoryCard, StoryInfo, TocEntry } from "./types";

const NAME = "metruyenchu.com.vn";
const DEFAULT_BASE = "https://metruyenchu.com.vn/";
const PREFIX = /^Chương\s+\d+\s*[:.\-–]\s*/i;
const ONLY_NUMBER = /^Chương\s+\d+$/i;
const NO_AUTHOR = "Đang cập nhật";
const NO_RESULTS = "Không có kết quả nào";
/** Elements an empty chapter body may hold: the site's blank chapters are whitespace in these, nothing else. */
const BLANK_TAGS = new Set(["P", "BR", "DIV", "SPAN"]);

const layout = (detail: string) => new SourceLayoutChanged(NAME, detail);

/** The number after "Số chương :" in one of `els`, or null when none holds it. */
function chapterCount(els: HTMLElement[]): number | null {
  for (const el of els) {
    const m = /Số chương\s*:\s*([\d.]+)/i.exec(clean(el.text));
    if (m) return Number(m[1]!.replace(/\./g, ""));
  }
  return null;
}

/** The page number `.paging a.active` marks as current, or null. */
function activePage(doc: HTMLElement): number | null {
  const v = clean(doc.querySelector(".paging a.active")?.text ?? "");
  return /^\d+$/.test(v) ? Number(v) : null;
}

export function makeMetruyenchuComVn(base: string = DEFAULT_BASE): Source {
  const root = base.endsWith("/") ? base : `${base}/`;
  const abs = (href: string) => new URL(href, root).toString();

  const text = async (url: string, ctx: SourceCtx) => (await ctx.http.getText(url, { signal: ctx.signal, priority: ctx.priority, onWait: ctx.onWait })).text;
  const page = async (url: string, ctx: SourceCtx) => parse(await text(url, ctx));

  const cover = (img: HTMLElement | null) => {
    const v = img?.getAttribute("data-src") || img?.getAttribute("src");
    return v ? abs(v) : undefined;
  };

  /** One card per item: link from the first `a[href]`, name from `h3`. */
  function cards(items: HTMLElement[], row: string): StoryCard[] {
    const seen = new Set<string>();
    const out: StoryCard[] = [];
    for (const it of items) {
      const href = it.querySelector("a[href]")?.getAttribute("href");
      const name = clean(it.querySelector("h3")?.text ?? "");
      if (!href || !name) continue;
      const url = abs(href);
      if (seen.has(url)) continue;
      seen.add(url);
      out.push({ url, name, cover: cover(it.querySelector("img")) });
    }
    if (out.length === 0) throw layout(`khối "${row}" không có truyện`);
    return out;
  }

  /** Toc entries of one page; `index` is filled in by the caller (it is the place in the list, not the chapter number). */
  function tocLinks(scope: HTMLElement): Omit<TocEntry, "index">[] {
    const links = scope.querySelectorAll("li a");
    if (links.length === 0) throw layout("không thấy mục lục");
    return links.map((a) => {
      const href = a.getAttribute("href");
      const t = clean(a.text);
      if (!href || !t) throw layout("mục lục có mục thiếu địa chỉ hay tên");
      return { url: abs(href), title: t.replace(PREFIX, "") || t };
    });
  }

  /** The largest k of `page(<bid>,<k>)` in the `.paging` of one toc page, 1 when it names none. */
  function lastNamedPage(doc: HTMLElement, bid: string | null): number {
    let last = 1;
    for (const m of (doc.querySelector(".paging")?.innerHTML ?? "").matchAll(/page\(\s*(\d+)\s*,\s*(\d+)\s*\)/g)) {
      if (bid !== null && m[1] !== bid) throw layout("phân trang mục lục không khớp mã truyện");
      last = Math.max(last, Number(m[2]));
    }
    return last;
  }

  /**
   * Number of toc pages as the first page tells it (`lastNamedPage`). Without a pager, a full first page (100 or more
   * entries) is only accepted when "Số chương" says it holds every chapter, so a truncated toc is never saved.
   */
  function pageCount(doc: HTMLElement, rows: number, bid: string | null): number {
    const pages = lastNamedPage(doc, bid);
    if (pages > 1) {
      if (bid === null) throw layout("trang truyện không có mã truyện");
      return pages;
    }
    if (rows >= 100) {
      const total = chapterCount(doc.querySelectorAll("li"));
      if (total === null || total > rows) throw layout("không thấy phân trang mục lục");
    }
    return 1;
  }

  /** Body of a toc page served as JSON `{ data: "<html>" }`. */
  function listPage(body: string): HTMLElement {
    let data: unknown;
    try {
      data = (JSON.parse(body) as { data?: unknown } | null)?.data;
    } catch {
      throw layout("trang mục lục không phải JSON");
    }
    if (typeof data !== "string") throw layout("trang mục lục không có dữ liệu");
    return parse(data);
  }

  return {
    id: "metruyenchu-com-vn",
    name: NAME,
    home: root,
    owns: (url) => url.startsWith(root) && !url.slice(root.length).startsWith("@"),

    async suggestions(ctx) {
      const doc = await page(root, ctx);
      const full = doc
        .querySelectorAll(".full-wrapper")
        .find((w) => w.querySelectorAll("h2").some((h) => clean(h.text).toLowerCase() === "truyện đã hoàn thành"));
      return [
        { title: "Truyện hot", items: cards(doc.querySelectorAll("#slide .item"), "Truyện hot") },
        { title: "Truyện đã hoàn thành", items: cards(full?.querySelectorAll(".item") ?? [], "Truyện đã hoàn thành") },
      ];
    },

    async search(query, ctx) {
      const q = query.trim();
      if (!q) return [];
      const doc = await page(`${root}search?q=${encodeURIComponent(q)}`, ctx);
      const none = clean(doc.querySelector(".title-list")?.text ?? "").includes(NO_RESULTS);
      const items = doc.querySelector(".truyen-list")?.querySelectorAll(".item") ?? [];
      const hits = items.flatMap((it): StoryCard[] => {
        const a = it.querySelector("h3 a");
        const href = a?.getAttribute("href");
        const name = clean(a?.text ?? "");
        if (!href || !name) return [];
        const author = clean(it.querySelectorAll("a").find((x) => (x.getAttribute("href") ?? "").includes("/tac-gia/"))?.text ?? "");
        return [
          {
            url: abs(href),
            name,
            cover: cover(it.querySelector("img")),
            author: author && author !== NO_AUTHOR ? author : undefined,
            chapters: chapterCount(it.querySelectorAll("p.line")) ?? undefined,
          },
        ];
      });
      // Items none of which parse, or no items and no "no results" note, is a changed layout, not 0 hits.
      if (hits.length === 0 && (items.length > 0 || !none)) throw layout("không đọc được kết quả tìm kiếm");
      return hits;
    },

    async story(url, ctx): Promise<StoryInfo> {
      const doc = await page(url, ctx);
      const name = clean(doc.querySelector("h1[itemprop=name]")?.text ?? "");
      if (!name) throw layout("trang truyện không có tên");
      const chapters = chapterCount(doc.querySelectorAll("li"));
      if (chapters === null) throw layout("trang truyện không có số chương");
      const og = doc.querySelector('meta[property="og:image"]')?.getAttribute("content");
      const author = clean(doc.querySelector("[itemprop=author]")?.text ?? "");
      const intro = doc.querySelector("[itemprop=description]");
      const description = intro ? paragraphs(intro).join("\n\n") : "";
      return {
        url,
        name,
        cover: og ? abs(og) : cover(doc.querySelector("img[itemprop=image]")),
        author: author && author !== NO_AUTHOR ? author : undefined,
        description: description || undefined,
        genres: doc.querySelectorAll(".li--genres a").map((e) => clean(e.text)).filter(Boolean),
        chapters,
        // The page's count can be off (pham-vo-thanh-noi says 73, its toc has 74), so it never has to match the toc.
        chaptersApprox: true,
      };
    },

    async openToc(url, ctx) {
      const first = await page(url, ctx);
      const list = first.querySelector("#chapter-list");
      if (!list) throw layout("không thấy mục lục");
      const firstLinks = tocLinks(list);
      const rows = firstLinks.length;
      const bid = first.querySelector("input[name=bid]")?.getAttribute("value")?.trim() || null;
      let pages = pageCount(first, rows, bid); // before it is handed on: a truncated toc is never read
      const read = new Map<number, Set<string>>(); // urls of each page read
      const take = (k: number, links: Omit<TocEntry, "index">[]): TocEntry[] => {
        const others = new Set<string>();
        for (const [p, urls] of read) if (p !== k) for (const u of urls) others.add(u);
        const mine = new Set<string>();
        for (const e of links) {
          if (others.has(e.url) || mine.has(e.url)) throw layout("mục lục lặp lại một chương đã có");
          mine.add(e.url);
        }
        read.set(k, mine);
        return links.map((e, i) => ({ ...e, index: (k - 1) * rows + i + 1 }));
      };
      const firstEntries = take(1, firstLinks);
      return {
        get pages() {
          return pages;
        },
        async read(k, rctx) {
          if (k === 1) return { entries: firstEntries, page: 1, pages };
          if (!Number.isInteger(k) || k < 1 || k > pages) throw new RangeError(`trang mục lục ${k} ngoài phạm vi`);
          if (rctx.signal?.aborted) throw Object.assign(new Error("Aborted"), { name: "AbortError" });
          const doc = listPage(await text(`${root}get/listchap/${bid}?page=${k}`, rctx));
          // Asked past its last page, the site serves page 1 again: the page must say it is page k, every page but the
          // last must be as long as page 1, and no url may repeat. Everything is checked before the page is handed on.
          if (activePage(doc) !== k) throw layout(`trang mục lục ${k} không đúng trang`);
          // A pager without the "Cuối" link names only nearby pages, and a story may grow meanwhile: read on, never cut.
          pages = Math.max(pages, lastNamedPage(doc, bid));
          const links = tocLinks(doc);
          if (k < pages ? links.length !== rows : links.length > rows) throw layout(`trang mục lục ${k} không đủ chương`);
          return { entries: take(k, links), page: k, pages };
        },
      };
    },

    async chapter(url, ctx): Promise<ChapterResult> {
      const doc = await page(url, ctx);
      const body = doc.querySelector(".truyen");
      const heading = doc.querySelector(".current-chapter");
      if (!body || !heading) throw layout("trang chương không có .truyen hay tiêu đề");
      for (const e of body.querySelectorAll("script, style")) e.remove();
      // The site's newest chapter asks for a code (#formcode) instead of showing its text: locked, whatever else is there.
      if (body.querySelector("#formcode")) return { kind: "locked" };
      const h = clean(heading.text);
      const title = ONLY_NUMBER.test(h) ? undefined : h.replace(PREFIX, "") || undefined;
      const text = paragraphs(body).join("\n\n");
      if (text) return { kind: "ok", text, title };
      // An element other than blank p/br/div/span (an image, a form...) is something new: a changed layout.
      if (body.querySelectorAll("*").some((e) => !BLANK_TAGS.has(e.tagName))) throw layout("trang chương có nội dung lạ");
      // The site really serves some chapters with a blank body (hoa-son-tai-khoi from chương 345). The elements are all
      // there, so this is not a missing one turned into an empty chapter: acceptChapterText (core/library) turns the
      // empty text into an error of this chapter alone, it is never saved, and the download goes on with the next one.
      return { kind: "ok", text: "", title };
    },
  };
}
