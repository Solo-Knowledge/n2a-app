// An AI proposes story rules for the suspicious phrases found on this machine (spec 2026-12-30-ai-de-xuat-quy-tac).
// The AI answers by number only, so every proposal is a phrase the app really found. What a call answered is saved
// before the next call; nothing becomes a rule until the user picks it. Thrown messages never hold a phrase, a snippet,
// the prompt or the answer: they reach the operation log.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { type ProposalAction, parseProposals, proposalPrompt } from "../ai/proposals";
import { ProviderError } from "../providers/base";
import { type Candidate, CandidateCollector } from "../text/candidates";
import { cleanText } from "../text/paragraphs";
import { applyRules, fitsExact, type RuleSet, type TextRule } from "../text/rules";
import { InputError, ProcessingError } from "./errors";
import type { Library } from "./library";
import type { Row } from "./store";
import { normalizeStoredText } from "./stored-text";
import { checkRule, effectiveRules, insertRule, MAX_RULE_CHARS } from "./text-rules";

export const RUN_MAX = 300, BATCH = 60;
const KNOWN_MAX = 100;
const CUTTABLE = new Set(["rac", "lap"]);

export type Proposal = {
  key: string;
  phrase: string;
  action: "doc" | "sua" | "cat";
  value: string;
  preselect: boolean;
  sure: boolean;
  count: number;
  chapters: number;
  snippets: string[];
};

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const nfc = (s: string) => s.normalize("NFC").trim();
const cancelled = () => new ProcessingError("Đã huỷ.");
const yieldLoop = () => new Promise<void>((r) => setImmediate(r));

/** Reads every chapter that has text. No AI, no write. `items`: at most RUN_MAX not reviewed yet; `remaining`: how many more there are. */
export async function findCandidates(lib: Library, slug: string, o: { signal?: AbortSignal } = {}): Promise<{ items: Candidate[]; remaining: number }> {
  if (o.signal?.aborted) throw cancelled();
  const story = lib.storyRow(slug);
  const collector = new CandidateCollector(effectiveRules(lib, story));
  const chapters = lib.db.all("SELECT id, text_hash FROM chapters WHERE story_id = ? AND fetch_state IS NULL ORDER BY position", story.id);
  for (const ch of chapters) {
    if (o.signal?.aborted || !lib.db.isOpen) throw cancelled();
    try {
      const raw = normalizeStoredText(await readFile(lib.textPath(story.slug as string, ch.id as number), "utf8"));
      // Being written, or changed outside the app: left for a later run.
      if (sha256(raw) === ch.text_hash) collector.add(ch.id as number, cleanText(raw));
    } catch {
      // A missing file does not stop the other chapters.
    }
    await yieldLoop();
  }
  if (o.signal?.aborted || !lib.db.isOpen) throw cancelled();
  const seen = new Set(lib.db.all("SELECT key FROM text_proposals WHERE story_id = ?", story.id).map((r) => r.key as string));
  const fresh = collector.result().filter((c) => !seen.has(c.key));
  return { items: fresh.slice(0, RUN_MAX), remaining: Math.max(0, fresh.length - RUN_MAX) };
}

/** True when the new story rule changes `snippet` under the rules that already apply. */
function changes(snippet: string | undefined, rules: RuleSet, rule: TextRule): boolean {
  if (snippet === undefined) return false;
  return applyRules(snippet, rules) !== applyRules(snippet, { ...rules, story: [...rules.story, rule] });
}

/** A refused plan keeps the rule it would have been when only the effect check failed. */
type Plan = { ok: true; rule: TextRule } | { ok: false; message: string; rule?: TextRule };

/**
 * The story rule an answer becomes: a cut; a mask rule when the phrase is masked, the value fits it letter by letter
 * and restoring it changes the snippet; otherwise a replacement. Refused when it would not pass the usual checks or
 * would change nothing on the phrase's first snippet.
 */
function planRule(rules: RuleSet, phrase: string, action: Exclude<ProposalAction, "giu">, value: string, snippet: string | undefined): Plan {
  const fail = (message: string, rule?: TextRule): Plan => ({ ok: false, message, ...(rule ? { rule } : {}) });
  const noEffect = (rule: TextRule) => fail("Quy tắc này không đổi được chỗ nào.", rule);
  const check = (rule: TextRule): Plan => {
    try {
      const { pattern, replacement } = checkRule({ scope: "truyen", ...rule });
      return { ok: true, rule: { kind: rule.kind, pattern, replacement } };
    } catch (e) {
      if (e instanceof InputError) return fail(e.message);
      throw e;
    }
  };
  if (action === "cat") {
    const p = check({ kind: "cat", pattern: phrase, replacement: "" });
    return !p.ok || changes(snippet, rules, p.rule) ? p : noEffect(p.rule);
  }
  const v = nfc(value);
  if (v === "") return fail("Chữ thay không được để trống.");
  if (v === nfc(phrase)) return fail("Chữ thay giống hệt cụm từ.");
  if (Array.from(v).length > MAX_RULE_CHARS) return fail(`Cụm từ và chữ thay thế dài tối đa ${MAX_RULE_CHARS} ký tự.`);
  if (phrase.includes("*") && fitsExact(phrase, v)) {
    const che = check({ kind: "che", pattern: v, replacement: "" });
    if (che.ok && changes(snippet, rules, che.rule)) return che;
  }
  const p = check({ kind: "thay", pattern: phrase, replacement: v });
  return !p.ok || changes(snippet, rules, p.rule) ? p : noEffect(p.rule);
}

