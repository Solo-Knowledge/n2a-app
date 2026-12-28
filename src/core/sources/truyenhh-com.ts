// Source: truyenhh.com. Selectors come from the 2026-12-28 survey and the fixtures (spec
// docs/superpowers/specs/2026-12-28-nguon-truyenhh-design.md); every required one that is missing throws
// SourceLayoutChanged instead of returning an empty list, so a block page served with HTTP 200 is never saved.
import { parse, type HTMLElement } from "node-html-parser";
import { SourceLayoutChanged } from "./errors";
import { clean, paragraphs } from "./html";
import type { ChapterResult, Source, SourceCtx, StoryCard, StoryInfo, TocEntry } from "./types";

const NAME = "truyenhh.com";
const DEFAULT_BASE = "https://truyenhh.com/";
const PREFIX = /^Chương\s+\d+\s*[:.\-–]\s*/i;
const ONLY_NUMBER = /^Chương\s+\d+$/i;
const AD = "script, style, .th-qc, .th-aff-slot";

const layout = (detail: string) => new SourceLayoutChanged(NAME, detail);

/** Text of a story-name element without the hidden " (đã hoàn thành)" screen-reader note. */
function storyName(el: HTMLElement | null): string {
  if (!el) return "";
  for (const e of el.querySelectorAll(".screen-reader-text")) e.remove();
  return clean(el.text);
}

/** The `span` of `.sr-meta` holding the icon `cls`, as text. */
const metaSpan = (item: HTMLElement, cls: string) =>
  clean(item.querySelectorAll(".sr-meta span").find((s) => s.querySelector(`.${cls}`))?.text ?? "");

