// Cleaning rules per story and the scan of each chapter (spec 2026-12-29-lam-sach-van-ban).
// This is the only place that reads the rule tables. The text file is never written: rules apply to what is read.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { BUILTIN_MASKS, BUILTIN_RULES_VERSION } from "../text/builtin-rules";
import { cleanText } from "../text/paragraphs";
import { DEFAULT_READING, applyRules, cutSuffix, findIssues, type IssueKind, type RuleKind, type RuleSet, type TextIssue, type TextRule } from "../text/rules";
import { autoSpeech, mergeSpeech } from "../text/speech";
import { sourceById } from "../sources/index";
import { readCustomProvider } from "../providers/config";
import { InputError } from "./errors";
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
    global: [],
    source: pick("nguon"),
    story: pick("truyen"),
    provider: pick("provider"),
    reading: DEFAULT_READING,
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
  // A watermark phrase is proposed as a cut only as far as one source line, so the cut always matches.
  const found: TextIssue[] = findIssues(lines, rules).map((i) => (i.kind === "rac" ? { ...i, phrase: cutSuffix(cleaned, i.phrase) } : i));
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

// ---- review: what the screen shows and the changes it can make ----

export type RuleRow = { id: number; kind: RuleKind; pattern: string; replacement: string };
export type IssueGroup = {
  kind: IssueKind;
  key: string;
  phrase: string;
  suggestions: string[];
  count: number;
  places: { chapterId: number; position: number; line: number; snippet: string; phrase: string }[]; // the first 20
};
const MAX_PLACES = 20;
const MAX_RULE_CHARS = 200;
const nfc = (s: string) => s.normalize("NFC");

const sourceKeyOf = (story: Row) => (story.source as string | null) ?? FILE_SOURCE;
const ruleRows = (lib: Library, scope: RuleScope, key: string): RuleRow[] =>
  lib.db
    .all("SELECT id, kind, pattern, replacement FROM text_rules WHERE scope = ? AND scope_key = ? AND kind != 'bo-qua' ORDER BY id", scope, key)
    .map((r) => ({ id: r.id as number, kind: r.kind as RuleKind, pattern: r.pattern as string, replacement: r.replacement as string }));

function sourceName(key: string): string {
  if (key === FILE_SOURCE) return "Tệp văn bản";
  try {
    return sourceById(key).name;
  } catch {
    return key;
  }
}

function providerName(key: string): string {
  if (key === "edge") return "Edge";
  try {
    return readCustomProvider(key)?.label ?? key;
  } catch {
    return key;
  }
}

/** Everything the "Làm sạch" screen shows for one story. */
export function cleanView(lib: Library, slug: string) {
  const story = lib.storyRow(slug);
  const sid = story.id as number;
  const rows = lib.db.all(
    `SELECT i.chapter_id AS cid, c.position AS pos, i.line, i.kind, i.phrase, i.key, i.snippet, i.suggestions
     FROM text_issues i JOIN chapters c ON c.id = i.chapter_id WHERE c.story_id = ? ORDER BY c.position, i.line, i.rowid`,
    sid,
  );
  const byKey = new Map<string, IssueGroup>();
  for (const r of rows) {
    const k = `${r.kind}\0${r.key}`;
    let g = byKey.get(k);
    if (!g) {
      g = { kind: r.kind as IssueKind, key: r.key as string, phrase: r.phrase as string, suggestions: JSON.parse(r.suggestions as string) as string[], count: 0, places: [] };
      byKey.set(k, g);
    }
    g.count++;
    if (g.places.length < MAX_PLACES) g.places.push({ chapterId: r.cid as number, position: r.pos as number, line: r.line as number, snippet: r.snippet as string, phrase: r.phrase as string });
  }
  const groups = [...byKey.values()].sort((a, b) => b.count - a.count);

  const busy = new Set(
    lib.db
      .all(
        `SELECT ji.chapter_id AS c FROM job_items ji JOIN jobs j ON j.id = ji.job_id
         WHERE j.status IN ('cho','dang-chay','tam-dung') AND ji.status != 'bo-qua' AND ji.chapter_id IS NOT NULL`,
      )
      .map((r) => r.c as number),
  );
  const defaults = lib.settingsRow();
  const staleAudio = lib.db
    .all("SELECT * FROM chapters WHERE story_id = ? AND audio_file IS NOT NULL ORDER BY position", sid)
    .filter((c) => !busy.has(c.id as number) && lib.reasonsFor(c, story, defaults).includes("noi-dung"))
    .map((c) => c.id as number);

  const off = new Set(String(story.rules_off ?? "").split(",").filter((x) => x !== ""));
  const srcKey = sourceKeyOf(story);
  const provKey = lib.effective(story, defaults).provider;
  const countStories = (where: string, key: string) => lib.db.get(`SELECT COUNT(*) AS n FROM stories WHERE ${where}`, key)!.n as number;
  const provStories = lib.db.all("SELECT * FROM stories").filter((s) => lib.effective(s, defaults).provider === provKey).length;
  return {
    groups,
    staleAudio,
    source: {
      key: srcKey,
      name: sourceName(srcKey),
      stories: srcKey === FILE_SOURCE ? lib.db.get("SELECT COUNT(*) AS n FROM stories WHERE source IS NULL")!.n as number : countStories("source = ?", srcKey),
      builtinCuts: CUT_SOURCES.has(srcKey) ? 1 : 0,
      builtinMasks: BUILTIN_MASKS.map((m) => m),
      rules: ruleRows(lib, "nguon", srcKey),
    },
    story: {
      rules: ruleRows(lib, "truyen", String(sid)),
      ignored: lib.db
        .all("SELECT id, pattern FROM text_rules WHERE scope = 'truyen' AND scope_key = ? AND kind = 'bo-qua' ORDER BY id", String(sid))
        .map((r) => ({ id: r.id as number, key: r.pattern as string })),
      off: { cat: off.has("cat"), che: off.has("che") },
    },
    provider: { key: provKey, name: providerName(provKey), stories: provStories, rules: ruleRows(lib, "provider", provKey) },
  };
}

