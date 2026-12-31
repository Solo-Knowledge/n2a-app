// Pure rules of the story screen: which group a chapter belongs to, the counts, and cutting one page.
import { InputError } from "./errors";

export type ChapterFilter = "all" | "todo" | "ok" | "attn" | "locked";
/** `pending` (no text yet) only shows under "all". */
export type ChapterGroup = Exclude<ChapterFilter, "all"> | "pending";

export const PAGE_SIZES = [50, 100, 200] as const;
export const DEFAULT_PAGE_SIZE = 50;
export type PageSize = (typeof PAGE_SIZES)[number];

export type GroupInput = { state: string; fetch: "chua-tai" | "bi-khoa" | "loi-tai" | null; job: { status: string } | null; gone?: boolean; conflict?: boolean };

export function chapterGroup(c: GroupInput): ChapterGroup {
  if (c.conflict || (c.gone && c.fetch !== null)) return "attn";
  if (c.fetch === "bi-khoa") return "locked";
  if (c.fetch === "chua-tai") return "pending";
  if (c.fetch === "loi-tai" || c.job?.status === "loi" || c.state === "lech" || c.state === "mat-file") return "attn";
  return c.state === "co-audio" ? "ok" : "todo";
}

/** Has text and is not already waiting or running in a job: it can be ticked and put in a new one. */
export const isSelectable = (c: GroupInput): boolean => c.fetch === null && c.job?.status !== "cho" && c.job?.status !== "dang-lam";

/** Has a tick box on the story screen: selectable, or (story from a source) a chapter with no text that "Tải nội dung" can fetch. */
export const isTickable = (c: GroupInput & { sourceUrl: string | null }, sourced: boolean): boolean =>
  isSelectable(c) || (sourced && c.fetch !== null && c.sourceUrl !== null && !c.gone);

export const inFilter = (c: GroupInput, f: ChapterFilter): boolean => f === "all" || chapterGroup(c) === f;

/** The parts of the progress bar; they add up to `total`. */
export function progressCounts(cs: GroupInput[]) {
  const n = { total: cs.length, audio: 0, text: 0, pending: 0, locked: 0, fetchFailed: 0 };
  for (const c of cs) {
    if (c.fetch === "chua-tai") n.pending++;
    else if (c.fetch === "bi-khoa") n.locked++;
    else if (c.fetch === "loi-tai") n.fetchFailed++;
    else if (c.state === "co-audio" && c.job?.status !== "loi") n.audio++;
    else n.text++;
  }
  return n;
}

export function filterCounts(cs: GroupInput[]): Record<ChapterFilter, number> {
  const n = { all: cs.length, todo: 0, ok: 0, attn: 0, locked: 0 };
  for (const c of cs) {
    const g = chapterGroup(c);
    if (g !== "pending") n[g]++;
  }
  return n;
}

export function checkPageSize(size: unknown): PageSize {
  if (!PAGE_SIZES.includes(size as PageSize)) throw new InputError("Cỡ trang phải là 50, 100 hoặc 200.");
  return size as PageSize;
}

/** One page of `items`; a page past the end is the last one (so removing its last row steps back). */
export function paginate<T>(items: T[], page: number, size: number): { page: number; pages: number; total: number; items: T[] } {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const at = Math.min(pages, Math.max(1, Math.floor(page) || 1));
  return { page: at, pages, total: items.length, items: items.slice((at - 1) * size, at * size) };
}

/**
 * What making a job for positions `from`..`to` (both ends included) would do. Not ok when a number is not
 * whole, or the range is reversed or outside 1..number of chapters. The core decides the exact list when the
 * job is made.
 */
export function rangePreview(cs: (GroupInput & { position: number })[], from: number, to: number): { ok: false } | { ok: true; todo: number; done: number } {
  if (!(Number.isInteger(from) && Number.isInteger(to) && from >= 1 && to >= from && to <= cs.length)) return { ok: false };
  const inRange = cs.filter((c) => c.position >= from && c.position <= to);
  const done = inRange.filter((c) => c.state === "co-audio").length;
  const noText = inRange.filter((c) => c.state !== "co-audio" && c.fetch !== null).length; // no text yet: the job leaves them out
  return { ok: true, todo: inRange.length - done - noText, done };
}
