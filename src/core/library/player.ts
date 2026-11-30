// Pure rules of the player (spec 3b, 3.2–3.4): which chapter comes next or before, and where to resume.
// No I/O: the library feeds it the chapters of one story in order.

/** A chapter as the player sees it: `playable` = has a video file on disk. */
export type PlayItem = { id: number; position: number; playable: boolean };

/** Seconds before the end of a chapter after which "resume" goes to the next one. */
export const RESUME_END_S = 5;
/** Resume this many seconds before the saved spot, for context. */
export const RESUME_BACK_S = 3;
/** Past this many seconds into a chapter, "previous" restarts it instead of leaving it. */
export const RESTART_AFTER_S = 3;

const ordered = (items: PlayItem[]) => [...items].sort((a, b) => a.position - b.position);

/** The first playable chapter after `fromId`; null at the end. A `fromId` that is gone gives null. */
export function nextPlayable(items: PlayItem[], fromId: number): number | null {
  const list = ordered(items);
  const i = list.findIndex((c) => c.id === fromId);
  if (i < 0) return null;
  return list.slice(i + 1).find((c) => c.playable)?.id ?? null;
}

/** The last playable chapter before `fromId`, or null. */
export function prevPlayable(items: PlayItem[], fromId: number): number | null {
  const list = ordered(items);
  const i = list.findIndex((c) => c.id === fromId);
  if (i < 0) return null;
  return list.slice(0, i).reverse().find((c) => c.playable)?.id ?? null;
}

/** What the "previous" button does after `seconds` of listening (spec 3.2). */
export function previousTarget(items: PlayItem[], currentId: number, seconds: number): { chapterId: number; seconds: number } {
  if (seconds > RESTART_AFTER_S) return { chapterId: currentId, seconds: 0 };
  const prev = prevPlayable(items, currentId);
  return { chapterId: prev ?? currentId, seconds: 0 };
}

/** Where "Nghe tiếp" starts, or null when there is nothing left to play (spec 3.4). */
export function resumePoint(
  items: PlayItem[],
  saved: { chapterId: number; seconds: number },
  durationS: number | null,
): { chapterId: number; seconds: number } | null {
  const list = ordered(items);
  const cur = list.find((c) => c.id === saved.chapterId);
  if (!cur) {
    // chapter gone without the position having been moved: the first chapter that can play
    const first = list.find((c) => c.playable);
    return first ? { chapterId: first.id, seconds: 0 } : null;
  }
  const fromNext = () => {
    const n = nextPlayable(list, cur.id);
    return n === null ? null : { chapterId: n, seconds: 0 };
  };
  if (!cur.playable) return fromNext();
  // The video was rebuilt shorter: back to the start of the chapter.
  if (durationS !== null && saved.seconds > durationS) return { chapterId: cur.id, seconds: 0 };
  if (durationS !== null && durationS - saved.seconds < RESUME_END_S) return fromNext();
  return { chapterId: cur.id, seconds: Math.max(0, saved.seconds - RESUME_BACK_S) };
}
