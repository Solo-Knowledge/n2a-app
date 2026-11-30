// Builds subtitle cues from timed sentences and formats them as .srt.
import type { TimedSentence } from "./timeline";

export const MAX_LINE = 42;
export const MAX_LINES = 2;
export const MIN_CUE_MS = 1000;

export type Cue = { startMs: number; endMs: number; lines: string[] };

const cpLen = (s: string) => Array.from(s).length;

/** Breaks `words` into at most 2 lines of at most MAX_LINE code points, as balanced as possible; null if impossible. */
function layout(words: string[]): string[] | null {
  const whole = words.join(" ");
  if (cpLen(whole) <= MAX_LINE) return [whole];
  let best: string[] | null = null;
  let bestMax = Infinity;
  for (let k = 1; k < words.length; k++) {
    const a = words.slice(0, k).join(" ");
    const b = words.slice(k).join(" ");
    const m = Math.max(cpLen(a), cpLen(b));
    if (m <= MAX_LINE && m < bestMax) {
      best = [a, b];
      bestMax = m;
    }
  }
  return best;
}

/** Words, with any word longer than a line cut into line-sized parts. */
function words(text: string): string[] {
  return text.split(/\s+/u).filter(Boolean).flatMap((w) => {
    const cps = Array.from(w);
    const parts: string[] = [];
    for (let i = 0; i < cps.length; i += MAX_LINE) parts.push(cps.slice(i, i + MAX_LINE).join(""));
    return parts;
  });
}

/** Greedy packing of `tokens` into pieces that still fit in 2 lines. */
function pack(tokens: string[]): string[] {
  const pieces: string[] = [];
  let cur: string[] = [];
  for (const t of tokens) {
    if (cur.length > 0 && layout(words([...cur, t].join(" "))) === null) {
      pieces.push(cur.join(" "));
      cur = [];
    }
    cur.push(t);
  }
  if (cur.length > 0) pieces.push(cur.join(" "));
  return pieces;
}

/** Cuts a sentence into pieces of at most 2 lines: at `, ; :` first, then at spaces. */
export function splitForCues(sentence: string): string[] {
  const text = sentence.replace(/\s+/gu, " ").trim();
  if (layout(words(text)) !== null) return [text];
  const clauses = text.match(/[^,;:]+[,;:]*/gu)?.map((c) => c.trim()).filter(Boolean) ?? [text];
  const pieces: string[] = [];
  let run: string[] = [];
  const flush = () => {
    pieces.push(...pack(run));
    run = [];
  };
  for (const c of clauses) {
    if (layout(words(c)) !== null) run.push(c);
    else {
      flush();
      pieces.push(...pack(words(c)));
    }
  }
  flush();
  return pieces;
}

export function buildCues(sentences: TimedSentence[], totalMs: number): Cue[] {
  const cues: Cue[] = [];
  for (const s of sentences) {
    const pieces = splitForCues(s.text);
    const total = pieces.reduce((n, p) => n + cpLen(p), 0);
    let done = 0;
    for (const p of pieces) {
      const startMs = s.startMs + ((s.endMs - s.startMs) * done) / total;
      done += cpLen(p);
      const endMs = s.startMs + ((s.endMs - s.startMs) * done) / total;
      cues.push({ startMs, endMs, lines: layout(words(p))! });
    }
  }
  // Show each cue at least MIN_CUE_MS, but never past the next cue's start or the end of the audio.
  cues.forEach((c, i) => {
    const limit = Math.min(cues[i + 1]?.startMs ?? Infinity, totalMs);
    c.endMs = Math.max(c.startMs, Math.min(Math.max(c.endMs, c.startMs + MIN_CUE_MS), limit));
  });
  return cues;
}

export function formatTimestamp(ms: number): string {
  const t = Math.round(ms);
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(Math.floor(t / 3_600_000))}:${pad(Math.floor(t / 60_000) % 60)}:${pad(Math.floor(t / 1000) % 60)},${pad(t % 1000, 3)}`;
}

/** UTF-8 NFC, no BOM, CRLF line endings (also after the last cue). */
export function formatSrt(cues: Cue[]): string {
  const blocks = cues.map(
    (c, i) => `${i + 1}\r\n${formatTimestamp(c.startMs)} --> ${formatTimestamp(c.endMs)}\r\n${c.lines.join("\r\n")}`,
  );
  return (blocks.join("\r\n\r\n") + "\r\n").normalize("NFC");
}
