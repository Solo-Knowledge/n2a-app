// Cleaning rules applied to a chapter's text before it is read (spec 2026-12-29-lam-sach-van-ban).
// Pure: it crosses IPC as plain data and the renderer may import it, so no node:* here.
import { BUILTIN_CUTS, BUILTIN_MASKS } from "./builtin-rules";

export type RuleKind = "cat" | "che" | "thay";
/** "che": `pattern` is the true phrase ("thở dốc"), `replacement` is "". "cat": `replacement` is "". */
export type TextRule = { kind: RuleKind; pattern: string; replacement: string };
/** Plain data: it crosses IPC. The groups a story switched off are already left out. */
export type ReadingOpts = { dots: boolean; colon: boolean; lines: boolean }; // true = the step runs
export const DEFAULT_READING: ReadingOpts = { dots: true, colon: true, lines: true };
export type RuleSet = {
  builtinCuts: boolean;
  builtinMasks: boolean;
  global: TextRule[];
  source: TextRule[];
  story: TextRule[];
  provider: TextRule[];
  ignored: string[]; // issue keys
  reading: ReadingOpts; // applyRules ignores it; autoSpeech uses it
};
export const NO_RULES: RuleSet = { builtinCuts: false, builtinMasks: false, global: [], source: [], story: [], provider: [], ignored: [], reading: DEFAULT_READING };

export type IssueKind = "che" | "hong" | "rac";
export type TextIssue = { line: number; kind: IssueKind; phrase: string; key: string; snippet: string; suggestions: string[] };

const WORD_CHAR = "[\\p{L}\\p{N}]";
const TOKEN = /[\p{L}\p{N}*]+/gu;
const HSPACE = /^[^\S\n]+$/;
// Only syntax characters may be escaped under the `u` flag ("\\-" is a SyntaxError outside a class).
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&");
const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);
const isEdgeChar = (c: string | undefined) => !!c && /[\p{L}\p{N}*]/u.test(c);
const cps = (s: string) => Array.from(s);
const nfc = (s: string) => s.normalize("NFC");
const keyOf = (s: string) => nfc(s).toLowerCase();

/** A pattern as a regex source: spaces match any run of spaces, the rest is literal. */
function patternSource(pattern: string): string {
  return nfc(pattern).trim().split(/\s+/).map(escapeRe).join("[^\\S\\n]+");
}

const VOWELS = /[aeiouy]/;
/** A word is masked when a `*` sits between two letters, or when without its `*` no vowel is left. */
function isMasked(word: string): boolean {
  if (!word.includes("*")) return false;
  if (/\p{L}\*+\p{L}/u.test(word)) return true;
  const letters = word.replace(/\*/g, "");
  if (!/\p{L}/u.test(letters)) return false;
  const base = letters.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return !VOWELS.test(base);
}

/** True when `phrase` fits `masked` ("th* d*c"): same words, same letters per word. */
export function fitsMask(masked: string, phrase: string): boolean {
  const a = nfc(masked).trim().split(/\s+/), b = nfc(phrase).trim().split(/\s+/);
  return a.length === b.length && a.every((w, i) => cps(w).length === cps(b[i]!).length);
}

/** Like `fitsMask`, and the letters that are not hidden must be the same. */
export function fitsExact(masked: string, phrase: string): boolean {
  const a = nfc(masked).trim().split(/\s+/), b = nfc(phrase).trim().split(/\s+/);
  if (a.length !== b.length) return false;
  return a.every((w, i) => {
    const x = cps(w), y = cps(b[i]!);
    return x.length === y.length && x.every((c, k) => c === "*" || c.toLowerCase() === y[k]!.toLowerCase());
  });
}

const maskTable = (rules: TextRule[]) => rules.filter((r) => r.kind === "che" && r.pattern.trim() !== "").map((r) => nfc(r.pattern.trim()));
const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.toLowerCase()))].map((l) => xs.find((x) => x.toLowerCase() === l)!);

/** The tables of true phrases, most specific first: the story, the source, then the shared ones plus the built-in ones. */
function levels(rules: RuleSet): string[][] {
  return [
    uniq(maskTable(rules.story)),
    uniq(maskTable(rules.source)),
    uniq([...maskTable(rules.global), ...(rules.builtinMasks ? BUILTIN_MASKS.map(nfc) : [])]),
  ];
}

type Tok = { start: number; end: number; text: string; masked: boolean; done: boolean };
const tokensOf = (line: string): Tok[] =>
  [...line.matchAll(TOKEN)].map((m) => ({ start: m.index!, end: m.index! + m[0].length, text: m[0], masked: isMasked(m[0]), done: false }));

