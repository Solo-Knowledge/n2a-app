// Cleaning rules per story and the scan of each chapter (spec 2026-12-29-lam-sach-van-ban).
// This is the only place that reads the rule tables. The text file is never written: rules apply to what is read.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { BUILTIN_MASKS, BUILTIN_RULES_VERSION } from "../text/builtin-rules";
import { cleanText } from "../text/paragraphs";
import { DEFAULT_READING, applyRules, cutSuffix, findIssues, type IssueKind, type ReadingOpts, type RuleKind, type RuleSet, type TextIssue, type TextRule } from "../text/rules";
import { autoSpeech, mergeSpeech } from "../text/speech";
import { sourceById } from "../sources/index";
import { readCustomProvider } from "../providers/config";
import { InputError } from "./errors";
import type { Library } from "./library";
import type { Row } from "./store";
import { normalizeStoredText } from "./stored-text";

export type RuleScope = "chung" | "nguon" | "provider" | "truyen";
/** `scope_key` of the stories that have no source (added from a file). */
export const FILE_SOURCE = "file";
/** Sources whose built-in cuts are known to be right (the others leave the text alone). */
const CUT_SOURCES = new Set(["truyenhh-com", FILE_SOURCE]);
/** How many times a job re-scans a chapter whose rules moved under it. */
export const MAX_ATTEMPTS = 3;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

// ---- the five switches: on the library (settings.text_switches) and per story (stories.text_switches) ----

export type SwitchId = "cat" | "che" | "dots" | "colon" | "lines";
export const SWITCH_IDS: readonly SwitchId[] = ["cat", "che", "dots", "colon", "lines"];
export type Switches = Record<SwitchId, boolean>;

/** The switches a JSON column sets; broken JSON or a wrong type reads as nothing set. */
function parseSwitches(json: unknown): Partial<Switches> {
  let v: unknown;
  try {
    v = JSON.parse(String(json ?? "{}"));
  } catch {
    return {};
  }
  if (typeof v !== "object" || v === null || Array.isArray(v)) return {};
  const out: Partial<Switches> = {};
  for (const id of SWITCH_IDS) {
    const x = (v as Record<string, unknown>)[id];
    if (typeof x === "boolean") out[id] = x;
  }
  return out;
}

const switchId = (id: unknown): SwitchId => {
  if (!SWITCH_IDS.includes(id as SwitchId)) throw new InputError("Công tắc không hợp lệ.");
  return id as SwitchId;
};

export function globalSwitches(lib: Library): Switches {
  const all = Object.fromEntries(SWITCH_IDS.map((id) => [id, true])) as Switches;
  return { ...all, ...parseSwitches(lib.settingsRow().text_switches) };
}

/** Only the switches the story sets itself. */
export function storySwitches(story: Row): Partial<Switches> {
  return parseSwitches(story.text_switches);
}

export function setGlobalSwitch(lib: Library, id: SwitchId, on: boolean): void {
  switchId(id);
  const sw = parseSwitches(lib.settingsRow().text_switches);
  if (on) delete sw[id]; // a missing key = on
  else sw[id] = false;
  lib.db.run("UPDATE settings SET text_switches = ? WHERE id = 1", JSON.stringify(sw));
}

/** `null` = follow the library. */
export function setStorySwitch(lib: Library, slug: string, id: SwitchId, on: boolean | null): void {
  switchId(id);
  const story = lib.storyRow(slug);
  const sw = parseSwitches(story.text_switches);
  if (on === null) delete sw[id];
  else sw[id] = on;
  lib.db.run("UPDATE stories SET text_switches = ? WHERE id = ?", JSON.stringify(sw), story.id);
}

const switchesOf = (lib: Library, story: Row): Switches => ({ ...globalSwitches(lib), ...storySwitches(story) });

// ---- the rules of each level ----

const nfc = (s: string) => s.normalize("NFC");
/** How two rules are compared across levels: the kind and the phrase (NFC, trimmed, case kept). */
const phraseKey = (kind: string, pattern: string) => `${kind}\0${nfc(pattern).trim()}`;
const SHARED: readonly RuleScope[] = ["chung", "nguon", "provider"];

type LevelRow = { id: number; scope: RuleScope; kind: RuleKind | "bo-qua"; pattern: string; replacement: string };

