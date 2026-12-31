// AI proposes rules for one story: scan, save after each call, add what the user picked (spec 2026-12-30-ai-de-xuat-quy-tac).
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { FakeTextProvider } from "../ai/fake";
import { PermanentProviderError } from "../providers/base";
import { HttpStatusError } from "../providers/http";
import { openLibrary } from "./library";
import { SCHEMA_VERSION } from "./store";
import { type Ctx, makeLibrary, makeV15Library, textFile } from "./test-helpers";
import { cleanView, scanChapter, scanStale } from "./text-rules";
import { addProposals, BATCH, dismissProposals, findCandidates, proposalsView, resetProposals, reviewCandidates, RUN_MAX } from "./rule-proposals";

type A = { y: string; v?: string; chac?: boolean };
/** A reply that answers the phrases of `m` (by phrase) and leaves the others out. */
const by = (m: Record<string, A>) => (prompt: string) =>
  JSON.stringify({
    items: prompt
      .split("\n")
      .filter((l) => l.startsWith('{"n":'))
      .map((l) => JSON.parse(l) as { n: number; cum: string })
      .filter((i) => m[i.cum])
      .map((i) => ({ n: i.n, y: m[i.cum]!.y, v: m[i.cum]!.v ?? "", chac: m[i.cum]!.chac ?? true })),
  });
/** Every phrase kept as it is. */
const keepAll = (prompt: string) =>
  JSON.stringify({ items: prompt.split("\n").filter((l) => l.startsWith('{"n":')).map((l) => ({ n: (JSON.parse(l) as { n: number }).n, y: "giu", v: "" })) });

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
let c: Ctx, slug: string, reply: (p: string) => string, fail: Error[], calls: number;
beforeEach(async () => {
  reply = keepAll;
  fail = [];
  calls = 0;
  c = await makeLibrary({ textProvider: () => new FakeTextProvider({ reply: (p) => (calls++, reply(p)), fail }), aiBackoffMs: 0 });
  c.lib.setSettings({ autoJob: false });
  slug = (await c.lib.addStory({ name: "Truyện" })).slug;
});
afterEach(() => c.cleanup());

const add = async (body: string) => (await c.lib.addChapter(slug, { input: await textFile(c.dir, `t${Math.random()}.txt`, body) })).id;
const rows = () => c.lib.db.all("SELECT key, action, value, status FROM text_proposals ORDER BY key");
const findAll = async () => (await findCandidates(c.lib, slug)).items;
const review = async () => reviewCandidates(c.lib, slug, await findAll());

test("upgrade 15 -> 16: rules and audio stay, no proposals", async () => {
  const root = join(c.dir, "v15");
  const txt = "Đoạn giả số 1. Trời đẹp.\n";
  await makeV15Library(root, (db) => {
    const d = db.get("SELECT provider, voice, rate FROM settings WHERE id = 1")!;
    db.run("INSERT INTO stories (slug, name, thumbnail_file, thumbnail_auto, sort_order, created_at) VALUES ('t', 'Truyện', 'thumbnail.png', 1, 1, 500)");
    db.run("INSERT INTO text_rules (scope, scope_key, kind, pattern, replacement, created_at) VALUES ('truyen', '1', 'thay', 'Zorvax', 'Do-vác', 1)");
    db.run(
      `INSERT INTO chapters (story_id, position, title, text_hash, created_at, updated_at, audio_file, audio_text_hash, audio_provider, audio_voice, audio_rate, audio_duration, audio_at)
       VALUES (1, 1, 'Chương 1', ?, 1, 1, '00001 - c', ?, ?, ?, ?, 1, 1)`,
      sha(txt), sha(txt), d.provider, d.voice, d.rate,
    );
  });
  await mkdir(join(root, "t", "text"), { recursive: true });
  await writeFile(join(root, "t", "text", "1.txt"), txt, "utf8");
  await mkdir(join(root, "t", "out"), { recursive: true });
  await writeFile(join(root, "t", "out", "00001 - c.mp3"), "x");
  const lib = openLibrary(root);
  try {
    expect(Number(lib.db.get("PRAGMA user_version")!.user_version)).toBe(SCHEMA_VERSION);
    expect(lib.db.all("SELECT scope, scope_key, kind, pattern, replacement FROM text_rules")).toEqual([
      { scope: "truyen", scope_key: "1", kind: "thay", pattern: "Zorvax", replacement: "Do-vác" },
    ]);
    await scanStale(lib);
    expect(await lib.showChapter(1)).toMatchObject({ state: "co-audio" });
    expect(lib.db.all("SELECT * FROM text_proposals")).toEqual([]);
  } finally {
    lib.close();
  }
});

