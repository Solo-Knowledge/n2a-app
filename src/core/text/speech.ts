// The reading of a chapter: the lines really sent to the voice service, made from the text and, when the user edited
// them by hand, merged with those edits (spec 2026-12-28-ban-doc-tts). Pure: the editor in the renderer uses it too.
import { matchLines } from "./lcs";
import { normalizeForSpeech } from "./normalize";
import { cleanText, endsSentence, type Paragraph, splitParagraphs } from "./paragraphs";
import { applyRules, NO_RULES, type RuleSet } from "./rules";

const ALNUM = /[\p{L}\p{N}]/u;
const WORD = /[\p{L}\p{N}]+/gu;
/** Below this share of common words, the new text is another text and the hand edit no longer belongs to it. */
const SAME_TEXT = 0.5;

/** The reading of a text nobody edited, after the cleaning rules: one paragraph per line, every sentence closed. */
export function autoSpeech(raw: string, rules: RuleSet = NO_RULES): string[] {
  return normalizeForSpeech(splitParagraphs(applyRules(cleanText(raw), rules))).map((p) => (p.kind === "break" || endsSentence(p.text) ? p.text : `${p.text}.`));
}

/** The lines of a reading as typed; blank lines only space them out. */
export function speechLines(text: string): string[] {
  return cleanText(text).split("\n").filter((l) => l !== "");
}

export const joinSpeech = (lines: string[], spaced: boolean) => lines.join(spaced ? "\n\n" : "\n");

/** Paragraphs of an edited reading: each line stays a paragraph of its own, nothing is joined or dropped. */
export function speechParagraphs(lines: string[]): Paragraph[] {
  return lines.flatMap((l, i) => {
    const kind = splitParagraphs(l)[0]?.kind;
    if (kind === undefined) return [];
    // Alone, any line is a "first line" (heading) for splitParagraphs; here only the first one, or "Chương N".
    if (kind === "heading" && i > 0) return [{ text: l, kind: splitParagraphs(`-\n\n${l}`)[1]!.kind }];
    return [{ text: l, kind }];
  });
}

export const hasWords = (lines: string[]) => lines.some((l) => ALNUM.test(l));

/** Lines `from..to` of the base become `lines` (`from === to`: an insertion before `from`). */
type Edit = { from: number; to: number; lines: string[] };

function editsOf(base: string[], next: string[]): Edit[] {
  const match = matchLines(base, next);
  const out: Edit[] = [];
  let b = 0, n = 0;
  for (let i = 0; i <= base.length; i++) {
    const j = i === base.length ? next.length : match[i]!;
    if (j < 0) continue;
    const lines = next.slice(n, j);
    // As many lines as before: each one was changed in place, so it only touches its own paragraph.
    if (i - b === lines.length) lines.forEach((l, k) => out.push({ from: b + k, to: b + k + 1, lines: [l] }));
    else out.push({ from: b, to: i, lines });
    b = i + 1;
    n = j + 1;
  }
  return out;
}

/** base[from..to) became mine[at..at + lines.length). */
export type HandEdit = { from: number; to: number; at: number; lines: string[] };

/** Every place where `mine` differs from `base`, in order; `at` is where the edit starts in `mine`. */
export function handEdits(base: string[], mine: string[]): HandEdit[] {
  let shift = 0;
  return editsOf(base, mine).map((e) => {
    const at = e.from + shift;
    shift += e.lines.length - (e.to - e.from);
    return { from: e.from, to: e.to, at, lines: e.lines };
  });
}

/** `mine` without that one edit. */
export function undoHandEdit(base: string[], mine: string[], edit: HandEdit): string[] {
  return [...mine.slice(0, edit.at), ...base.slice(edit.from, edit.to), ...mine.slice(edit.at + edit.lines.length)];
}

/** Number of places where `mine` differs from `base`. */
export function countHandEdits(base: string[], mine: string[]): number {
  let n = 0, last = -1;
  for (const e of editsOf(base, mine)) {
    if (e.from !== last || n === 0) n++;
    last = e.to;
  }
  return n;
}

/** The share of words two texts have in common (0..1). */
function likeness(a: string[], b: string[]): number {
  const words = (l: string[]) => l.join(" ").toLowerCase().match(WORD) ?? [];
  const wa = words(a), wb = words(b);
  if (wa.length + wb.length === 0) return 1;
  const count = new Map<string, number>();
  for (const w of wa) count.set(w, (count.get(w) ?? 0) + 1);
  let common = 0;
  for (const w of wb) {
    const c = count.get(w) ?? 0;
    if (c > 0) (common++, count.set(w, c - 1));
  }
  return (2 * common) / (wa.length + wb.length);
}

/** A paragraph changed both by hand and in the text. `kept` is the side in the result; `after` = the line before it (null = the start). */
export type SpeechConflict = { mine: string[]; fresh: string[]; kept: "mine" | "fresh"; after: string | null };

const sameLines = (a: string[], b: string[]) => a.length === b.length && a.every((l, i) => l === b[i]);

/** `base` = the automatic reading the hand edit started from, `mine` = that edit, `fresh` = the automatic reading now. */
export function mergeSpeech(base: string[], mine: string[], fresh: string[]): { lines: string[]; conflicts: SpeechConflict[] } {
  const M = editsOf(base, mine), F = editsOf(base, fresh);
  const lines: string[] = [];
  const conflicts: SpeechConflict[] = [];
  let at = 0, m = 0, f = 0;
  while (m < M.length || f < F.length) {
    const em = M[m], ef = F[f];
    // The same insertion point is not a conflict: identical lines once, else both.
    if (em && ef && em.from === ef.from && em.to === em.from && ef.to === ef.from) {
      lines.push(...base.slice(at, em.from), ...ef.lines, ...(sameLines(em.lines, ef.lines) ? [] : em.lines));
      at = em.from;
      m++;
      f++;
      continue;
    }
    const first = !ef || (em && (em.from < ef.from || (em.from === ef.from && em.to === em.from))) ? em! : ef;
    const from = first.from;
    let to = first.to;
    const mineIn: Edit[] = [], freshIn: Edit[] = [];
    if (first === em) (mineIn.push(em!), m++);
    else (freshIn.push(ef!), f++);
    const touches = (e: Edit | undefined): e is Edit => !!e && e.from < to && (e.to > e.from || e.from > from);
    for (;;) {
      if (touches(M[m])) (to = Math.max(to, M[m]!.to), mineIn.push(M[m++]!));
      else if (touches(F[f])) (to = Math.max(to, F[f]!.to), freshIn.push(F[f++]!));
      else break;
    }
    lines.push(...base.slice(at, from));
    at = to;
    const side = (edits: Edit[]) => {
      const out: string[] = [];
      let b = from;
      for (const e of edits) (out.push(...base.slice(b, e.from), ...e.lines), (b = e.to));
      return [...out, ...base.slice(b, to)];
    };
    const mineSide = side(mineIn), freshSide = side(freshIn);
    if (mineIn.length === 0 || sameLines(mineSide, freshSide)) lines.push(...freshSide);
    else if (freshIn.length === 0) lines.push(...mineSide);
    else {
      const kept = likeness(base.slice(from, to), freshSide) >= SAME_TEXT ? "mine" : "fresh";
      conflicts.push({ mine: mineSide, fresh: freshSide, kept, after: lines.at(-1) ?? null });
      lines.push(...(kept === "mine" ? mineSide : freshSide));
    }
  }
  lines.push(...base.slice(at));
  return { lines, conflicts };
}
