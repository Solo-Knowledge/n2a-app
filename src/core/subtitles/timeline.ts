// Turns the chunks' audio layout and provider timing into one list of timed sentences for the chapter.
import type { ProviderSentence } from "../providers/base";
import { contentSignature } from "../text/chunker";
import { splitSentenceSegments } from "../text/sentences";

export type TimedChunk = {
  /** Exactly the text that was sent to the provider. */
  text: string;
  /** Start of the chunk in the chapter's PCM (ms). */
  startMs: number;
  /** Real audio length of the chunk, without the pause after it (ms). */
  audioMs: number;
  sentences: ProviderSentence[] | null;
};
export type TimedSentence = { text: string; startMs: number; endMs: number };

const ALNUM = /[\p{L}\p{N}]/u;
const SPACE = /\s/u;
const cpLen = (s: string) => Array.from(s).length;

/**
 * Gives every provider sentence a consecutive slice of `text`, by counting letters and digits.
 * Slices joined give `text` back. Returns null when the provider's letters and digits differ from `text`
 * (e.g. numbers spelled out), so the caller drops the provider's timing for the whole chunk.
 */
export function alignSentences(
  text: string,
  sentences: ProviderSentence[],
): { text: string; sentence: ProviderSentence }[] | null {
  const nfc = text === text.normalize("NFC");
  const sig = (s: string) => contentSignature(nfc ? s.normalize("NFC") : s);
  const counts = sentences.map((s) => cpLen(sig(s.text)));
  if (sentences.map((s) => sig(s.text)).join("") !== contentSignature(text)) return null;
  const used = sentences.filter((_, i) => counts[i]! > 0);
  if (used.length === 0) return null;

  const cps = Array.from(text);
  const out: { text: string; sentence: ProviderSentence }[] = [];
  let pos = 0;
  let start = 0;
  let k = 0;
  sentences.forEach((sentence, i) => {
    if (counts[i]! === 0) return;
    k++;
    if (k === used.length) {
      pos = cps.length;
    } else {
      let n = 0;
      pos = start;
      for (; n < counts[i]!; pos++) if (ALNUM.test(cps[pos]!)) n++;
      // Move the boundary to the nearest following whitespace: take the punctuation, then the spaces.
      while (pos < cps.length && !ALNUM.test(cps[pos]!) && !SPACE.test(cps[pos]!)) pos++;
      while (pos < cps.length && SPACE.test(cps[pos]!)) pos++;
    }
    out.push({ text: cps.slice(start, pos).join(""), sentence });
    start = pos;
  });
  return out;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi);

/** Splits one chunk into timed sentences. `selfSplit` is true when the provider's timing was not used. */
export function timeChunk(c: TimedChunk): { sentences: TimedSentence[]; selfSplit: boolean } {
  const endOfChunk = c.startMs + c.audioMs;
  const aligned = c.sentences && c.sentences.length > 0 ? alignSentences(c.text, c.sentences) : null;
  const out: TimedSentence[] = [];
  if (aligned) {
    let prevEnd = c.startMs;
    for (const a of aligned) {
      const text = a.text.trim();
      if (text === "") continue;
      const startMs = clamp(c.startMs + a.sentence.offsetMs, prevEnd, endOfChunk);
      const endMs = clamp(c.startMs + a.sentence.offsetMs + a.sentence.durationMs, startMs, endOfChunk);
      out.push({ text, startMs, endMs });
      prevEnd = endMs;
    }
    return { sentences: out, selfSplit: false };
  }
  const parts = splitSentenceSegments(c.text).map((t) => t.trim()).filter((t) => t !== "");
  const total = parts.reduce((n, t) => n + cpLen(t), 0);
  let done = 0;
  for (const text of parts) {
    const startMs = c.startMs + (c.audioMs * done) / total;
    done += cpLen(text);
    out.push({ text, startMs, endMs: c.startMs + (c.audioMs * done) / total });
  }
  return { sentences: out, selfSplit: true };
}
