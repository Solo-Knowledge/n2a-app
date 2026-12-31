// A scripted Source for the library tests (downloads, source check). Test-only.
import type { ChapterResult, Source, SourceCtx, StoryInfo, TocEntry, TocPage } from "../sources/types";

export const LONG = "Đây là một câu khá dài của truyện giả để đủ độ dài. ".repeat(10);
export const chUrl = (n: number) => `https://example.test/c/${n}`;
export const fakeInfo = (url: string): StoryInfo => ({ url, name: url, genres: [], chapters: 12, chaptersApprox: false });

export type Fake = Source & { pages: number; entries: TocEntry[] | null; order: string[]; calls: { chapter: number[]; toc: number; ctxs: SourceCtx[] }; chapterFn: (n: number, ctx: SourceCtx) => Promise<ChapterResult>; tocFn: (page: number) => void };
export function fakeSource(id = "fake-src"): Fake {
  const f: Fake = {
    id, name: id, home: "https://example.test", owns: () => true,
    suggestions: async () => [], search: async () => [], story: async (u) => fakeInfo(u),
    pages: 3,
    entries: null,
    order: [],
    calls: { chapter: [], toc: 0, ctxs: [] },
    tocFn: () => {},
    chapterFn: async (n) => (n <= 6 ? { kind: "ok", text: LONG } : { kind: "locked" }),
    openToc: async (_u, ctx) => {
      f.calls.toc++;
      f.calls.ctxs.push(ctx);
      const all = f.entries;
      const pages = all ? Math.max(1, Math.ceil(all.length / 4)) : f.pages;
      const make = (p: number): TocEntry[] =>
        all
          ? all.slice((p - 1) * 4, p * 4)
          : [1, 2, 3, 4].map((i) => ({ url: chUrl((p - 1) * 4 + i), title: `Hồi ${(p - 1) * 4 + i}`, index: (p - 1) * 4 + i }));
      const read = async (p: number): Promise<TocPage> => {
        f.tocFn(p);
        f.order.push(`toc:${p}`);
        return { entries: make(p), page: p, pages };
      };
      // Page 1 is read by openToc itself.
      const first = await read(1);
      return { pages, read: async (p) => (p === 1 ? first : read(p)) };
    },
    chapter: async (url, ctx) => {
      const n = Number(url.split("/").pop());
      f.calls.chapter.push(n);
      f.order.push(`ch:${n}`);
      f.calls.ctxs.push(ctx);
      return f.chapterFn(n, ctx);
    },
  };
  return f;
}