test("find: chapters without text, with no file or a changed file are skipped, the others gather", async () => {
  await add("Arthur đi.");
  const two = await add("Merlin đi.");
  const three = await add("Gawain đi.");
  const four = await add("Lancelot đi.");
  c.lib.db.run("UPDATE chapters SET fetch_state = 'cho' WHERE id = ?", two);
  await rm(c.lib.textPath(slug, three));
  await writeFile(c.lib.textPath(slug, four), "Percival đi.", "utf8");
  const r = await findCandidates(c.lib, slug);
  expect(r.items.map((i) => i.phrase)).toEqual(["Arthur"]);
  expect(r.remaining).toBe(0);
});

test("find: text an existing thay rule wrote, or the phrase it took, is not collected", async () => {
  c.lib.db.run("INSERT INTO text_rules (scope, scope_key, kind, pattern, replacement, created_at) VALUES ('truyen', ?, 'thay', 'Merlin', 'Zorvax Quell', 1)", String(c.lib.storyRow(slug).id));
  await add("Merlin gặp Arthur.");
  expect((await findAll()).map((i) => i.phrase)).toEqual(["Arthur"]);
});

test("find: at most RUN_MAX, the rest is counted", async () => {
  const L = "abcdefghijklmnopqrstuvwxyz";
  const words = Array.from({ length: RUN_MAX + 1 }, (_, i) => `zq${L[Math.floor(i / 26)]}${L[i % 26]}`);
  await add(words.map((w) => `Hắn thấy ${w}.`).join("\n"));
  const r = await findCandidates(c.lib, slug);
  expect(r.items.length).toBe(300);
  expect(r.remaining).toBe(1);
});

test("find: a cancelled scan is 'Đã huỷ.'", async () => {
  await add("Arthur đi.");
  const ac = new AbortController();
  ac.abort();
  await expect(findCandidates(c.lib, slug, { signal: ac.signal })).rejects.toThrow("Đã huỷ.");
});

test("review: a sure reading is proposed and preselected, and not found again", async () => {
  await add("Arthur đi.");
  reply = by({ Arthur: { y: "doc", v: "A-thơ" } });
  expect(await review()).toEqual({ proposed: 1, kept: 0, unanswered: 0 });
  expect(proposalsView(c.lib, slug).pending[0]).toMatchObject({ phrase: "Arthur", action: "doc", value: "A-thơ", preselect: true, sure: true, count: 1, chapters: 1 });
  expect(await findAll()).toEqual([]);
});

test("review: a spelling fix of a capitalised word is not preselected, of a lowercase one it is", async () => {
  await add("Arthur đựơc đi.");
  reply = by({ Arthur: { y: "sua", v: "Artur" }, đựơc: { y: "sua", v: "được" } });
  await review();
  const p = proposalsView(c.lib, slug).pending;
  expect(p.find((x) => x.phrase === "Arthur")).toMatchObject({ action: "sua", preselect: false });
  expect(p.find((x) => x.phrase === "đựơc")).toMatchObject({ action: "sua", value: "được", preselect: true });
});

test("review: answers that cannot be used are kept as 'giu', unanswered ones are not saved", async () => {
  await add("Arthur gặp Merlin, Gawain và Lancelot.");
  reply = by({ Arthur: { y: "cat" }, Merlin: { y: "doc", v: "Merlin" }, Gawain: { y: "doc", v: "x".repeat(201) } });
  expect(await review()).toEqual({ proposed: 0, kept: 3, unanswered: 1 });
  expect(proposalsView(c.lib, slug)).toMatchObject({ pending: [], kept: 3, dismissed: 0 });
  expect((await findAll()).map((i) => i.phrase)).toEqual(["Lancelot"]);
});

test("review: a reply that is not the format is an error and writes nothing", async () => {
  await add("Arthur đi.");
  reply = () => "không phải JSON";
  await expect(review()).rejects.toThrow("AI trả lời không đúng định dạng");
  expect(rows()).toEqual([]);
});

test("review: more than BATCH items at once is refused", async () => {
  const items = Array.from({ length: BATCH + 1 }, (_, i) => ({ kind: "la" as const, key: `k${i}`, phrase: `k${i}`, count: 1, chapters: 1, snippets: [] }));
  await expect(reviewCandidates(c.lib, slug, items)).rejects.toThrow();
  expect(calls).toBe(0);
});

test("two batches, the second call fails: the first batch is saved, only the second is found again", async () => {
  const L = "abcdefghijklmnopqrstuvwxyz";
  await add(Array.from({ length: BATCH + 5 }, (_, i) => `Hắn thấy zq${L[Math.floor(i / 26)]}${L[i % 26]}.`).join("\n"));
  const items = await findAll();
  await reviewCandidates(c.lib, slug, items.slice(0, BATCH));
  fail.push(new PermanentProviderError("Lỗi giả."));
  await expect(reviewCandidates(c.lib, slug, items.slice(BATCH))).rejects.toThrow("AI báo lỗi khi xử lý lượt này.");
  expect(rows().length).toBe(BATCH);
  expect((await findAll()).map((i) => i.key).sort()).toEqual(items.slice(BATCH).map((i) => i.key).sort());
});

