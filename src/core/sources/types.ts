// Contract of a story source (spec phase 6a). Sources only read pages; they never touch the library.
import type { SourceHttp } from "./http";

export type StoryCard = { url: string; name: string; cover?: string; author?: string; chapters?: number };
export type StoryInfo = StoryCard & { description?: string; genres: string[]; chapters: number; chaptersApprox: boolean };
export type TocEntry = { url: string; title: string; index: number };
export type TocPage = { entries: TocEntry[]; page: number; pages: number };
export interface TocReader {
  /** From page 1; a later page may raise it (metruyenchu). */
  readonly pages: number;
  /** Page 1 was read by openToc and costs no request. Any page may be read, in any order. */
  read(page: number, ctx: SourceCtx): Promise<TocPage>;
}
export type ChapterResult = { kind: "ok"; text: string; title?: string } | { kind: "locked" };
/** Who goes first when a host is free: what the user waits for, the downloads, then the covers of Discover. */
export type Priority = "interactive" | "background" | "cover";
/** The client waits: for the source's limit until `until` (epoch ms), or for the proxy check. */
export type SourceWait = { why: "limit"; until: number } | { why: "checking" };
export type SourceCtx = { http: SourceHttp; signal?: AbortSignal; priority: Priority; onWait?: (w: SourceWait) => void };

export interface Source {
  id: string;
  name: string;
  home: string;
  /** A limit of this source, told on the detail of each of its stories in Discover (Vietnamese, shown as is). */
  notice?: string;
  owns(url: string): boolean;
  suggestions(ctx: SourceCtx): Promise<{ title: string; items: StoryCard[] }[]>;
  search(query: string, ctx: SourceCtx): Promise<StoryCard[]>;
  story(url: string, ctx: SourceCtx): Promise<StoryInfo>;
  /** Opens the table of contents: reads page 1 and tells how many pages there are. */
  openToc(url: string, ctx: SourceCtx): Promise<TocReader>;
  chapter(url: string, ctx: SourceCtx): Promise<ChapterResult>;
}
