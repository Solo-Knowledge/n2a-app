import type { TocEntry } from "../sources/types";

/** Pure rules for checking and syncing a story with its source (phase 6b). */

export const DUE_SCAN_MS = 10 * 60 * 1000;
export const AUTO_AUDIO_CAP = 50;
export const TRUST_MIN_RATIO = 0.5;

export type KnownChapter = { id: number; position: number; sourceUrl: string | null; title: string; sourceTitle: string | null; gone: boolean };
export type TocApplyPlan = {
  add: { url: string; title: string; afterId: number | null }[];
  retitle: { id: number; title: string | null; sourceTitle: string }[];
  gone: number[];
  back: number[];
  order: (number | { url: string })[];
  reordered: boolean;
};

const norm = (s: string) => s.normalize("NFC").trim();

export function tocTrustProblem(entries: TocEntry[], known: KnownChapter[]): string | null {
  if (entries.length === 0) return "Mục lục trống, n2a không áp dụng thay đổi.";
  const urls = new Set(entries.map((x) => x.url));
  if (urls.size !== entries.length) return "Mục lục có chương trùng đường dẫn, n2a không áp dụng thay đổi.";
  const live = known.filter((c) => c.sourceUrl && !c.gone);
  if (live.length === 0) return null;
  const matched = live.filter((c) => urls.has(c.sourceUrl as string)).length;
  if (matched < TRUST_MIN_RATIO * live.length) {
    return `Mục lục trả về ít chương bất thường (${matched}/${live.length}), n2a không áp dụng thay đổi. Có thể trang đã đổi giao diện.`;
  }
  return null;
}

export function planTocApply(known: KnownChapter[], entries: TocEntry[], removed: Set<string>): TocApplyPlan {
  const sorted = [...known].sort((a, b) => a.position - b.position);
  const inToc = new Set(entries.map((x) => x.url));
  const byUrl = new Map<string, KnownChapter>();
  for (const c of sorted) if (c.sourceUrl) byUrl.set(c.sourceUrl, c);
  const isAnchor = (c: KnownChapter) => !!c.sourceUrl && inToc.has(c.sourceUrl) && !removed.has(c.sourceUrl);

  const gone: number[] = [];
  const back: number[] = [];
  for (const c of sorted) {
    if (!c.sourceUrl) continue;
    if (!inToc.has(c.sourceUrl)) {
      if (!c.gone) gone.push(c.id);
    } else if (isAnchor(c) && c.gone) back.push(c.id);
  }

  // Drifters join the group of the nearest anchor before them.
  const head: number[] = [];
  const groups = new Map<number, number[]>();
  let current: number[] = head;
  for (const c of sorted) {
    if (isAnchor(c)) {
      current = [];
      groups.set(c.id, current);
    } else current.push(c.id);
  }

  const order: (number | { url: string })[] = [...head];
  const add: TocApplyPlan["add"] = [];
  const retitle: TocApplyPlan["retitle"] = [];
  let lastAnchor: number | null = null;
  for (const en of entries) {
    const c = byUrl.get(en.url);
    const title = norm(en.title);
    if (c && isAnchor(c)) {
      order.push(c.id, ...(groups.get(c.id) ?? []));
      lastAnchor = c.id;
      if (title && title !== (c.sourceTitle ?? c.title)) {
        retitle.push({ id: c.id, sourceTitle: title, title: c.title === (c.sourceTitle ?? c.title) ? title : null });
      }
    } else if (!c && !removed.has(en.url)) {
      add.push({ url: en.url, title, afterId: lastAnchor });
      order.push({ url: en.url });
    }
  }

  const oldIds = order.filter((x): x is number => typeof x === "number");
  let reordered = oldIds.some((id, i) => id !== sorted[i]?.id);
  let seenNew = false;
  for (const x of order) {
    if (typeof x !== "number") seenNew = true;
    else if (seenNew) reordered = true;
  }
  return { add, retitle, gone, back, order, reordered };
}

/** A tail check reads at most this many toc pages back from the last one before it turns into a full check. */
export const TAIL_MAX_PAGES = 5;

/**
 * The tail of a toc: only adds. Each new chapter goes right after the nearest known entry before it in `entries`, or
 * right before the first known entry when none comes before it. Old chapters keep their order, never renamed or
 * marked gone. Chapters the user deleted (`removed`) are not added back.
 */
export function planTailApply(known: KnownChapter[], entries: TocEntry[], removed: Set<string>): { add: { url: string; title: string }[]; order: (number | { url: string })[] } {
  const sorted = [...known].sort((a, b) => a.position - b.position);
  const byUrl = new Map<string, KnownChapter>();
  for (const c of known) if (c.sourceUrl) byUrl.set(c.sourceUrl, c);
  const add: { url: string; title: string }[] = [];
  const after = new Map<number, { url: string }[]>();
  const before = new Map<number, { url: string }[]>();
  const tail: { url: string }[] = [];
  let lastKnown: number | null = null;
  let pending: { url: string }[] = []; // new entries before the first known one
  for (const en of entries) {
    const c = byUrl.get(en.url);
    if (c) {
      if (lastKnown === null && pending.length) before.set(c.id, pending);
      if (lastKnown === null) pending = [];
      lastKnown = c.id;
    } else if (!removed.has(en.url)) {
      add.push({ url: en.url, title: norm(en.title) });
      const item = { url: en.url };
      if (lastKnown === null) pending.push(item);
      else {
        const list = after.get(lastKnown) ?? [];
        list.push(item);
        after.set(lastKnown, list);
      }
    }
  }
  tail.push(...pending); // no known entry at all: at the end
  const order: (number | { url: string })[] = [];
  for (const c of sorted) order.push(...(before.get(c.id) ?? []), c.id, ...(after.get(c.id) ?? []));
  order.push(...tail);
  return { add, order };
}

export type SyncDecision = "same" | "kept-edit" | "update" | "conflict";

/** h = hash of the text when last in step, textHash = the chapter now, sourceHash = the source now (null = unknown). */
export function syncDecision(h: string, textHash: string, sourceHash: string | null): SyncDecision {
  if (h === textHash) return "same";
  if (h === sourceHash) return "kept-edit";
  if (textHash === sourceHash) return "update";
  return "conflict";
}
