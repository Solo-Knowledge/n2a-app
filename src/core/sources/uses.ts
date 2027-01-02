// Says what each call of a source is for, so the user's choice in Settings > Proxy (Discover, table of contents, chapters)
// can send it through the proxies or from home. Done once here: the sources themselves know nothing of it.
import type { ProxyUse } from "./config";
import type { Source, SourceCtx } from "./types";

const as = (ctx: SourceCtx, use: ProxyUse): SourceCtx => ({ ...ctx, http: ctx.http.as(use) });

export function withUses(s: Source): Source {
  return {
    ...s,
    owns: (url) => s.owns(url),
    suggestions: (ctx) => s.suggestions(as(ctx, "discover")),
    search: (query, ctx) => s.search(query, as(ctx, "discover")),
    story: (url, ctx) => s.story(url, as(ctx, "discover")),
    openToc: async (url, ctx) => {
      const r = await s.openToc(url, as(ctx, "toc"));
      return {
        get pages() {
          return r.pages; // may grow while pages are read
        },
        read: (page, c) => r.read(page, as(c, "toc")),
      };
    },
    chapter: (url, ctx) => s.chapter(url, as(ctx, "chapters")),
  };
}
