// Cuts paragraphs into chunks that fit the provider's limit (port of text/chunker.py).
// Every length, slice and search counts code points, like Python, never UTF-16 units.
import { InputError } from "./loader";
import { endsSentence, type Paragraph } from "./paragraphs";
import { SENTENCE_BOUNDARY } from "./sentences";

export const PARAGRAPH_PAUSE_MS = 600;
export const LONG_PAUSE_MS = 1500;
const ALNUM = /[\p{L}\p{N}]/u;

export type Chunk = {
  index: number;
  text: string;
  speak: boolean;
  pauseAfterMs: number;
  /** Code-point offsets in `text` right after the last character of every paragraph that ends in this chunk. */
  paragraphEnds: number[];
};

export class NothingToSpeak extends InputError {
  override name = "NothingToSpeak";
  constructor() {
    super("File không có nội dung để đọc.");
  }
}

export function contentSignature(s: string): string {
  return Array.from(s)
    .filter((ch) => ALNUM.test(ch))
    .join("");
}

const cpLen = (s: string) => Array.from(s).length;

function lastIndexIn(cps: string[], end: number, ch: string): number {
  return cps.lastIndexOf(ch, end - 1);
}

function splitClause(sentence: string, maxChars: number): string[] {
  const pieces: string[] = [];
  let s = sentence;
  let cps = Array.from(s);
  while (cps.length > maxChars) {
    let cut = Math.max(lastIndexIn(cps, maxChars, ","), lastIndexIn(cps, maxChars, ";"), lastIndexIn(cps, maxChars, ":")) + 1;
    if (cut <= 0) cut = lastIndexIn(cps, maxChars + 1, " ");
    if (cut <= 0) cut = maxChars;
    pieces.push(cps.slice(0, cut).join("").trim());
    s = cps.slice(cut).join("").trim();
    cps = Array.from(s);
  }
  if (s) pieces.push(s);
  return pieces;
}

function splitLong(text: string, maxChars: number): string[] {
  if (cpLen(text) <= maxChars) return [text];
  // Match indices are UTF-16, but the regex only matches whole code points, so slicing here is safe.
  const sentences: string[] = [];
  let start = 0;
  for (const m of text.matchAll(SENTENCE_BOUNDARY)) {
    const end = m.index + m[0].length;
    sentences.push(text.slice(start, end).trim());
    start = end;
  }
  if (start < text.length) sentences.push(text.slice(start).trim());

  const pieces: string[] = [];
  for (const sentence of sentences) {
    for (const part of splitClause(sentence, maxChars)) {
      const last = pieces.length - 1;
      if (last >= 0 && cpLen(pieces[last]!) + 1 + cpLen(part) <= maxChars) pieces[last] += " " + part;
      else pieces.push(part);
    }
  }
  return pieces;
}

/**
 * Part of the chunk-cache identity (`cacheIdentity` in pipeline.ts). Raise it whenever `chunkParagraphs` or
 * `normalizeForSpeech` returns something different for the same input; the fingerprint test in chunker.test.ts reminds you.
 */
export const CHUNKER_VERSION = 2; // 2: normalizeForSpeech

export function chunkParagraphs(paragraphs: Paragraph[], maxChars: number): Chunk[] {
  // A size under 1 (or not a whole number) would make the splitter cut nothing and never finish.
  if (!Number.isInteger(maxChars) || maxChars < 1) throw new InputError(`Số ký tự tối đa mỗi đoạn không hợp lệ: ${maxChars}.`);
  const out: Omit<Chunk, "index">[] = [];
  let buffer = "";
  let bufferEnds: number[] = [];
  const flush = () => {
    if (buffer) {
      out.push({ text: buffer, speak: true, pauseAfterMs: PARAGRAPH_PAUSE_MS, paragraphEnds: bufferEnds });
      buffer = "";
      bufferEnds = [];
    }
  };

  for (const p of paragraphs) {
    if (p.kind === "break") {
      flush();
      out.push({ text: p.text, speak: false, pauseAfterMs: LONG_PAUSE_MS, paragraphEnds: [] });
      continue;
    }
    const text = endsSentence(p.text) ? p.text : p.text + ".";
    const pieces = splitLong(text, maxChars);
    const head = pieces.slice(0, -1).map((t) => ({ text: t, speak: true, pauseAfterMs: 0, paragraphEnds: [] as number[] }));
    if (p.kind === "heading") {
      flush();
      const last = pieces.at(-1)!;
      out.push(...head, { text: last, speak: true, pauseAfterMs: LONG_PAUSE_MS, paragraphEnds: [cpLen(last)] });
      continue;
    }
    if (pieces.length > 1) {
      flush();
      out.push(...head);
      buffer = pieces.at(-1)!;
      bufferEnds = [cpLen(buffer)];
    } else if (buffer && cpLen(buffer) + 1 + cpLen(text) <= maxChars) {
      buffer += " " + text;
      bufferEnds.push(cpLen(buffer));
    } else {
      flush();
      buffer = text;
      bufferEnds = [cpLen(text)];
    }
  }
  flush();

  if (!out.some((c) => c.speak)) throw new NothingToSpeak();
  return out.map((c, index) => ({ index, ...c }));
}