/** Windows of `n` tokens that touch each other through blanks only, with at least one masked word. */
const windowOk = (line: string, toks: Tok[], i: number, n: number) => {
  let masked = false;
  for (let k = i; k < i + n; k++) {
    const t = toks[k]!;
    if (t.done) return false;
    if (t.masked) masked = true;
    if (k > i && !HSPACE.test(line.slice(toks[k - 1]!.end, t.start))) return false;
  }
  return masked;
};

function restoreLine(line: string, table: string[]): string {
  if (!line.includes("*") || table.length === 0) return line;
  const toks = tokensOf(line);
  if (!toks.some((t) => t.masked)) return line;
  const phrases = table.map((p) => ({ text: p, words: p.split(/\s+/) }));
  const maxN = Math.max(...phrases.map((p) => p.words.length));
  const edits: { start: number; end: number; text: string }[] = [];
  for (let n = Math.min(maxN, toks.length); n >= 1; n--) {
    for (let i = 0; i + n <= toks.length; i++) {
      if (!windowOk(line, toks, i, n)) continue;
      const run = line.slice(toks[i]!.start, toks[i + n - 1]!.end);
      const hits = phrases.filter((p) => p.words.length === n && fitsExact(run, p.text));
      if (new Set(hits.map((h) => h.text.toLowerCase())).size !== 1) continue; // none, or two answers: left as it is
      const words = hits[0]!.words;
      for (let k = 0; k < n; k++) {
        const t = toks[i + k]!;
        const src = cps(nfc(t.text)), dst = cps(words[k]!);
        edits.push({ start: t.start, end: t.end, text: src.map((c, x) => (c === "*" ? dst[x]! : c)).join("") });
        t.done = true;
      }
    }
  }
  edits.sort((a, b) => a.start - b.start);
  let out = "", at = 0;
  for (const e of edits) (out += line.slice(at, e.start) + e.text, (at = e.end));
  return out + line.slice(at);
}

const restoreMasks = (text: string, table: string[]) => text.split("\n").map((l) => restoreLine(l, table)).join("\n");

/** A cut pattern without the closing punctuation the reading adds ("xyz." is "xyz" in the file). */
export const cutPattern = (pattern: string) => pattern.trim().replace(/[.!?…\s]+$/u, "");

function cutRegex(raw: string): RegExp | null {
  const pattern = cutPattern(raw);
  if (pattern === "") return null;
  const first = pattern[0];
  try {
    return new RegExp(`[ \\t]*${isWordChar(first) ? `(?<!${WORD_CHAR})` : ""}${patternSource(pattern)}[.!?…]*[ \\t]*$`, "gimu");
  } catch {
    return null; // a bad rule is skipped, never thrown
  }
}

type Hit = { start: number; end: number; level: number; len: number; text: string };

/** Every "thay" rule matched on the same text, the most specific level first (story, provider, source, global), then the longer phrase, then the earlier place; a match that overlaps an accepted one is dropped. The accepted ones, in text order. */
function thayHits(text: string, rules: RuleSet): Hit[] {
  const levelsOrdered = [rules.story, rules.provider, rules.source, rules.global];
  const hits: Hit[] = [];
  levelsOrdered.forEach((rs, level) => {
    for (const rule of rs) {
      if (rule.kind !== "thay") continue;
      const p = nfc(rule.pattern).trim();
      if (p === "") continue;
      const masked = p.includes("*");
      const head = isEdgeChar(p[0]) ? `(?<!${WORD_CHAR})` : "";
      const tail = isEdgeChar(p.at(-1)) ? `(?!${WORD_CHAR})` : "";
      let re: RegExp;
      try {
        re = new RegExp(`${head}${patternSource(p)}${tail}`, masked ? "giu" : "gu");
      } catch {
        continue; // a bad rule is skipped, never thrown
      }
      for (const m of text.matchAll(re)) {
        const r = rule.replacement;
        const f = cps(m[0])[0]!;
        // A masked pattern ignores case, so a capital at its start is kept.
        const out = masked && f !== f.toLowerCase() && r !== "" ? cps(r)[0]!.toUpperCase() + r.slice(cps(r)[0]!.length) : r;
        hits.push({ start: m.index!, end: m.index! + m[0].length, level, len: p.length, text: out });
      }
    }
  });
  hits.sort((a, b) => a.level - b.level || b.len - a.len || a.start - b.start);
  const taken: Hit[] = [];
  for (const h of hits) if (!taken.some((t) => h.start < t.end && t.start < h.end)) taken.push(h);
  return taken.sort((a, b) => a.start - b.start);
}

/** Cuts, then hidden words: the text the "thay" rules see. */
function beforeThay(cleaned: string, rules: RuleSet): string {
  let text = nfc(cleaned);
  if (rules.builtinCuts) text = text.replace(BUILTIN_CUTS, "");
  for (const r of [...rules.global, ...rules.source, ...rules.provider, ...rules.story]) {
    if (r.kind !== "cat") continue;
    const re = cutRegex(r.pattern);
    if (re) text = text.replace(re, "");
  }
  for (const table of levels(rules)) text = restoreMasks(text, table);
  return text;
}