export function makeTruyenhhCom(base: string = DEFAULT_BASE): Source {
  const root = base.endsWith("/") ? base : `${base}/`;
  const origin = new URL(root).origin;
  const abs = (href: string) => new URL(href, root).toString();

  const page = async (url: string, ctx: SourceCtx, ignoreRobots?: true) =>
    parse((await ctx.http.getText(url, { signal: ctx.signal, priority: ctx.priority, ignoreRobots })).text);

  const cover = (img: HTMLElement | null) => {
    const v = img?.getAttribute("data-src") || img?.getAttribute("src");
    return v ? abs(v) : undefined;
  };

  function cards(doc: HTMLElement, itemSel: string, titleSel: string, row: string): StoryCard[] {
    const seen = new Set<string>();
    const items: StoryCard[] = [];
    for (const it of doc.querySelectorAll(itemSel)) {
      const a = it.querySelector(titleSel);
      const href = a?.getAttribute("href");
      const name = storyName(a);
      if (!href || !name) continue;
      const url = abs(href);
      if (seen.has(url)) continue;
      seen.add(url);
      items.push({ url, name, cover: cover(it.querySelector("img")) });
    }
    if (items.length === 0) throw layout(`khối "${row}" không có truyện`);
    return items;
  }

  /** Number of toc pages; a toc with no readable pager but more chapters than this page shows is refused. */
  function pageCount(doc: HTMLElement, rows: number): number {
    const pager = doc.querySelector(".chuong-pager");
    if (pager) {
      const max = Math.max(...pager.querySelectorAll("[data-page]").map((e) => Number(e.getAttribute("data-page"))).filter(Number.isInteger));
      if (!Number.isInteger(max) || max < 1) throw layout("không đọc được phân trang mục lục");
      return max;
    }
    const total = Number(doc.querySelector(".truyen-detail")?.getAttribute("data-total") ?? NaN);
    if (!Number.isInteger(total)) throw layout("trang truyện không có số chương");
    if (total > rows) throw layout("không thấy phân trang mục lục");
    return 1;
  }

  function tocEntries(doc: HTMLElement): TocEntry[] {
    const rows = doc.querySelectorAll(".js-chap-list .chuong-row");
    if (rows.length === 0) throw layout("không thấy mục lục");
    return rows.map((r) => {
      const a = r.querySelector("a");
      const href = a?.getAttribute("href");
      const index = Number(r.getAttribute("data-o"));
      const text = clean(a?.text ?? "");
      if (!href || !Number.isInteger(index) || !text) throw layout("mục lục có mục thiếu địa chỉ, số hay tên");
      return { url: abs(href), title: text.replace(PREFIX, "") || text, index };
    });
  }

  return {
    id: "truyenhh-com",
    name: NAME,
    home: root,
    owns: (url) => url.startsWith(root) && !url.slice(root.length).startsWith("@"),

    async suggestions(ctx) {
      const doc = await page(root, ctx);
      return [
        { title: "Đề cử hôm nay", items: cards(doc, ".shelf .shelf-item", ".shelf-title a", "Đề cử hôm nay") },
        { title: "Truyện hot", items: cards(doc, ".home-hot .truyen-col", ".truyen-col-title a", "Truyện hot") },
      ];
    },

    async search(query, ctx) {
      const q = query.trim();
      if (!q) return [];
      // robots.txt disallows /?s=*. The user chose to search through it anyway (spec, "Ngoại lệ robots.txt"): this one
      // request, made only when the user presses Tìm, is the only one that skips robots.txt. Gap, back-off and
      // user-agent stay the same.
      const doc = await page(`${root}?s=${encodeURIComponent(q)}`, ctx, true);
      const list = doc.querySelector(".sr-list");
      if (!list) {
        if (doc.querySelector(".empty-search-state")) return [];
        throw layout("không thấy danh sách kết quả tìm kiếm");
      }
      // Only .sr-list: the sidebar's rankings also link to stories.
      return list.querySelectorAll(".sr-item").flatMap((it): StoryCard[] => {
        const a = it.querySelector(".sr-title a");
        const href = a?.getAttribute("href");
        const name = storyName(a);
        if (!href || !name) return [];
        const author = metaSpan(it, "fa-feather-alt");
        const count = /^([\d.]+)\s*chương/i.exec(metaSpan(it, "fa-list-ol"));
        return [{ url: abs(href), name, cover: cover(it.querySelector("img")), author: author || undefined, chapters: count ? Number(count[1]!.replace(/\./g, "")) : undefined }];
      });
    },

    async story(url, ctx): Promise<StoryInfo> {
      const doc = await page(url, ctx);
      const name = storyName(doc.querySelector("h1"));
      if (!name) throw layout("trang truyện không có tên");
      const chapters = Number(doc.querySelector(".truyen-detail")?.getAttribute("data-total") ?? NaN);
      if (!Number.isInteger(chapters) || chapters < 0) throw layout("trang truyện không có số chương");
      const og = doc.querySelector('meta[property="og:image"]')?.getAttribute("content");
      const info = doc.querySelector(".truyen-detail-info") ?? doc;
      const author = clean(info.querySelectorAll("a").find((a) => (a.getAttribute("href") ?? "").includes("/tac-gia/"))?.text ?? "");
      const intro = doc.querySelector(".truyen-intro-body");
      const description = intro ? paragraphs(intro).join("\n\n") : "";
      return {
        url,
        name,
        cover: og ? abs(og) : cover(doc.querySelector(".truyen-detail-cover img")),
        author: author || undefined,
        description: description || undefined,
        genres: doc.querySelectorAll(".truyen-detail-genre a").map((e) => clean(e.text)).filter(Boolean),
        chapters,
        chaptersApprox: false,
      };
    },

    async toc(url, ctx, onPage) {
      const first = await page(url, ctx);
      const entries = tocEntries(first);
      const pages = pageCount(first, entries.length); // before onPage: a truncated toc is never handed on
      await onPage(entries, 1, pages);
      const path = new URL(url, root).pathname;
      for (let k = 2; k <= pages; k++) {
        if (ctx.signal?.aborted) throw Object.assign(new Error("Aborted"), { name: "AbortError" });
        await onPage(tocEntries(await page(`${origin}${path}?tc=${k}`, ctx)), k, pages);
      }
    },

    async chapter(url, ctx): Promise<ChapterResult> {
      const doc = await page(url, ctx);
      const body = doc.querySelector(".chuong-content");
      if (!body) throw layout("trang chương không có .chuong-content");
      for (const e of body.querySelectorAll(AD)) e.remove();
      const text = paragraphs(body).join("\n\n");
      // Never { kind: "locked" }: no locked chapter was seen in the survey, so its HTML is unknown. A page that does not
      // hold the text (locked or anything else) has no or an empty .chuong-content and fails here instead of being saved.
      if (!text) throw layout("nội dung chương rỗng");
      const heading = clean(doc.querySelector(".rh-chuong")?.text ?? "");
      const title = ONLY_NUMBER.test(heading) ? undefined : heading.replace(PREFIX, "") || undefined;
      return { kind: "ok", text, title };
    },
  };
}