const storyRuleKey = (kind: string, pattern: string) => `${kind}\0${nfc(pattern)}`;
const storyRules = (lib: Library, storyId: number) =>
  lib.db.all("SELECT kind, pattern FROM text_rules WHERE scope = 'truyen' AND scope_key = ? AND kind != 'bo-qua'", String(storyId)).map((r) => ({ kind: r.kind as string, pattern: nfc(r.pattern as string) }));

/** Readings the story already uses or was proposed, newest first, so one name is read one way across calls. */
function knownReadings(lib: Library, storyId: number): { phrase: string; value: string }[] {
  return lib.db
    .all(
      `SELECT phrase, value, t FROM (
         SELECT pattern AS phrase, replacement AS value, created_at AS t, id AS o FROM text_rules WHERE scope = 'truyen' AND scope_key = ? AND kind = 'thay'
         UNION ALL
         SELECT phrase, value, created_at AS t, rowid AS o FROM text_proposals WHERE story_id = ? AND status = 'cho' AND action = 'doc'
       ) ORDER BY t DESC, o DESC LIMIT ?`,
      String(storyId), storyId, KNOWN_MAX,
    )
    .map((r) => ({ phrase: r.phrase as string, value: r.value as string }));
}

/** The story still exists and the library is still open, or the call is treated as cancelled. */
function stillThere(lib: Library, storyId: number): void {
  if (!lib.db.isOpen || !lib.db.get("SELECT 1 AS x FROM stories WHERE id = ?", storyId)) throw cancelled();
}

