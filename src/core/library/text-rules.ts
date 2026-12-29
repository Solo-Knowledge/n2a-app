// Cleaning rules per story and the scan of each chapter (spec 2026-12-29-lam-sach-van-ban).
// This is the only place that reads the rule tables. The text file is never written: rules apply to what is read.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { BUILTIN_RULES_VERSION } from "../text/builtin-rules";
import { cleanText } from "../text/paragraphs";
import { applyRules, findIssues, type RuleKind, type RuleSet, type TextIssue, type TextRule } from "../text/rules";
import { autoSpeech, mergeSpeech } from "../text/speech";
import { type Library, normalizeStoredText } from "./library";
import type { Row } from "./store";

export type RuleScope = "nguon" | "truyen" | "provider";
/** `scope_key` of the stories that have no source (added from a file). */
export const FILE_SOURCE = "file";
/** Sources whose built-in cuts are known to be right (the others leave the text alone). */
const CUT_SOURCES = new Set(["truyenhh-com", FILE_SOURCE]);
/** How many times a job re-scans a chapter whose rules moved under it. */
export const MAX_ATTEMPTS = 3;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** The rules that apply to a story: its source's, its own, and those of the provider it is read with. */
export function effectiveRules(lib: Library, story: Row): RuleSet {
  const source = (story.source as string | null) ?? FILE_SOURCE;
  const off = new Set(String(story.rules_off ?? "").split(",").filter((x) => x !== ""));
  const provider = lib.effective(story, lib.settingsRow()).provider;
  const rows = lib.db.all(
    `SELECT scope, kind, pattern, replacement FROM text_rules
     WHERE (scope = 'nguon' AND scope_key = ?) OR (scope = 'truyen' AND scope_key = ?) OR (scope = 'provider' AND scope_key = ?)
     ORDER BY length(pattern) DESC, id`,
    source, String(story.id), provider,
  );
  const pick = (scope: RuleScope): TextRule[] =>
    rows
      .filter((r) => r.scope === scope && r.kind !== "bo-qua" && !(scope === "nguon" && off.has(r.kind as string)))
      .map((r) => ({ kind: r.kind as RuleKind, pattern: r.pattern as string, replacement: r.replacement as string }));
  return {
    builtinCuts: CUT_SOURCES.has(source) && !off.has("cat"),
    builtinMasks: !off.has("che"),
    source: pick("nguon"),
    story: pick("truyen"),
    provider: pick("provider"),
    ignored: rows.filter((r) => r.scope === "truyen" && r.kind === "bo-qua").map((r) => r.pattern as string),
  };
}

/** What a scan depends on: the rules, the built-in tables and the chapter's text and hand edit. */
const scanKey = (rules: RuleSet, ch: Row) =>
  sha256(`${JSON.stringify(rules)}\0${BUILTIN_RULES_VERSION}\0${ch.text_hash}\0${ch.speech_hash ?? ""}`);

export function isScanned(lib: Library, ch: Row, story: Row): boolean {
  return ch.scan_key != null && ch.scan_key === scanKey(effectiveRules(lib, story), ch);
}

const issuesOf = (lib: Library, id: number) =>
  lib.db.all("SELECT line, kind, phrase, key, snippet, suggestions FROM text_issues WHERE chapter_id = ? ORDER BY rowid", id).map((r) => ({
    line: r.line as number, kind: r.kind as string, phrase: r.phrase as string, key: r.key as string, snippet: r.snippet as string, suggestions: r.suggestions as string,
  }));

async function scanWith(lib: Library, id: number, story: Row, rules: RuleSet): Promise<boolean> {
  const ch = lib.chapterRow(id);
  if (ch.fetch_state !== null) return false;
  const key = scanKey(rules, ch);
  if (ch.scan_key === key) return false;
  const raw = normalizeStoredText(await readFile(lib.textPath(story.slug as string, id), "utf8"));
  // The file is being written, or was changed outside the app: wait for the next scan.
  if (sha256(raw) !== ch.text_hash) return false;
  const cleaned = cleanText(raw);
  const applied = applyRules(cleaned, rules);
  // NFC alone is not a rule: a chapter the rules leave as it is keeps rules_hash NULL (and its audio).
  const rulesHash = applied !== cleaned.normalize("NFC") ? sha256(applied) : null;
  const fresh = autoSpeech(raw, rules);
  const hand = lib.db.get("SELECT base, text FROM chapter_speech WHERE chapter_id = ?", id);
  const lines = hand ? mergeSpeech((hand.base as string).split("\n"), (hand.text as string).split("\n"), fresh).lines : fresh;
  const found: TextIssue[] = findIssues(lines, rules);
  const rows = found.map((i) => ({ ...i, suggestions: JSON.stringify(i.suggestions) }));
  return lib.db.tx(() => {
    const now = lib.chapterRow(id);
    // Something moved while the file was read: leave it, the next scan sees the new state.
    if (now.text_hash !== ch.text_hash || now.speech_hash !== ch.speech_hash || now.fetch_state !== null) return false;
    if (scanKey(effectiveRules(lib, story), now) !== key) return false;
    const before = issuesOf(lib, id);
    const same = before.length === rows.length && before.every((b, k) => JSON.stringify(b) === JSON.stringify({ line: rows[k]!.line, kind: rows[k]!.kind, phrase: rows[k]!.phrase, key: rows[k]!.key, snippet: rows[k]!.snippet, suggestions: rows[k]!.suggestions }));
    const changed = (now.rules_hash ?? null) !== rulesHash || !same;
    lib.db.run("UPDATE chapters SET rules_hash = ?, scan_key = ? WHERE id = ?", rulesHash, key, id);
    if (!same) {
      lib.db.run("DELETE FROM text_issues WHERE chapter_id = ?", id);
      for (const r of rows) {
        lib.db.run("INSERT INTO text_issues (chapter_id, line, kind, phrase, key, snippet, suggestions) VALUES (?, ?, ?, ?, ?, ?, ?)", id, r.line, r.kind, r.phrase, r.key, r.snippet, r.suggestions);
      }
    }
    return changed;
  });
}

/** Scans one chapter if its scan_key is stale. True = its rules_hash or its issues changed. */
export async function scanChapter(lib: Library, id: number): Promise<boolean> {
  const story = lib.storyById(lib.chapterRow(id).story_id);
  return scanWith(lib, id, story, effectiveRules(lib, story));
}

/** Scans every stale chapter that has text; returns how many changed. Stops at `signal`. */
export async function scanStale(lib: Library, o: { signal?: AbortSignal } = {}): Promise<number> {
  let changed = 0;
  for (const story of lib.db.all("SELECT * FROM stories")) {
    const rules = effectiveRules(lib, story);
    const todo = lib.db.all("SELECT id, text_hash, speech_hash, scan_key FROM chapters WHERE story_id = ? AND fetch_state IS NULL ORDER BY position", story.id);
    for (const ch of todo) {
      if (o.signal?.aborted) return changed;
      if (ch.scan_key === scanKey(rules, ch)) continue;
      try {
        if (await scanWith(lib, ch.id as number, story, rules)) changed++;
      } catch {
        // One broken chapter (a missing file, say) does not stop the others.
      }
      await new Promise<void>((r) => setImmediate(r));
    }
  }
  return changed;
}