/** Adds a rule at a level; a pattern the engine could not use is refused here, with a message. */
export function addTextRule(lib: Library, slug: string, p: { scope: RuleScope; kind: RuleKind | "bo-qua"; pattern: string; replacement: string }): { id: number } {
  const story = lib.storyRow(slug);
  if (!["nguon", "truyen", "provider"].includes(p.scope)) throw new InputError("Cấp quy tắc không hợp lệ.");
  if (!["cat", "che", "thay", "bo-qua"].includes(p.kind)) throw new InputError("Loại quy tắc không hợp lệ.");
  if (p.scope === "provider" && p.kind !== "thay") throw new InputError("Quy tắc theo giọng đọc chỉ có loại thay thế.");
  if (p.kind === "bo-qua" && p.scope !== "truyen") throw new InputError("Chỉ bỏ qua được trong phạm vi một truyện.");
  const lineBreak = /[\r\n\u2028\u2029]/;
  let pattern = nfc(String(p.pattern ?? "")).trim();
  const replacement = p.kind === "thay" ? nfc(String(p.replacement ?? "")) : "";
  if (pattern === "") throw new InputError("Cụm từ không được để trống.");
  if (lineBreak.test(pattern) || lineBreak.test(replacement)) throw new InputError("Cụm từ và chữ thay thế phải nằm trên một dòng.");
  if (Array.from(pattern).length > MAX_RULE_CHARS || Array.from(replacement).length > MAX_RULE_CHARS) throw new InputError(`Cụm từ và chữ thay thế dài tối đa ${MAX_RULE_CHARS} ký tự.`);
  if (p.kind === "che") {
    if (pattern.includes("*")) throw new InputError("Hãy nhập cụm từ đúng, không có dấu *.");
    if (!/\p{L}/u.test(pattern)) throw new InputError("Cụm từ phải có chữ cái.");
  }
  if (p.kind === "bo-qua") pattern = pattern.toLowerCase();
  const key = p.scope === "nguon" ? sourceKeyOf(story) : p.scope === "truyen" ? String(story.id) : lib.effective(story, lib.settingsRow()).provider;
  if (lib.db.get("SELECT 1 AS x FROM text_rules WHERE scope = ? AND scope_key = ? AND kind = ? AND pattern = ?", p.scope, key, p.kind, pattern)) {
    throw new InputError("Quy tắc này đã có.");
  }
  lib.db.run("INSERT INTO text_rules (scope, scope_key, kind, pattern, replacement, created_at) VALUES (?, ?, ?, ?, ?, ?)", p.scope, key, p.kind, pattern, replacement, lib.now());
  const id = lib.db.get("SELECT last_insert_rowid() AS id")!.id as number;
  return { id };
}

export function removeTextRule(lib: Library, id: number): void {
  lib.db.run("DELETE FROM text_rules WHERE id = ?", id);
}

/** Switches the built-in cuts and the built-in hidden-word table off for one story. */
export function setRulesOff(lib: Library, slug: string, off: { cat: boolean; che: boolean }): void {
  const story = lib.storyRow(slug);
  const value = [off.cat ? "cat" : "", off.che ? "che" : ""].filter((x) => x !== "").join(",");
  lib.db.run("UPDATE stories SET rules_off = ? WHERE id = ?", value, story.id);
}

/** Replaces `phrase` by `replacement` in one line of the reading, as a hand edit. Nothing is written when the line moved. */
export async function fixIssueHere(lib: Library, p: { chapterId: number; line: number; phrase: string; replacement: string }): Promise<void> {
  const stale = () => new InputError("Chỗ này đã thay đổi, hãy xem lại danh sách.");
  const r = await lib.chapterReading(p.chapterId);
  const merged = r.edited ? mergeSpeech(r.base, r.mine, autoSpeech(r.raw, r.rules)).lines : autoSpeech(r.raw, r.rules);
  const phrase = nfc(p.phrase);
  const text = merged[p.line];
  if (phrase === "" || text === undefined || !text.includes(phrase)) throw stale();
  merged[p.line] = text.split(phrase).join(nfc(p.replacement));
  await lib.saveReading(p.chapterId, { speech: merged.join("\n"), token: r.token });
}
