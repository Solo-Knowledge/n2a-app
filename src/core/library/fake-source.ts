// A scripted Source for the library tests (downloads, source check). Test-only.
import type { ChapterResult, Source, SourceCtx, StoryInfo, TocEntry } from "../sources/types";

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
    toc: async (_u, ctx, onPage) => {
      f.calls.toc++;
      f.calls.ctxs.push(ctx);
      if (f.entries) {
        const all = f.entries;
        const n = Math.max(1, Math.ceil(all.length / 4));
        for (let p = 1; p <= n; p++) {
          f.tocFn(p);
          f.order.push(`toc:${p}`);
          await onPage(all.slice((p - 1) * 4, p * 4), p, n);
        }
        return;
      }
      for (let p = 1; p <= f.pages; p++) {
        f.tocFn(p);
        f.order.push(`toc:${p}`);
        const es: TocEntry[] = [1, 2, 3, 4].map((i) => ({ url: chUrl((p - 1) * 4 + i), title: `Hồi ${(p - 1) * 4 + i}`, index: (p - 1) * 4 + i }));
        await onPage(es, p, f.pages);
      }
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

