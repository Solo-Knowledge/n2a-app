// Why each line of the reading differs from the chapter's text (spec 2026-12-29-bo-cuc-rong). Pure, renderer-safe.
// It reuses the real rules and joining code, and falls back to autoSpeech's own lines if the two ever disagree.
import { normalizeForSpeech } from "./normalize";
import { cleanText, endsSentence, splitParagraphs } from "./paragraphs";
import { applyRules, type RuleSet } from "./rules";
import { autoSpeech } from "./speech";

export type Reason = "cat" | "che" | "thay" | "cham" | "noi-dong" | "noi-hai-cham" | "ket-cau" | "khac";
export type SpeechTrace = {
  /** Same texts, same order as autoSpeech(raw, rules). No reasons = the line is in the text as it is. */
  lines: { text: string; reasons: Reason[] }[];
  /** Runs of lines that are not read, in front of lines[before] (before === lines.length: at the end). */
  dropped: { before: number; count: number; reasons: Reason[] }[];
};

const ORDER: Reason[] = ["cat", "che", "thay", "cham", "noi-dong", "noi-hai-cham", "ket-cau", "khac"];
const sorted = (rs: Iterable<Reason>): Reason[] => {
  const set = new Set(rs);
  return ORDER.filter((r) => set.has(r));
};
const COLON_END = /[:：]$/u;

/** The lines as the file has them (only the ends trimmed): a line of the reading found here was not rewritten. */
const verbatimOf = (raw: string) => new Set(raw.normalize("NFC").split(/\r\n|\r|\n/).map((l) => l.trim()));

function fallback(raw: string, rules: RuleSet): SpeechTrace {
  const verbatim = verbatimOf(raw);
  return { lines: autoSpeech(raw, rules).map((text) => ({ text, reasons: verbatim.has(text) ? [] : ["khac" as Reason] })), dropped: [] };
}

export function traceSpeech(raw: string, rules: RuleSet = { builtinCuts: false, builtinMasks: false, source: [], story: [], provider: [], ignored: [] }): SpeechTrace {
  const expected = autoSpeech(raw, rules);
  const cleanedLines = cleanText(raw).split("\n");
  const cutsOnly: RuleSet = {
    ...rules,
    builtinMasks: false,
    source: rules.source.filter((r) => r.kind === "cat"),
    story: rules.story.filter((r) => r.kind === "cat"),
    provider: rules.provider.filter((r) => r.kind === "cat"),
  };
  const noThay: RuleSet = {
    ...rules,
    source: rules.source.filter((r) => r.kind !== "thay"),
    story: rules.story.filter((r) => r.kind !== "thay"),
    provider: rules.provider.filter((r) => r.kind !== "thay"),
  };

  // 1. Which rule group changed each line.
  const lines = cleanedLines.map((c) => {
    const a = applyRules(c, cutsOnly), b = applyRules(c, noThay), f = applyRules(c, rules);
    const reasons = new Set<Reason>();
    if (a !== c) reasons.add("cat");
    if (b !== a) reasons.add("che");
    if (f !== b) reasons.add("thay");
    return { before: c, text: f, reasons };
  });

  // 2. Which lines each paragraph of splitParagraphs (before the join) is made of.
  const nonEmpty = lines.map((l, i) => ({ l, i })).filter((x) => x.l.text !== "" );
  const split = splitParagraphs(lines.map((l) => l.text).join("\n"));
  const paraOf = new Map<number, number>();
  let cursor = 0;
  for (let p = 0; p < split.length; p++) {
    let acc = "";
    while (cursor < nonEmpty.length && acc !== split[p]!.text) {
      acc = acc === "" ? nonEmpty[cursor]!.l.text : `${acc} ${nonEmpty[cursor]!.l.text}`;
      paraOf.set(nonEmpty[cursor]!.i, p);
      cursor++;
    }
    if (acc !== split[p]!.text) return fallback(raw, rules);
  }
  if (cursor !== nonEmpty.length) return fallback(raw, rules);

  // A paragraph normalizeForSpeech leaves out by itself (dots only) is one it leaves out anywhere.
  const silent = split.map((p) => normalizeForSpeech([p]).length === 0);
  const isSilent = (i: number) => paraOf.has(i) && silent[paraOf.get(i)!]!;
  /** Why line i is not read, or null when it is read or was blank to begin with. */
  const unread = (i: number): Iterable<Reason> | null => {
    if (isSilent(i)) return ["cham"];
    const l = lines[i]!;
    return l.text === "" && l.before !== "" ? l.reasons : null;
  };

  // 3. Match the joined paragraphs to the lines; whatever is not matched was dropped.
  const final = normalizeForSpeech(split);
  const out: SpeechTrace = { lines: [], dropped: [] };
  const verbatim = verbatimOf(raw);
  let pending: { count: number; reasons: Set<Reason> } | null = null;
  const flush = () => {
    if (pending) out.dropped.push({ before: out.lines.length, count: pending.count, reasons: sorted(pending.reasons) });
    pending = null;
  };
  const drop = (i: number) => {
    const why = unread(i);
    if (!why) return;
    pending ??= { count: 0, reasons: new Set() };
    pending.count++;
    for (const r of why) pending.reasons.add(r);
  };
  let k = 0; // index into lines
  for (const para of final) {
    const skipped = () => k < lines.length && (lines[k]!.text === "" || isSilent(k));
    while (skipped()) drop(k++);
    if (k >= lines.length) return fallback(raw, rules);
    flush();
    const reasons = new Set<Reason>();
    const members: number[] = [];
    let acc = "";
    while (acc !== para.text) {
      // An unread line in the middle of a joined paragraph has no place of its own: its reason goes to the paragraph.
      while (skipped()) for (const r of unread(k++) ?? []) reasons.add(r);
      if (k >= lines.length) return fallback(raw, rules);
      acc = acc === "" ? lines[k]!.text : `${acc} ${lines[k]!.text}`;
      members.push(k);
      k++;
      if (para.text.length < acc.length) return fallback(raw, rules);
    }
    members.forEach((m, n) => {
      lines[m]!.reasons.forEach((r) => reasons.add(r));
      if (n > 0) {
        const joinedAcrossBlank = paraOf.get(m) !== paraOf.get(members[n - 1]!);
        reasons.add(joinedAcrossBlank && COLON_END.test(lines[members[n - 1]!]!.text) ? "noi-hai-cham" : "noi-dong");
      }
    });
    const text = para.kind === "break" || endsSentence(para.text) ? para.text : `${para.text}.`;
    if (text !== para.text) reasons.add("ket-cau");
    if (reasons.size === 0 && !verbatim.has(text)) reasons.add("khac");
    out.lines.push({ text, reasons: sorted(reasons) });
  }
  while (k < lines.length) drop(k++);
  flush();
  if (out.lines.length !== expected.length || out.lines.some((l, i) => l.text !== expected[i])) return fallback(raw, rules);
  return out;
}
