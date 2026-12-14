// Source: webnovel.vn (free chapters only). Selectors come from the 2026-12-13 survey and the fixtures; every
// required one that is missing throws SourceLayoutChanged instead of returning an empty list. Spec phase 6a, 4.3.
import { parse, type HTMLElement } from "node-html-parser";
import { SourceLayoutChanged } from "./errors";
import type { ChapterResult, Source, SourceCtx, StoryCard, StoryInfo, TocEntry } from "./types";

const NAME = "webnovel.vn";
const DEFAULT_BASE = "https://webnovel.vn/";
const PER_PAGE = 20;
const SUGGESTION_ROWS = ["Bảng xếp hạng", "Truyện mới ra mắt"];

const layout = (detail: string) => new SourceLayoutChanged(NAME, detail);
const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** HTML with `<br>` as line breaks → decoded text, one trimmed non-empty line per paragraph. */
function paragraphs(el: HTMLElement): string[] {
  const html = el.innerHTML.replace(/<br\s*\/?>/gi, "\n");
  return parse(`<div>${html}</div>`)
    .text.split("\n")
    .map(clean)
    .filter((l) => l.length > 0);
}

// Lines the site adds around the story: copyright / "published at" notices.
const JUNK = [/^©/, /truyện được đăng tại/i, /^nguồn:\s*webnovel/i];
const notJunk = (l: string) => !JUNK.some((re) => re.test(l));

export function makeWebnovelVn(base: string = DEFAULT_BASE): Source {
  const root = base.endsWith("/") ? base : `${base}/`;
  const abs = (href: string) => new URL(href, root).toString();

  const page = async (url: string, ctx: SourceCtx) =>
    parse((await ctx.http.getText(url, { signal: ctx.signal, priority: ctx.priority })).text);

  const cover = (img: HTMLElement | null) => {
    const v = img?.getAttribute("data-src") || img?.getAttribute("src");
    return v ? abs(v) : undefined;
  };

  function suggestionRow(doc: HTMLElement, title: string): StoryCard[] {
    const h = doc.querySelectorAll("h2").find((e) => clean(e.text) === title);
    let sec: HTMLElement | null = h?.parentNode ?? null;
    while (sec && sec.tagName !== "SECTION") sec = sec.parentNode;
    if (!sec) throw layout(`không thấy khối "${title}"`);
    const scope = sec.querySelector('[role="tabpanel"]') ?? sec;
    const seen = new Set<string>();
    const items: StoryCard[] = [];
    for (const a of scope.querySelectorAll("a.ranking__link, a.book-card")) {
      const href = a.getAttribute("href");
      const name = clean(a.querySelector(".ranking__name, .book-card__title")?.text ?? a.getAttribute("title") ?? "");
      if (!href || !name) continue;
      const url = abs(href);
      if (seen.has(url)) continue;
      seen.add(url);
      items.push({ url, name, cover: cover(a.querySelector("img")) });
    }
    if (items.length === 0) throw layout(`khối "${title}" không có truyện`);
    return items;
  }

  function pageCount(doc: HTMLElement): number {
    const max = Number(doc.querySelector("button.pagination__go-btn")?.getAttribute("data-max"));
    if (Number.isInteger(max) && max >= 1) return max;
    if (doc.querySelector("a.chapter-item__link")) return 1; // a short story has no pager
    throw layout("không thấy phân trang mục lục");
  }

  function tocEntries(doc: HTMLElement): TocEntry[] {
    const links = doc.querySelectorAll("a.chapter-item__link");
    if (links.length === 0) throw layout("không thấy mục lục");
    return links.map((a) => {
      const href = a.getAttribute("href");
      const index = Number(clean(a.querySelector(".chapter-item__index")?.text ?? ""));
      const title = clean(a.querySelector(".chapter-item__title")?.text ?? "");
      if (!href || !Number.isInteger(index) || !title) throw layout("mục lục có mục thiếu địa chỉ, số hay tên");
      return { url: abs(href), title, index };
    });
  }

  return {
    id: "webnovel-vn",
    name: NAME,
    home: root,
    owns: (url) => url.startsWith(root) && !url.slice(root.length).startsWith("@"),

    async suggestions(ctx) {
      const doc = await page(root, ctx);
      return SUGGESTION_ROWS.map((title) => ({ title, items: suggestionRow(doc, title) }));
    },

    async search(query, ctx) {
      const q = query.trim();
      if (!q) return [];
      const doc = await page(`${root}tim-kiem/?tukhoa=${encodeURIComponent(q)}`, ctx);
      const box = doc.querySelector(".results__container");
      if (!box) throw layout("không thấy danh sách kết quả tìm kiếm");
      return box.querySelectorAll("a.catx-card").flatMap((a): StoryCard[] => {
        const href = a.getAttribute("href");
        const name = clean(a.querySelector(".catx-card__title")?.text ?? "");
        if (!href || !name) return [];
        const count = a
          .querySelectorAll(".catx-meta__text")
          .map((e) => /^(\d+)\s*chương/i.exec(clean(e.text)))
          .find(Boolean);
        const author = clean(a.querySelector('[data-att="author"]')?.text ?? "");
        return [{ url: abs(href), name, cover: cover(a.querySelector("img")), author: author || undefined, chapters: count ? Number(count[1]) : undefined }];
      });
    },

    async story(url, ctx): Promise<StoryInfo> {
      const doc = await page(url, ctx);
      const name = clean(doc.querySelector("h1.book-detail__title")?.text ?? "");
      if (!name) throw layout("trang truyện không có tên");
      const og = doc.querySelector('meta[property="og:image"]')?.getAttribute("content");
      const author = clean(doc.querySelector(".book-detail__author a")?.text ?? "");
      const summary = doc.querySelector(".book-detail__summary");
      const description = summary ? paragraphs(summary).filter(notJunk).join("\n\n") : "";
      const pages = pageCount(doc);
      return {
        url,
        name,
        cover: og ? abs(og) : cover(doc.querySelector(".book-detail__cover img")),
        author: author || undefined,
        description: description || undefined,
        genres: doc.querySelectorAll(".book-detail__genres a.genre").map((e) => clean(e.text)).filter(Boolean),
        chapters: pages * PER_PAGE,
        chaptersApprox: true,
      };
    },

    async toc(url, ctx, onPage) {
      const first = await page(url, ctx);
      const pages = pageCount(first);
      await onPage(tocEntries(first), 1, pages);
      const slug = new URL(url, root).pathname.replace(/\/+$/, "");
      for (let k = 2; k <= pages; k++) {
        if (ctx.signal?.aborted) throw Object.assign(new Error("Aborted"), { name: "AbortError" });
        await onPage(tocEntries(await page(`${new URL(root).origin}${slug}/${k}/`, ctx)), k, pages);
      }
    },

    async chapter(url, ctx): Promise<ChapterResult> {
      const doc = await page(url, ctx);
      const body = doc.querySelector("#chapter-c");
      if (!body) throw layout("trang chương không có #chapter-c");
      if (body.querySelector(".unlock__chapter")) return { kind: "locked" };
      const text = paragraphs(body).filter(notJunk).join("\n\n");
      const heading = clean(doc.querySelector(".reader__chapter")?.text ?? "");
      const title = heading.replace(/^Chương\s+\d+\s*[:.\-–]\s*/i, "") || undefined;
      return { kind: "ok", text, title };
    },
  };
}