test("aborted during the call: 'Đã huỷ.', nothing written", async () => {
  await add("Arthur đi.");
  const ac = new AbortController();
  const items = await findAll();
  reply = (p) => (ac.abort(), by({ Arthur: { y: "doc", v: "A-thơ" } })(p));
  await expect(reviewCandidates(c.lib, slug, items, { signal: ac.signal })).rejects.toThrow("Đã huỷ.");
  expect(rows()).toEqual([]);
});

test("the story is removed during the call: 'Đã huỷ.', nothing written", async () => {
  await add("Arthur đi.");
  const items = await findAll();
  reply = (p) => (void c.lib.deleteStory(slug), keepAll(p));
  await expect(reviewCandidates(c.lib, slug, items)).rejects.toThrow("Đã huỷ.");
  expect(rows()).toEqual([]);
});

test("the library is closed during the second call: 'Đã huỷ.', the first batch is still there", async () => {
  await add("Arthur gặp Merlin.");
  const items = await findAll();
  await reviewCandidates(c.lib, slug, items.slice(0, 1));
  reply = (p) => (c.lib.close(), keepAll(p));
  await expect(reviewCandidates(c.lib, slug, items.slice(1))).rejects.toThrow("Đã huỷ.");
  const lib = openLibrary(c.lib.root);
  try {
    expect(lib.db.all("SELECT key FROM text_proposals")).toEqual([{ key: items[0]!.key }]);
  } finally {
    lib.close();
  }
});

test("later calls are told the readings proposed earlier", async () => {
  await add("Arthur gặp Merlin.");
  const items = await findAll();
  reply = by({ Arthur: { y: "doc", v: "A-thơ" } });
  await reviewCandidates(c.lib, slug, items.slice(0, 1));
  let prompt = "";
  reply = (p) => ((prompt = p), keepAll(p));
  await reviewCandidates(c.lib, slug, items.slice(1));
  expect(prompt).toContain(JSON.stringify({ cum: "Arthur", doc: "A-thơ" }));
});

test("add: an edited reading becomes a story rule, the reading changes, the text file does not", async () => {
  const id = await add("Arthur đi.");
  const before = await readFile(c.lib.textPath(slug, id));
  reply = by({ Arthur: { y: "doc", v: "A-thơ" } });
  await review();
  const key = proposalsView(c.lib, slug).pending[0]!.key;
  expect(addProposals(c.lib, slug, [{ key, value: "Ác-thơ" }])).toEqual({ added: 1, failed: null });
  expect(cleanView(c.lib, slug).story.rules).toEqual([expect.objectContaining({ kind: "thay", pattern: "Arthur", replacement: "Ác-thơ" })]);
  expect(proposalsView(c.lib, slug).pending).toEqual([]);
  await scanChapter(c.lib, id);
  const r = await c.lib.chapterReading(id);
  expect(r.mine.join("\n")).toContain("Ác-thơ");
  expect(await readFile(c.lib.textPath(slug, id))).toEqual(before);
});

test("add: two masked phrases that give the same true phrase make one mask rule", async () => {
  await add("Lòng nh*c nh*i.\n\nVẫn nh** nh*i.");
  reply = by({ "nh*c nh*i": { y: "sua", v: "nhức nhối" }, "nh** nh*i": { y: "sua", v: "nhức nhối" } });
  await review();
  const pending = proposalsView(c.lib, slug).pending;
  expect(pending.length).toBe(2);
  expect(pending.every((p) => p.preselect)).toBe(true);
  expect(addProposals(c.lib, slug, pending.map((p) => ({ key: p.key, value: p.value })))).toEqual({ added: 1, failed: null });
  expect(cleanView(c.lib, slug).story.rules.map((r) => [r.kind, r.pattern])).toEqual([["che", "nhức nhối"]]);
  expect(proposalsView(c.lib, slug).pending).toEqual([]);
});

test("add: one bad item adds nothing and names that item", async () => {
  await add("Arthur gặp Merlin.");
  reply = by({ Arthur: { y: "doc", v: "A-thơ" }, Merlin: { y: "doc", v: "Mơ-lin" } });
  await review();
  const [a, m] = ["Arthur", "Merlin"].map((ph) => proposalsView(c.lib, slug).pending.find((p) => p.phrase === ph)!);
  const r = addProposals(c.lib, slug, [{ key: a!.key, value: "A-thơ" }, { key: m!.key, value: "" }]);
  expect(r.added).toBe(0);
  expect(r.failed?.key).toBe(m!.key);
  expect(r.failed?.message).not.toContain("Merlin");
  expect(cleanView(c.lib, slug).story.rules).toEqual([]);
  expect(proposalsView(c.lib, slug).pending.length).toBe(2);
});

