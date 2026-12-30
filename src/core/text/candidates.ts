// Phrases of a story that a new story rule could fix, collected on this machine before asking an AI
// (spec 2026-12-30-ai-de-xuat-quy-tac). Pure: no node:* here.
import { findIssues, openText, type RuleSet, snippetOf } from "./rules";
import { isVietnameseSyllable } from "./syllable";

export type CandidateKind = "che" | "hong" | "rac" | "la" | "viet-tat" | "ky-hieu" | "lap";
export type Candidate = { kind: CandidateKind; key: string; phrase: string; count: number; chapters: number; snippets: string[] };

const KINDS: CandidateKind[] = ["che", "hong", "rac", "la", "viet-tat", "ky-hieu", "lap"];
const FLAGGED = new Set<CandidateKind>(["che", "hong", "rac"]);
const MAX_SNIPPETS = 3;
const LAP_MIN_CHAPTERS = 5;
const LAP_MAX_CHARS = 200;
const TAKEN = "";

const SYMBOLS = new Set([..."%‰°℃$€£¥+×÷=/&@#~^<>|_"]);
const isSym = (c: string | undefined) => !!c && SYMBOLS.has(c);
// ASCII first: these run on every character of a story, and the Unicode classes cost more than the rest of the scan.
const isDigit = (c: string | undefined) => !!c && ((c >= "0" && c <= "9") || (c > "\x7f" && /\p{N}/u.test(c)));
const isLetter = (c: string | undefined) => !!c && ((c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c > "\x7f" && /[\p{L}\p{M}]/u.test(c)));
const isAlnum = (c: string | undefined) => isDigit(c) || isLetter(c);
const WORD = /[\p{L}\p{M}\p{N}]+/gu;
const HEADING = /^chương\s+\p{Nd}+/iu;
const WEB = /:\/\/|^www\.|\.(com|net|org|vn|io|info|xyz|me|cc|tv|top|site)(\/|$)|@[^@\s]*\./iu;
const ABBR = /^([A-Z]{2,})[0-9]*$/;
const NEIGHBOURS_OUT = new Set(["*", TAKEN, "�"]); // a word touching these is a masked, taken or broken one

// A story repeats the same few thousand words: each is checked once. Bounded, so a huge story cannot grow it forever.
const SYLLABLE_CACHE_MAX = 100_000;
const syllableCache = new Map<string, boolean>();
function vietnameseSyllable(w: string): boolean {
  let r = syllableCache.get(w);
  if (r === undefined) {
    if (syllableCache.size >= SYLLABLE_CACHE_MAX) syllableCache.clear();
    syllableCache.set(w, (r = isVietnameseSyllable(w)));
  }
  return r;
}

type Acc = { kind: CandidateKind; key: string; phrase: string; count: number; chapters: number; last: number; snips: { ch: number; s: string }[] };
type Span = { kind: CandidateKind; start: number; end: number };