/** The rows of the four levels that act on the story (most specific level wins later), after its switches and turned-off phrases. */
function storyLevels(lib: Library, story: Row): { sw: Switches; rows: LevelRow[] } {
  const source = (story.source as string | null) ?? FILE_SOURCE;
  const provider = lib.effective(story, lib.settingsRow()).provider;
  const sw = switchesOf(lib, story);
  const off = new Set(lib.db.all("SELECT kind, pattern FROM text_rules_off WHERE story_id = ?", story.id).map((r) => phraseKey(r.kind as string, r.pattern as string)));
  const rows = lib.db
    .all(
      `SELECT id, scope, kind, pattern, replacement FROM text_rules
       WHERE (scope = 'chung' AND scope_key = '') OR (scope = 'nguon' AND scope_key = ?) OR (scope = 'truyen' AND scope_key = ?) OR (scope = 'provider' AND scope_key = ?)
       ORDER BY length(pattern) DESC, id`,
      source, String(story.id), provider,
    )
    .map((r) => ({ id: r.id as number, scope: r.scope as RuleScope, kind: r.kind as LevelRow["kind"], pattern: r.pattern as string, replacement: r.replacement as string }))
    .filter((r) => {
      if (r.scope === "truyen") return true; // the story's own rules run whatever the switches say
      if ((r.kind === "cat" && !sw.cat) || (r.kind === "che" && !sw.che)) return false;
      return !off.has(phraseKey(r.kind, r.pattern));
    });
  return { sw, rows };
}

/** The rules that apply to a story: the shared ones, its source's, those of the provider it is read with, and its own. */
export function effectiveRules(lib: Library, story: Row): RuleSet {
  const source = (story.source as string | null) ?? FILE_SOURCE;
  const { sw, rows } = storyLevels(lib, story);
  const pick = (scope: RuleScope): TextRule[] =>
    rows
      .filter((r) => r.scope === scope && r.kind !== "bo-qua")
      .map((r) => ({ kind: r.kind as RuleKind, pattern: r.pattern, replacement: r.replacement }));
  return {
    builtinCuts: CUT_SOURCES.has(source) && sw.cat,
    builtinMasks: sw.che,
    global: pick("chung"),
    source: pick("nguon"),
    story: pick("truyen"),
    provider: pick("provider"),
    reading: { dots: sw.dots, colon: sw.colon, lines: sw.lines },
    ignored: rows.filter((r) => r.scope === "truyen" && r.kind === "bo-qua").map((r) => r.pattern),
  };
}

export type RuleRow = { id: number; kind: RuleKind; pattern: string; replacement: string };
export type InheritedRule = RuleRow & { scope: "chung" | "nguon" | "provider" };

/** The shared rules that really act on the story: not off, not replaced by a more specific level, switch on. */
export function inheritedRules(lib: Library, story: Row): InheritedRule[] {
  const { rows } = storyLevels(lib, story);
  const rank = (s: RuleScope) => (s === "truyen" ? 3 : SHARED.indexOf(s));
  const best = new Map<string, number>();
  for (const r of rows) {
    if (r.kind === "bo-qua") continue;
    const k = phraseKey(r.kind, r.pattern);
    best.set(k, Math.max(best.get(k) ?? -1, rank(r.scope)));
  }
  return rows
    .filter((r): r is LevelRow & { scope: InheritedRule["scope"]; kind: RuleKind } => r.scope !== "truyen" && r.kind !== "bo-qua" && best.get(phraseKey(r.kind, r.pattern)) === rank(r.scope))
    .sort((a, b) => rank(a.scope) - rank(b.scope) || a.id - b.id)
    .map((r) => ({ id: r.id, scope: r.scope, kind: r.kind, pattern: r.pattern, replacement: r.replacement }));
}

