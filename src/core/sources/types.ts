// Contract of a story source (spec phase 6a). Sources only read pages; they never touch the library.
import type { PoliteClient } from "./http";

export type StoryCard = { url: string; name: string; cover?: string; author?: string; chapters?: number };
export type StoryInfo = StoryCard & { description?: string; genres: string[]; chapters: number; chaptersApprox: boolean };
export type TocEntry = { url: string; title: string; index: number };
export type ChapterResult = { kind: "ok"; text: string; title?: string } | { kind: "locked" };
export type Priority = "interactive" | "background";
/** A page to finish offline: `html` and `scripts` are everything it may load. */
export type RenderRequest = {
  url: string;
  html: string;
  scripts: { url: string; body: string }[];
  /** The element to return; done when it exists and no longer has `pendingAttr`. */
  selector: string;
  pendingAttr: string;
};
/** Runs the page's own scripts in an isolated window without network; gives the element's innerHTML. Throws PageRenderFailed. */
export type RenderPage = (r: RenderRequest, signal?: AbortSignal) => Promise<string>;
export type SourceCtx = { http: PoliteClient; signal?: AbortSignal; priority: Priority; render?: RenderPage };

export interface Source {
  id: string;
  name: string;
  home: string;
  owns(url: string): boolean;
  suggestions(ctx: SourceCtx): Promise<{ title: string; items: StoryCard[] }[]>;
  search(query: string, ctx: SourceCtx): Promise<StoryCard[]>;
  story(url: string, ctx: SourceCtx): Promise<StoryInfo>;
  toc(
    url: string,
    ctx: SourceCtx,
    onPage: (entries: TocEntry[], page: number, pages: number) => Promise<void>,
  ): Promise<void>;
  chapter(url: string, ctx: SourceCtx): Promise<ChapterResult>;
}
