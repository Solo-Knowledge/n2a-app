// Chapter marks for the joined video (pure).
import { CHAPTER_GAP_MS } from "./video";

export type ChapterSpan = { title: string; startMs: number; endMs: number };

/** Every chapter but the last is followed by `gapMs` of silence. All values are whole milliseconds. */
export function chapterSpans(
  parts: { title: string; durationMs: number }[],
  gapMs: number = CHAPTER_GAP_MS,
): { spans: ChapterSpan[]; totalMs: number } {
  const spans: ChapterSpan[] = [];
  let at = 0;
  parts.forEach((p, i) => {
    const last = i === parts.length - 1;
    const endMs = at + p.durationMs + (last ? 0 : gapMs);
    spans.push({ title: p.title, startMs: at, endMs });
    at = endMs;
  });
  return { spans, totalMs: at };
}

const escapeMeta = (s: string) => s.replace(/[=;#\\\n]/g, (c) => `\\${c}`);

/** FFMETADATA1 text with one [CHAPTER] block per span. */
export function ffmetadata(spans: ChapterSpan[]): string {
  let out = ";FFMETADATA1\n";
  for (const s of spans) {
    out += `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${s.startMs}\nEND=${s.endMs}\ntitle=${escapeMeta(s.title)}\n`;
  }
  return out;
}