/** Turns an inherited phrase off (or on again) for one story. Kept by (kind, phrase), so it outlives the rule itself. */
export function setRuleOff(lib: Library, slug: string, p: { kind: RuleKind; pattern: string; off: boolean }): void {
  const story = lib.storyRow(slug);
  if (!["cat", "che", "thay"].includes(p.kind)) throw new InputError("Loại quy tắc không hợp lệ.");
  const pattern = nfc(String(p.pattern ?? "")).trim();
  if (pattern === "") throw new InputError("Cụm từ không được để trống.");
  if (p.off) lib.db.run("INSERT OR IGNORE INTO text_rules_off (story_id, kind, pattern) VALUES (?, ?, ?)", story.id, p.kind, pattern);
  else lib.db.run("DELETE FROM text_rules_off WHERE story_id = ? AND kind = ? AND pattern = ?", story.id, p.kind, pattern);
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

const isDefaultReading = (r: ReadingOpts) => r.dots === DEFAULT_READING.dots && r.colon === DEFAULT_READING.colon && r.lines === DEFAULT_READING.lines;
const sameLines = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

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
  const hand = lib.db.get("SELECT base, text FROM chapter_speech WHERE chapter_id = ?", id);
  const merged = (auto: string[]) => (hand ? mergeSpeech((hand.base as string).split("\n"), (hand.text as string).split("\n"), auto).lines : auto);
  const lines = merged(autoSpeech(raw, rules));
  // The final reading is compared with the one the default reading switches give (not computed twice when every
  // switch is at its default): a switch that changes nothing here, or only where the hand edit won, outdates nothing.
  const usual = isDefaultReading(rules.reading) || sameLines(lines, merged(autoSpeech(raw, { ...rules, reading: DEFAULT_READING })));
  // NFC alone is not a rule: a chapter the rules leave as it is keeps rules_hash NULL (and its audio).
  const rulesHash = usual ? (applied !== cleaned.normalize("NFC") ? sha256(applied) : null) : sha256(`${applied}\0${lines.join("\n")}`);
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

export type IssueGroup = {
  kind: IssueKind;
  key: string;
  phrase: string;
  suggestions: string[];
  count: number;
  places: { chapterId: number; position: number; line: number; snippet: string; phrase: string }[]; // the first 20
};
const MAX_PLACES = 20;
export const MAX_RULE_CHARS = 200;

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
      rules: ruleRows(lib, "nguon", srcKey),
    },
    builtinMasks: BUILTIN_MASKS.map((m) => m),
    globalSwitches: globalSwitches(lib),
    story: {
      id: sid,
      rules: ruleRows(lib, "truyen", String(sid)),
      ignored: lib.db
        .all("SELECT id, pattern FROM text_rules WHERE scope = 'truyen' AND scope_key = ? AND kind = 'bo-qua' ORDER BY id", String(sid))
        .map((r) => ({ id: r.id as number, key: r.pattern as string })),
      switches: storySwitches(story),
      inherited: inheritedRules(lib, story).map((r) => ({ ...r, levelName: r.scope === "chung" ? "Chung" : r.scope === "nguon" ? sourceName(srcKey) : providerName(provKey) })),
      off: lib.db
        .all("SELECT kind, pattern FROM text_rules_off WHERE story_id = ? ORDER BY rowid", sid)
        .map((r) => ({ kind: r.kind as RuleKind, pattern: r.pattern as string })),
    },
    provider: { key: provKey, name: providerName(provKey), stories: provStories, rules: ruleRows(lib, "provider", provKey) },
  };
}

export type NewRule = { scope: RuleScope; kind: RuleKind | "bo-qua"; pattern: string; replacement: string };

/** The one set of checks for every way to add a rule; a pattern the engine could not use is refused here, with a message. */
export function checkRule(p: NewRule): { pattern: string; replacement: string } {
  if (!["chung", "nguon", "truyen", "provider"].includes(p.scope)) throw new InputError("Cấp quy tắc không hợp lệ.");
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
  return { pattern, replacement };
}

/** Adds a rule after `checkRule`; an existing (scope, key, kind, phrase) is refused. */
export function insertRule(lib: Library, key: string, p: NewRule): { id: number } {
  const { pattern, replacement } = checkRule(p);
  if (lib.db.get("SELECT 1 AS x FROM text_rules WHERE scope = ? AND scope_key = ? AND kind = ? AND pattern = ?", p.scope, key, p.kind, pattern)) {
    throw new InputError("Quy tắc này đã có.");
  }
  lib.db.run("INSERT INTO text_rules (scope, scope_key, kind, pattern, replacement, created_at) VALUES (?, ?, ?, ?, ?, ?)", p.scope, key, p.kind, pattern, replacement, lib.now());
  return { id: lib.db.get("SELECT last_insert_rowid() AS id")!.id as number };
}

/** Adds a rule at a level for one story (its source, its voice, the library, or the story itself). */
export function addTextRule(lib: Library, slug: string, p: NewRule): { id: number } {
  const story = lib.storyRow(slug);
  const key = p.scope === "chung" ? "" : p.scope === "nguon" ? sourceKeyOf(story) : p.scope === "truyen" ? String(story.id) : lib.effective(story, lib.settingsRow()).provider;
  return insertRule(lib, key, p);
}

// ---- the shared levels, seen from Settings ----

export type SharedScope = "chung" | "nguon" | "provider";
export type TextConfigView = {
  switches: Switches;
  builtinMasks: string[];
  groups: { scope: SharedScope; key: string; name: string; stories: number; rules: RuleRow[] }[];
};
type Known = { sources: { key: string; name: string }[]; providers: { key: string; name: string }[] };