/** 53-bit string hash (cyrb53): repeated lines are counted without keeping their text. */
function hash(s: string): number {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** Symbols beside a letter or a digit, in one line of `free`. Also returns the ranges whose words are not looked at again. */
function symbolSpans(free: string): { spans: Span[]; skip: [number, number][] } {
  const spans: Span[] = [], skip: [number, number][] = [];
  for (const m of free.matchAll(/\S+/gu)) {
    let a = m.index!, b = a + m[0].length;
    while (a < b && !isAlnum(free[a]) && !isSym(free[a])) a++;
    while (b > a && !isAlnum(free[b - 1]) && !isSym(free[b - 1])) b--;
    const chunk = free.slice(a, b);
    if (chunk.includes(TAKEN)) continue;
    if (WEB.test(chunk)) {
      skip.push([a, b]);
      continue;
    }
    const byDigit: number[] = [];
    let byLetter = false;
    for (let i = a; i < b; i++) {
      if (!isSym(free[i])) continue;
      const before = free[i - 1], after = free[i + 1];
      if (isDigit(before) || isDigit(after)) byDigit.push(i);
      else if (isLetter(before) || isLetter(after)) byLetter = true;
    }
    if (byLetter) {
      // Beside a letter: the whole word ("km/h", "A+"). One that starts with a digit cannot be matched by a rule, like "5kg".
      skip.push([a, b]);
      if (!isDigit(free[a])) spans.push({ kind: "ky-hieu", start: a, end: b });
      continue;
    }
    // Beside a digit: the symbols and the letters right after them ("50%" → "%", "30°C" → "°C").
    let done = -1;
    for (const i of byDigit) {
      if (i < done) continue;
      let s = i, e = i;
      while (s > a && isSym(free[s - 1])) s--;
      while (e < b && isSym(free[e])) e++;
      while (e < b && isLetter(free[e])) e++;
      spans.push({ kind: "ky-hieu", start: s, end: e });
      skip.push([s, e]);
      done = e;
    }
  }
  return { spans, skip };
}

/** Foreign words and abbreviations, in one line of `free`. Capitalised foreign words one space apart are one phrase. */
function wordSpans(free: string, skip: [number, number][]): Span[] {
  const out: Span[] = [];
  let group: { start: number; end: number } | null = null;
  const flush = () => {
    if (group) out.push({ kind: "la", ...group });
    group = null;
  };
  for (const m of free.matchAll(WORD)) {
    const start = m.index!, end = start + m[0].length, w = m[0];
    const out_ = skip.some(([a, b]) => start < b && a < end) || NEIGHBOURS_OUT.has(free[start - 1] ?? "") || NEIGHBOURS_OUT.has(free[end] ?? "");
    if (out_ || isDigit(w[0])) {
      flush();
      continue;
    }
    const abbr = ABBR.exec(w);
    if (abbr && !(abbr[1]!.length >= 3 && vietnameseSyllable(abbr[1]!))) {
      flush();
      out.push({ kind: "viet-tat", start, end });
      continue;
    }
    const foreign = /^[\p{L}\p{M}]+$/u.test(w) && [...w].length >= 2 && !vietnameseSyllable(w);
    if (!foreign) {
      flush();
      continue;
    }
    if (!/^\p{Lu}/u.test(w)) {
      flush();
      out.push({ kind: "la", start, end });
    } else if (group && free.slice(group.end, start) === " ") {
      group.end = end;
    } else {
      flush();
      group = { start, end };
    }
  }
  flush();
  return out;
}

export class CandidateCollector {
  private readonly rules: RuleSet;
  private readonly accs = new Map<string, Acc>();
  private readonly lines = new Map<number, { last: number; chapters: number; count: number }>();

  constructor(rules: RuleSet) {
    this.rules = rules;
  }

  /** `cleaned` = cleanText(raw). Each chapter is added once. */
  add(chapterId: number, cleaned: string): void {
    const { text, free } = openText(cleaned, this.rules);
    const textLines = text.split("\n"), freeLines = free.split("\n");
    // Flagged phrases: the issues of the "Cần xem" tab, so ignored keys are already left out.
    const from = new Map<string, number>();
    for (const issue of findIssues(freeLines, this.rules)) {
      const f = freeLines[issue.line]!, at = f.indexOf(issue.phrase, from.get(`${issue.line}\u0001${issue.phrase}`) ?? 0);
      if (at === -1) continue;
      from.set(`${issue.line}\u0001${issue.phrase}`, at + issue.phrase.length);
      const end = at + issue.phrase.length;
      this.note(issue.kind, issue.key, chapterId, textLines[issue.line]!, at, end);
    }
    freeLines.forEach((f, i) => {
      const line = textLines[i]!;
      const { spans, skip } = symbolSpans(f);
      for (const s of [...spans, ...wordSpans(f, skip)]) this.note(s.kind, line.slice(s.start, s.end), chapterId, line, s.start, s.end);
      this.repeated(chapterId, line, f);
    });
  }

  private note(kind: CandidateKind, key: string, ch: number, line: string, start: number, end: number): void {
    const id = `${kind}\u0001${key}`;
    let acc = this.accs.get(id);
    if (!acc) this.accs.set(id, (acc = { kind, key, phrase: line.slice(start, end), count: 0, chapters: 0, last: NaN, snips: [] }));
    acc.count++;
    if (acc.last !== ch) (acc.chapters++, (acc.last = ch));
    this.snippet(acc, ch, snippetOf(line, start, end));
  }

  /** Up to 3 snippets, from different chapters first. */
  private snippet(acc: Acc, ch: number, s: string): void {
    if (acc.snips.some((x) => x.s === s)) return;
    if (acc.snips.length < MAX_SNIPPETS) return void acc.snips.push({ ch, s });
    if (acc.snips.some((x) => x.ch === ch)) return;
    const seen = new Set<number>();
    const dup = acc.snips.findLastIndex((x) => (seen.has(x.ch) ? true : (seen.add(x.ch), false)));
    if (dup !== -1) acc.snips[dup] = { ch, s };
  }

  /** A whole line seen in 5 chapters or more. Only its hash is kept until then. */
  private repeated(ch: number, line: string, free: string): void {
    if (line === "" || line.length > LAP_MAX_CHARS || free.includes(TAKEN) || HEADING.test(line) || line.split(/\s+/).length < 3) return;
    const h = hash(line);
    let rec = this.lines.get(h);
    if (!rec) this.lines.set(h, (rec = { last: NaN, chapters: 0, count: 0 }));
    rec.count++;
    if (rec.last !== ch) (rec.chapters++, (rec.last = ch));
    if (rec.chapters < LAP_MIN_CHAPTERS) return;
    const id = `lap\u0001${line}`;
    let acc = this.accs.get(id);
    if (!acc) this.accs.set(id, (acc = { kind: "lap", key: line, phrase: line, count: 0, chapters: 0, last: ch, snips: [] }));
    acc.count = rec.count;
    acc.chapters = rec.chapters;
    this.snippet(acc, ch, snippetOf(line, 0, line.length));
  }

  /** Flagged phrases first, then by count (most first), then by phrase. One key is one candidate: the earlier kind wins. */
  result(): Candidate[] {
    const all = [...this.accs.values()].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
    const seen = new Set<string>(), flagged = new Set<string>();
    const out: Candidate[] = [];
    for (const a of all) {
      if (seen.has(a.key) || (a.kind === "lap" && flagged.has(a.key.toLowerCase()))) continue;
      seen.add(a.key);
      if (FLAGGED.has(a.kind)) flagged.add(a.key);
      out.push({ kind: a.kind, key: a.key, phrase: a.phrase, count: a.count, chapters: a.chapters, snippets: a.snips.map((x) => x.s) });
    }
    const rank = (c: Candidate) => (FLAGGED.has(c.kind) ? 0 : 1);
    return out.sort((a, b) => rank(a) - rank(b) || b.count - a.count || (a.phrase < b.phrase ? -1 : a.phrase > b.phrase ? 1 : 0));
  }
}