/** input = cleanText(raw). Order: cuts, hidden words, then the "thay" rules in one pass, so replaced text is never replaced again. */
export function applyRules(cleaned: string, rules: RuleSet): string {
  const text = beforeThay(cleaned, rules);
  let out = "", at = 0;
  for (const h of thayHits(text, rules)) (out += text.slice(at, h.start) + h.text, (at = h.end));
  return out + text.slice(at);
}

/** The text a new "thay" or "cat" rule would see: after cuts and masks. `free` has the same length; every character an existing "thay" rule takes is "\uE000" there (line breaks are kept). */
export function openText(cleaned: string, rules: RuleSet): { text: string; free: string } {
  const text = beforeThay(cleaned, rules);
  let free = "", at = 0;
  for (const h of thayHits(text, rules)) (free += text.slice(at, h.start) + text.slice(h.start, h.end).replace(/[^\n]/g, "\uE000"), (at = h.end));
  return { text, free: free + text.slice(at) };
}

const SENTENCE_END = /[.!?…]/;
const RAC = /https?:\/\/|www\.|Truyện FULL|Truyenyy|đang đọc truyện/iu;

/** The part of `line` around `start..end`: up to 40 characters each side, cut between words. */
export function snippetOf(line: string, start: number, end: number): string {
  const side = 40;
  let a = Math.max(0, start - side), b = Math.min(line.length, end + side);
  if (a > 0) {
    const sp = line.indexOf(" ", a);
    if (sp !== -1 && sp < start) a = sp + 1;
  }
  if (b < line.length) {
    const sp = line.lastIndexOf(" ", b);
    if (sp > end) b = sp;
  }
  return `${a > 0 ? "…" : ""}${line.slice(a, b)}${b < line.length ? "…" : ""}`;
}

/** A "rac" phrase comes from the final reading, where lines may have been glued. The longest end of it that a cut can match in `cleaned` (a line end), or the phrase itself. */
export function cutSuffix(cleaned: string, phrase: string): string {
  const text = nfc(cleaned);
  const starts = [0, ...[...phrase.matchAll(/\s+/gu)].map((m) => m.index! + m[0].length)];
  for (const at of starts) {
    const cand = phrase.slice(at).trim();
    if (!RAC.test(cand)) break;
    const re = cutRegex(cand);
    if (re && re.test(text)) return cand;
  }
  return phrase;
}

/** input = the final reading. What is left that looks wrong; `ignored` keys are left out. */
export function findIssues(lines: string[], rules: RuleSet): TextIssue[] {
  const known = levels(rules).flat();
  const ignored = new Set(rules.ignored.map(keyOf));
  const out: TextIssue[] = [];
  const add = (line: number, kind: IssueKind, phrase: string, at: number, suggestions: string[]) => {
    const key = keyOf(phrase);
    if (ignored.has(key)) return;
    out.push({ line, kind, phrase, key, snippet: snippetOf(lines[line]!, at, at + phrase.length), suggestions });
  };
  lines.forEach((text, line) => {
    // Hidden words: runs of masked words that touch through blanks.
    const toks = tokensOf(text);
    for (let i = 0; i < toks.length; i++) {
      if (!toks[i]!.masked) continue;
      let j = i;
      while (j + 1 < toks.length && toks[j + 1]!.masked && HSPACE.test(text.slice(toks[j]!.end, toks[j + 1]!.start))) j++;
      const phrase = text.slice(toks[i]!.start, toks[j]!.end);
      add(line, "che", phrase, toks[i]!.start, known.filter((k) => fitsExact(phrase, k)));
      i = j;
    }
    // Broken characters, in a line that has text.
    if (/[\p{L}\p{N}]/u.test(text)) {
      for (const m of text.matchAll(/\S+/gu)) {
        if (!m[0].includes("�")) continue;
        const word = m[0].replace(/^[^\p{L}\p{N}�]+|[^\p{L}\p{N}�]+$/gu, "");
        if (word) add(line, "hong", word, m.index! + m[0].indexOf(word), []);
      }
    }
    // A line that may still hold a watermark: from the last finished sentence before it to the end.
    const m = RAC.exec(text);
    if (m) {
      let s = 0;
      for (let k = m.index - 1; k >= 0; k--) {
        if (SENTENCE_END.test(text[k]!)) {
          s = k + 1;
          while (/[”"’'»)\]\s]/.test(text[s] ?? "x") && s < m.index) s++;
          break;
        }
      }
      const phrase = text.slice(s).trim();
      add(line, "rac", phrase, s, []);
    }
  });
  return out;
}