/** One AI call for up to BATCH items; what it answered is saved before this returns. */
export async function reviewCandidates(lib: Library, slug: string, items: Candidate[], o: { signal?: AbortSignal } = {}): Promise<{ proposed: number; kept: number; unanswered: number }> {
  if (items.length > BATCH) throw new InputError(`Mỗi lượt gọi xét tối đa ${BATCH} cụm.`);
  if (o.signal?.aborted) throw cancelled();
  if (items.length === 0) return { proposed: 0, kept: 0, unanswered: 0 };
  const story = lib.storyRow(slug);
  const storyId = story.id as number;
  const prompt = proposalPrompt({
    name: story.name as string,
    items: items.map((c, i) => ({ n: i + 1, kind: c.kind, phrase: c.phrase, snippets: c.snippets })),
    known: knownReadings(lib, storyId),
  });
  const answer = await lib.completeText(prompt, { signal: o.signal, hideDetail: true });
  if (o.signal?.aborted) throw cancelled();
  stillThere(lib, storyId);
  let answers;
  try {
    answers = parseProposals(answer, items.map((_, i) => i + 1));
  } catch (e) {
    if (e instanceof ProviderError) throw new ProcessingError(e.message);
    throw e;
  }
  // Judged against the rules as they are now, not as they were when the call started.
  const rules = effectiveRules(lib, lib.storyById(storyId));
  const have = new Set(storyRules(lib, storyId).map((r) => storyRuleKey(r.kind, r.pattern)));
  const rows = answers.map((a) => {
    const c = items[a.n - 1]!;
    let action: ProposalAction = a.action;
    if (action === "cat" && !CUTTABLE.has(c.kind)) action = "giu";
    if (action !== "giu") {
      const plan = planRule(rules, c.phrase, action, a.value, c.snippets[0]);
      if (!plan.ok || have.has(storyRuleKey(plan.rule.kind, plan.rule.pattern))) action = "giu";
    }
    const value = action === "doc" || action === "sua" ? nfc(a.value) : "";
    return { c, action, value, sure: a.sure, status: action === "giu" ? "giu" : "cho" };
  });
  const now = lib.now();
  let proposed = 0, kept = 0;
  lib.db.tx(() => {
    stillThere(lib, storyId);
    for (const r of rows) {
      const { changes: n } = lib.db.run(
        `INSERT OR IGNORE INTO text_proposals (story_id, key, phrase, action, value, sure, count, chapters, snippets, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        storyId, r.c.key, r.c.phrase, r.action, r.value, r.sure ? 1 : 0, r.c.count, r.c.chapters, JSON.stringify(r.c.snippets), r.status, now,
      );
      if (n > 0 && r.status === "cho") proposed++;
      else if (n > 0) kept++;
    }
  });
  return { proposed, kept, unanswered: items.length - answers.length };
}

/** A spelling fix of a capitalised word may be a name: never preselected, unless the word is masked or broken. */
const preselectOf = (sure: boolean, action: string, phrase: string) => sure && !(action === "sua" && /(^|\s)\p{Lu}/u.test(phrase) && !/[*�]/u.test(phrase));

/** The rule a pending row would most likely become, without the effect check (enough to see that a story rule has it). */
function roughRule(r: Row): { kind: string; pattern: string } {
  const phrase = r.phrase as string, value = r.value as string;
  if (r.action === "cat") return { kind: "cat", pattern: phrase };
  if (phrase.includes("*") && fitsExact(phrase, value)) return { kind: "che", pattern: value };
  return { kind: "thay", pattern: phrase };
}

export function proposalsView(lib: Library, slug: string): { pending: Proposal[]; kept: number; dismissed: number } {
  const story = lib.storyRow(slug);
  const own = storyRules(lib, story.id as number);
  const byKind = new Set(own.map((r) => storyRuleKey(r.kind, r.pattern)));
  const patterns = new Set(own.map((r) => r.pattern));
  const pending = lib.db
    .all("SELECT * FROM text_proposals WHERE story_id = ? AND status = 'cho' ORDER BY rowid", story.id)
    .filter((r) => {
      const rule = roughRule(r);
      return !patterns.has(nfc(r.phrase as string)) && !byKind.has(storyRuleKey(rule.kind, rule.pattern));
    })
    .map((r) => ({
      key: r.key as string,
      phrase: r.phrase as string,
      action: r.action as Proposal["action"],
      value: r.value as string,
      preselect: preselectOf(r.sure === 1, r.action as string, r.phrase as string),
      sure: r.sure === 1,
      count: r.count as number,
      chapters: r.chapters as number,
      snippets: JSON.parse(r.snippets as string) as string[],
    }));
  const count = (status: string) => lib.db.get("SELECT COUNT(*) AS n FROM text_proposals WHERE story_id = ? AND status = ?", story.id, status)!.n as number;
  return { pending, kept: count("giu"), dismissed: count("bo") };
}

/** All or nothing. A refused item is returned, not thrown: its phrase must not reach the log. */
export function addProposals(lib: Library, slug: string, items: { key: string; value: string }[]): { added: number; failed: { key: string; message: string } | null } {
  const story = lib.storyRow(slug);
  const storyId = story.id as number;
  // Every item is judged against the rules from before this call, so one item never makes another one look useless.
  const rules = effectiveRules(lib, story);
  const own = new Set(storyRules(lib, storyId).map((r) => storyRuleKey(r.kind, r.pattern)));
  const planned: { key: string; rule: TextRule }[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    const key = String(it?.key ?? "");
    if (seen.has(key)) continue;
    seen.add(key);
    const row = lib.db.get("SELECT * FROM text_proposals WHERE story_id = ? AND key = ? AND status = 'cho'", storyId, key);
    if (!row) return { added: 0, failed: { key, message: "Đề xuất này không còn." } };
    const snippets = JSON.parse(row.snippets as string) as string[];
    const plan = planRule(rules, row.phrase as string, row.action as Exclude<ProposalAction, "giu">, String(it.value ?? ""), snippets[0]);
    // A story rule of the same kind and phrase changes nothing more, yet the item is done, not refused.
    if (plan.ok || (plan.rule && own.has(storyRuleKey(plan.rule.kind, plan.rule.pattern)))) planned.push({ key, rule: plan.rule! });
    else return { added: 0, failed: { key, message: plan.message } };
  }
  let added = 0;
  let current = "";
  try {
    lib.db.tx(() => {
      const have = new Set(storyRules(lib, storyId).map((r) => storyRuleKey(r.kind, r.pattern)));
      for (const p of planned) {
        current = p.key;
        const k = storyRuleKey(p.rule.kind, p.rule.pattern);
        // The story has this rule already (maybe from another item of this call): the item is done.
        if (!have.has(k)) {
          insertRule(lib, String(storyId), { scope: "truyen", ...p.rule });
          have.add(k);
          added++;
        }
        lib.db.run("DELETE FROM text_proposals WHERE story_id = ? AND key = ?", storyId, p.key);
      }
    });
  } catch (e) {
    if (e instanceof InputError) return { added: 0, failed: { key: current, message: e.message } };
    throw e;
  }
  return { added, failed: null };
}

/** Not proposed again for this story. */
export function dismissProposals(lib: Library, slug: string, keys: string[]): void {
  const story = lib.storyRow(slug);
  lib.db.tx(() => {
    for (const key of keys) lib.db.run("UPDATE text_proposals SET status = 'bo' WHERE story_id = ? AND key = ? AND status = 'cho'", story.id, String(key));
  });
}

/** Look again from the start (a new model, say): drops what was kept or dismissed, keeps what waits for the user. */
export function resetProposals(lib: Library, slug: string): void {
  const story = lib.storyRow(slug);
  lib.db.run("DELETE FROM text_proposals WHERE story_id = ? AND status IN ('giu', 'bo')", story.id);
}