const sharedScope = (s: unknown): SharedScope => {
  if (s !== "chung" && s !== "nguon" && s !== "provider") throw new InputError("Cấp quy tắc không hợp lệ.");
  return s;
};

/** Every shared level with its rules and how many stories it reaches. A level that only has rules left (a removed provider) is listed too. */
export function textConfigView(lib: Library, known: Known): TextConfigView {
  const defaults = lib.settingsRow();
  const stories = lib.db.all("SELECT * FROM stories");
  const providerOf = new Map(stories.map((s) => [s.id as number, lib.effective(s, defaults).provider]));
  const countSource = (key: string) => stories.filter((s) => sourceKeyOf(s) === key).length;
  const countProvider = (key: string) => [...providerOf.values()].filter((p) => p === key).length;
  const group = (scope: SharedScope, key: string, name: string, n: number) => ({ scope, key, name, stories: n, rules: ruleRows(lib, scope, key) });

  const sources = [...known.sources];
  if (!sources.some((x) => x.key === FILE_SOURCE)) sources.push({ key: FILE_SOURCE, name: sourceName(FILE_SOURCE) });
  const used = lib.db.all("SELECT DISTINCT scope, scope_key AS k FROM text_rules WHERE scope IN ('nguon', 'provider') AND kind != 'bo-qua' ORDER BY scope, k");
  const orphans = (scope: "nguon" | "provider", list: { key: string }[]) =>
    used.filter((r) => r.scope === scope && !list.some((x) => x.key === r.k)).map((r) => ({ key: r.k as string, name: r.k as string }));
  const srcAll = [...sources, ...orphans("nguon", sources)];
  const provAll = [...known.providers, ...orphans("provider", known.providers)];
  return {
    switches: globalSwitches(lib),
    builtinMasks: BUILTIN_MASKS.map((m) => m),
    groups: [
      group("chung", "", "Chung", stories.length),
      ...srcAll.map((x) => group("nguon", x.key, x.name, countSource(x.key))),
      ...provAll.map((x) => group("provider", x.key, x.name, countProvider(x.key))),
    ],
  };
}

/** Adds a rule to a shared level; the key of `chung` is always empty. */
export function addSharedRule(lib: Library, p: { scope: SharedScope; key: string; kind: RuleKind; pattern: string; replacement: string }): { id: number } {
  const scope = sharedScope(p.scope);
  const key = scope === "chung" ? "" : String(p.key ?? "").trim();
  if (scope !== "chung" && key === "") throw new InputError("Thiếu nguồn hoặc giọng đọc.");
  return insertRule(lib, key, { ...p, scope });
}

/** Stories a change would touch. A rule is judged as if it existed already; a switch counts the stories that follow it. */
export function textImpact(lib: Library, p: { switch: SwitchId } | { scope: SharedScope; key: string; kind: RuleKind; pattern: string }): number {
  const stories = lib.db.all("SELECT * FROM stories");
  if ("switch" in p) {
    const id = switchId(p.switch);
    return stories.filter((s) => storySwitches(s)[id] === undefined).length;
  }
  const scope = sharedScope(p.scope);
  if (!["cat", "che", "thay"].includes(p.kind)) throw new InputError("Loại quy tắc không hợp lệ.");
  const want = phraseKey(p.kind, p.pattern);
  if (nfc(String(p.pattern ?? "")).trim() === "") return 0;
  const key = scope === "chung" ? "" : String(p.key ?? "");
  const rank = (s: RuleScope) => (s === "truyen" ? 3 : SHARED.indexOf(s));
  const defaults = lib.settingsRow();
  let n = 0;
  for (const s of stories) {
    const reaches = scope === "chung" || (scope === "nguon" ? sourceKeyOf(s) === key : lib.effective(s, defaults).provider === key);
    if (!reaches) continue;
    const { sw, rows } = storyLevels(lib, s); // rows are already without turned-off phrases and switched-off kinds
    if ((p.kind === "cat" && !sw.cat) || (p.kind === "che" && !sw.che)) continue;
    const off = lib.db.get("SELECT 1 AS x FROM text_rules_off WHERE story_id = ? AND kind = ? AND pattern = ?", s.id, p.kind, nfc(p.pattern).trim());
    if (off) continue;
    if (rows.some((r) => r.kind !== "bo-qua" && phraseKey(r.kind, r.pattern) === want && rank(r.scope) > rank(scope))) continue;
    n++;
  }
  return n;
}

export function removeTextRule(lib: Library, id: number): void {
  lib.db.run("DELETE FROM text_rules WHERE id = ?", id);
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