test("add: an unknown key is 'Đề xuất này không còn.'", () => {
  expect(addProposals(c.lib, slug, [{ key: "không có", value: "x" }])).toEqual({ added: 0, failed: { key: "không có", message: "Đề xuất này không còn." } });
});

test("add: a rule that changes nothing any more is refused", async () => {
  await add("Arthur đi.");
  reply = by({ Arthur: { y: "doc", v: "A-thơ" } });
  await review();
  const key = proposalsView(c.lib, slug).pending[0]!.key;
  // A shared rule took the phrase meanwhile (a story rule would hide the proposal instead).
  c.lib.db.run("INSERT INTO text_rules (scope, scope_key, kind, pattern, replacement, created_at) VALUES ('chung', '', 'cat', 'Arthur đi', '', 1)");
  const r = addProposals(c.lib, slug, [{ key, value: "A-thơ" }]);
  expect(r.added).toBe(0);
  expect(r.failed?.key).toBe(key);
});

test("view: a story rule for the same phrase added by hand hides the proposal", async () => {
  await add("Arthur đi.");
  reply = by({ Arthur: { y: "doc", v: "A-thơ" } });
  await review();
  c.lib.db.run("INSERT INTO text_rules (scope, scope_key, kind, pattern, replacement, created_at) VALUES ('truyen', ?, 'thay', 'Arthur', 'Át', 1)", String(c.lib.storyRow(slug).id));
  expect(proposalsView(c.lib, slug).pending).toEqual([]);
});

test("dismiss, then start over: dismissed and kept ones come back, pending ones stay", async () => {
  await add("Arthur gặp Merlin và Gawain.");
  reply = by({ Arthur: { y: "doc", v: "A-thơ" }, Merlin: { y: "doc", v: "Mơ-lin" }, Gawain: { y: "giu" } });
  await review();
  const merlin = proposalsView(c.lib, slug).pending.find((p) => p.phrase === "Merlin")!;
  dismissProposals(c.lib, slug, [merlin.key]);
  expect(proposalsView(c.lib, slug)).toMatchObject({ kept: 1, dismissed: 1 });
  expect(proposalsView(c.lib, slug).pending.map((p) => p.phrase)).toEqual(["Arthur"]);
  expect(await findAll()).toEqual([]);
  resetProposals(c.lib, slug);
  expect((await findAll()).map((i) => i.phrase).sort()).toEqual(["Gawain", "Merlin"]);
  expect(proposalsView(c.lib, slug)).toMatchObject({ kept: 0, dismissed: 0, pending: [expect.objectContaining({ phrase: "Arthur" })] });
});

test("removing the story removes its proposals", async () => {
  await add("Arthur đi.");
  reply = by({ Arthur: { y: "doc", v: "A-thơ" } });
  await review();
  expect(rows().length).toBe(1);
  await c.lib.deleteStory(slug);
  expect(rows()).toEqual([]);
});

test("add: the story already has the same rule: done, not refused", async () => {
  await add("Arthur đi.");
  reply = by({ Arthur: { y: "doc", v: "A-thơ" } });
  await review();
  const key = proposalsView(c.lib, slug).pending[0]!.key;
  c.lib.db.run("INSERT INTO text_rules (scope, scope_key, kind, pattern, replacement, created_at) VALUES ('truyen', ?, 'thay', 'Arthur', 'Át', 1)", String(c.lib.storyRow(slug).id));
  expect(addProposals(c.lib, slug, [{ key, value: "A-thơ" }])).toEqual({ added: 0, failed: null });
  expect(rows()).toEqual([]);
  expect(cleanView(c.lib, slug).story.rules.map((r) => r.replacement)).toEqual(["Át"]);
});

test("a provider error never carries the phrases into the thrown message", async () => {
  await add("Arthur đi.");
  const items = await findAll();
  fail.push(new PermanentProviderError('HTTP 400: {"error":"bad prompt ... Arthur đi ..."}'));
  const e = await reviewCandidates(c.lib, slug, items).catch((x: Error) => x);
  expect(e).toBeInstanceOf(Error);
  expect((e as Error).message).not.toContain("Arthur");
  expect((e as Error).message).toContain("AI báo lỗi");
  fail.push(new HttpStatusError("Arthur", 400));
  expect(((await reviewCandidates(c.lib, slug, items).catch((x: Error) => x)) as Error).message).toBe("AI báo lỗi khi xử lý lượt này (HTTP 400).");
  fail.push(new Error("Arthur"));
  expect(((await reviewCandidates(c.lib, slug, items).catch((x: Error) => x)) as Error).message).not.toContain("Arthur");
  expect(rows()).toEqual([]);
});
