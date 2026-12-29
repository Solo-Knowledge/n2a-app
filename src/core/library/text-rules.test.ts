// Cleaning rules, the chapter scan and the audio that matches the reading (spec 2026-12-29-lam-sach-van-ban).
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { FakeProvider } from "../providers/fake";
import { openLibrary } from "./library";
import { applyRules, NO_RULES } from "../text/rules";
import { cleanText } from "../text/paragraphs";
import { autoSpeech } from "../text/speech";
import { type Ctx, makeLibrary, makeV13Library, makeV14Library, run, textFile } from "./test-helpers";
import {
  addSharedRule, addTextRule, cleanView, textConfigView, textImpact, effectiveRules, FILE_SOURCE, fixIssueHere, globalSwitches, inheritedRules, removeTextRule, scanChapter, scanStale,
  setGlobalSwitch, setRuleOff, setStorySwitch, storySwitches,
} from "./text-rules";

const WM = "Đoạn giả số 1. Nguồn: http://truyenfull.vn";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
let c: Ctx, slug: string;
beforeEach(async () => {
  c = await makeLibrary();
  c.lib.setSettings({ autoJob: false });
  slug = (await c.lib.addStory({ name: "Truyện" })).slug;
});
afterEach(() => c.cleanup());

const add = async (body: string) => (await c.lib.addChapter(slug, { input: await textFile(c.dir, `t${Math.random()}.txt`, body) })).id;
const rule = (scope: string, key: string, kind: string, pattern: string, replacement = "") =>
  c.lib.db.run("INSERT INTO text_rules (scope, scope_key, kind, pattern, replacement, created_at) VALUES (?, ?, ?, ?, ?, 1)", scope, key, kind, pattern, replacement);
const storyId = () => c.lib.storyRow(slug).id as string | number;
const state = async (id: number) => c.lib.showChapter(id);
const col = (id: number, name: string) => c.lib.db.get(`SELECT ${name} AS v FROM chapters WHERE id = ?`, id)!.v;
async function sent(): Promise<string[]> {
  const p = new FakeProvider();
  const out: string[] = [];
  const real = p.synthesize.bind(p);
  p.synthesize = (text, ...rest) => (out.push(text), real(text, ...rest));
  await run(c.lib, p);
  return out;
}
const render = async (id: number) => {
  c.lib.createJob({ story: slug, chapters: [id] });
  return sent();
};

test("upgrade: a clean chapter keeps its audio, one with a watermark becomes outdated", async () => {
  const root = join(c.dir, "old");
  const txt = { clean: "Đoạn giả số 1. Trời đẹp.\n", dirty: `${WM}\n` };
  await makeV13Library(root, (db) => {
    const d = db.get("SELECT provider, voice, rate FROM settings WHERE id = 1")!;
    db.run("INSERT INTO stories (slug, name, thumbnail_file, thumbnail_auto, sort_order, created_at) VALUES ('t', 'Truyện', 'thumbnail.png', 1, 1, 500)");
    for (const [i, k] of (["clean", "dirty"] as const).entries()) {
      db.run(
        `INSERT INTO chapters (story_id, position, title, text_hash, created_at, updated_at, audio_file, audio_text_hash, audio_provider, audio_voice, audio_rate, audio_duration, audio_at)
         VALUES (1, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, 1, 1)`,
        i + 1, `Chương ${i + 1}`, sha(txt[k]), `0000${i + 1} - c`, sha(txt[k]), d.provider, d.voice, d.rate,
      );
    }
  });
  for (const [i, k] of (["clean", "dirty"] as const).entries()) {
    await mkdir(join(root, "t", "text"), { recursive: true });
    await writeFile(join(root, "t", "text", `${i + 1}.txt`), txt[k], "utf8");
    await mkdir(join(root, "t", "out"), { recursive: true });
    await writeFile(join(root, "t", "out", `0000${i + 1} - c.mp3`), "x");
  }
  const lib = openLibrary(root);
  try {
    expect(await scanStale(lib)).toBe(1);
    expect(await lib.showChapter(1)).toMatchObject({ state: "co-audio" });
    expect(await lib.showChapter(2)).toMatchObject({ state: "lech", reasons: ["noi-dung"] });
    expect(await scanStale(lib)).toBe(0);
  } finally {
    lib.close();
  }
});

test("what is read has no watermark, the text file keeps it, the audio is in step", async () => {
  const raw = `Chương 1: Khởi đầu\n\n${WM}\n\nĐoạn giả số 2.\n`;
  const id = await add(raw);
  await scanChapter(c.lib, id);
  const said = (await render(id)).join(" ");
  expect(said).not.toContain("truyenfull");
  expect(said).toContain("Đoạn giả số 1.");
  expect(await readFile(c.lib.textPath(slug, id), "utf8")).toBe(raw);
  expect(await state(id)).toMatchObject({ state: "co-audio" });
  const srt = await readFile(join(c.lib.outDir(slug), `${(await state(id)).audioFile}.srt`), "utf8");
  expect(srt).not.toContain("truyenfull");
});

test("a rule that matches one chapter outdates only that one; removing it makes the old audio fit again", async () => {
  const a = await add("Đoạn giả số 1. Mời xem quảng cáo giả\n");
  const b = await add("Đoạn giả số 2. Trời đẹp.\n");
  await render(a);
  await render(b);
  const hash = col(a, "audio_text_hash");
  rule("truyen", String(storyId()), "cat", "quảng cáo giả");
  expect(await scanStale(c.lib)).toBe(1);
  expect(await state(a)).toMatchObject({ state: "lech", reasons: ["noi-dung"] });
  expect(await state(b)).toMatchObject({ state: "co-audio" });
  c.lib.db.run("DELETE FROM text_rules");
  expect(await scanStale(c.lib)).toBe(1);
  expect(col(a, "rules_hash")).toBeNull();
  expect(await state(a)).toMatchObject({ state: "co-audio" });
  expect(col(a, "audio_text_hash")).toBe(hash);
});

test("webnovel.vn stories get no built-in cuts; stories from a file do", async () => {
  const story = c.lib.storyRow(slug);
  expect(effectiveRules(c.lib, story)).toMatchObject({ builtinCuts: true, builtinMasks: true });
  c.lib.db.run("UPDATE stories SET source = 'webnovel-vn' WHERE id = ?", story.id);
  expect(effectiveRules(c.lib, c.lib.storyRow(slug))).toMatchObject({ builtinCuts: false, builtinMasks: true });
  c.lib.db.run("UPDATE stories SET source = 'truyenhh-com' WHERE id = ?", story.id);
  expect(effectiveRules(c.lib, c.lib.storyRow(slug)).builtinCuts).toBe(true);
});

test("a story's cat switch off turns off the built-in and the source's own cuts, not the masks", async () => {
  rule("nguon", FILE_SOURCE, "cat", "quảng cáo giả");
  rule("nguon", FILE_SOURCE, "che", "thở dốc");
  expect(effectiveRules(c.lib, c.lib.storyRow(slug))).toMatchObject({ builtinCuts: true, builtinMasks: true, source: [{ kind: "cat" }, { kind: "che" }] });
  setStorySwitch(c.lib, slug, "cat", false);
  const r = effectiveRules(c.lib, c.lib.storyRow(slug));
  expect(r.builtinCuts).toBe(false);
  expect(r.builtinMasks).toBe(true);
  expect(r.source.map((x) => x.kind)).toEqual(["che"]);
  const id = await add(`${WM}\n`);
  await scanChapter(c.lib, id);
  expect(col(id, "rules_hash")).toBeNull();
});

test("a provider rule applies only while the story uses that provider", async () => {
  rule("provider", "c-aaaaaa", "thay", "Đoạn", "Bài");
  expect(effectiveRules(c.lib, c.lib.storyRow(slug)).provider).toEqual([]);
  c.lib.db.run("UPDATE stories SET provider = 'c-aaaaaa', voice = 'v'");
  expect(effectiveRules(c.lib, c.lib.storyRow(slug)).provider).toEqual([{ kind: "thay", pattern: "Đoạn", replacement: "Bài" }]);
});

test("a rule added while the chapter is being read leaves the new audio outdated", async () => {
  const id = await add("Đoạn giả số 1. Mời xem quảng cáo giả\n");
  await scanChapter(c.lib, id);
  c.lib.createJob({ story: slug, chapters: [id] });
  const p = new FakeProvider();
  const real = p.synthesize.bind(p);
  let first = true;
  p.synthesize = (text, ...rest) => {
    if (first) (first = false, rule("truyen", String(storyId()), "cat", "quảng cáo giả"));
    return real(text, ...rest);
  };
  await run(c.lib, p);
  expect(await state(id)).toMatchObject({ state: "co-audio" });
  await scanStale(c.lib);
  expect(await state(id)).toMatchObject({ state: "lech", reasons: ["noi-dung"] });
});

test("a hand edit in the same paragraph survives adding and removing a rule", async () => {
  const id = await add("Hắn nh*c nh*i mọi người. Trời đẹp.\n");
  const save = async (speech: string) => c.lib.saveReading(id, { speech, token: (await c.lib.chapterReading(id)).token });
  const mine = "Hắn nh*c nh*i mọi người. Nắng đẹp.";
  await save(mine);
  const read = async () => (await c.lib.chapterReading(id)).mine;
  expect(await read()).toEqual([mine]);
  rule("truyen", String(storyId()), "che", "nhắc nhở");
  await scanStale(c.lib);
  expect(await read()).toEqual([mine]);
  expect((await render(id)).join(" ")).toContain("Nắng đẹp");
  c.lib.db.run("DELETE FROM text_rules");
  await scanStale(c.lib);
  expect(await read()).toEqual([mine]);
});

test("issues come from the final reading: fixing it by hand empties the list", async () => {
  const id = await add("Hắn kh* q*a mãi. Trời đẹp.\n");
  await scanChapter(c.lib, id);
  const issues = () => c.lib.db.all("SELECT kind, phrase FROM text_issues WHERE chapter_id = ?", id);
  expect(issues()).toEqual([{ kind: "che", phrase: "kh* q*a" }]);
  await c.lib.saveReading(id, { speech: "Hắn khá qua mãi. Trời đẹp.", token: (await c.lib.chapterReading(id)).token });
  expect(issues()).toEqual([]);
});

test("a chapter whose file no longer matches text_hash is left alone, and still renders", async () => {
  const id = await add("Đoạn giả số 1. Trời đẹp.\n");
  await writeFile(c.lib.textPath(slug, id), "Đoạn giả khác hẳn.\n", "utf8");
  expect(await scanChapter(c.lib, id)).toBe(false);
  expect(col(id, "scan_key")).toBeNull();
  expect((await render(id)).join(" ")).toContain("khác hẳn");
});

test("deleting a story deletes its rules and issues", async () => {
  const id = await add("Hắn kh* q*a mãi.\n");
  await scanChapter(c.lib, id);
  rule("truyen", String(storyId()), "cat", "x");
  rule("nguon", FILE_SOURCE, "cat", "y");
  await c.lib.deleteStory(slug);
  expect(c.lib.db.get("SELECT COUNT(*) AS n FROM text_issues")!.n).toBe(0);
  expect(c.lib.db.all("SELECT scope FROM text_rules")).toEqual([{ scope: "nguon" }]);
});

test("scanStale stops at the signal and the next call goes on", async () => {
  const ids = [await add("Đoạn giả số 1.\n"), await add("Đoạn giả số 2.\n"), await add("Đoạn giả số 3.\n")];
  const ac = new AbortController();
  ac.abort();
  await scanStale(c.lib, { signal: ac.signal });
  expect(ids.filter((i) => col(i, "scan_key") !== null)).toEqual([]);
  await scanStale(c.lib);
  expect(ids.every((i) => col(i, "scan_key") !== null)).toBe(true);
});

test("a chapter that is only not in NFC keeps rules_hash NULL", async () => {
  const id = await add("Đoạn giả số 1. Trời đẹp.\n".normalize("NFD"));
  await scanChapter(c.lib, id);
  expect(col(id, "rules_hash")).toBeNull();
});

// ---- review operations ----
const addRule = (kind: string, pattern: string, replacement = "", scope = "truyen") => addTextRule(c.lib, slug, { scope, kind, pattern, replacement } as any);
const refuses = (f: () => unknown, msg?: string) => expect(f).toThrow(msg ? new RegExp(msg) : /./);

test("cleanView joins the same hidden phrase from two chapters into one group", async () => {
  const a = await add("Hắn nh*c nh*i mọi người.\n");
  const b = await add("Đoạn giả. Nh*c nh*i hoài.\n");
  await scanStale(c.lib);
  const v = cleanView(c.lib, slug);
  expect(v.groups).toHaveLength(1);
  expect(v.groups[0]).toMatchObject({ kind: "che", key: "nh*c nh*i", count: 2 });
  expect(v.groups[0]!.places.map((p) => [p.chapterId, p.position])).toEqual([[a, 1], [b, 2]]);
  expect(c.lib.storyRow(slug).id).toBeDefined();
  expect((await c.lib.showStory(slug)).textIssues).toBe(1);
});

test("staleAudio: content changes count, speed changes and chapters in a job do not", async () => {
  const a = await add("Đoạn giả số 1. Mời xem quảng cáo giả\n");
  const b = await add("Đoạn giả số 2. Trời đẹp.\n");
  await render(a);
  await render(b);
  expect(cleanView(c.lib, slug).staleAudio).toEqual([]);
  await c.lib.setDefaults({ rate: 1.5 });
  expect(cleanView(c.lib, slug).staleAudio).toEqual([]);
  addRule("cat", "quảng cáo giả");
  await scanStale(c.lib);
  expect(cleanView(c.lib, slug).staleAudio).toEqual([a]);
  c.lib.createJob({ story: slug, chapters: [a] });
  expect(cleanView(c.lib, slug).staleAudio).toEqual([]);
});

test("a source rule is stored under the source and outdates a chapter of another story of it", async () => {
  const other = (await c.lib.addStory({ name: "Truyện khác" })).slug;
  const id = (await c.lib.addChapter(other, { input: await textFile(c.dir, "o.txt", "Đoạn giả số 1. Mời xem quảng cáo giả\n") })).id;
  for (const sl of [slug, other]) c.lib.db.run("UPDATE stories SET source = 'truyenhh-com', toc_done = 1 WHERE slug = ?", sl);
  c.lib.createJob({ story: other, chapters: [id] });
  await run(c.lib, new FakeProvider());
  const { id: rid } = addRule("cat", "quảng cáo giả", "", "nguon");
  expect(c.lib.db.get("SELECT scope_key FROM text_rules WHERE id = ?", rid)!.scope_key).toBe("truyenhh-com");
  await scanStale(c.lib);
  expect(await c.lib.showChapter(id)).toMatchObject({ state: "lech", reasons: ["noi-dung"] });
});

test("addTextRule refuses what the engine cannot use", () => {
  refuses(() => addRule("cat", "   "), "trống");
  addRule("thay", "foo", "bar");
  refuses(() => addRule("thay", "  foo ", "baz"), "Quy tắc này đã có.");
  refuses(() => addRule("cat", "x", "", "provider"));
  refuses(() => addRule("bo-qua", "x", "", "nguon"));
  refuses(() => addRule("che", "th* dốc"));
  refuses(() => addRule("che", "123"));
  refuses(() => addRule("thay", "a\nb", "c"));
  refuses(() => addRule("thay", "a", "b\nc"));
  refuses(() => addRule("thay", "a".repeat(201), "b"));
  refuses(() => addRule("thay", "a", "b".repeat(201)));
  expect(() => addRule("thay", "a".repeat(200), "b".repeat(200))).not.toThrow();
});

test("an empty replacement deletes the phrase and the chapter keeps text to read", async () => {
  const id = await add("Đoạn giả số 1. Mời xem quảng cáo giả. Trời đẹp.\n");
  addRule("thay", "quảng cáo giả", "");
  await scanStale(c.lib);
  const said = (await render(id)).join(" ");
  expect(said).not.toContain("quảng cáo giả");
  expect(said).toContain("Trời đẹp");
});

test("fixIssueHere changes that line only, makes a hand edit, and refuses a moved line", async () => {
  const id = await add("Hắn kh* q*a mãi.\n\nHắn kh* q*a nữa.\n");
  await scanStale(c.lib);
  const place = cleanView(c.lib, slug).groups[0]!.places[0]!;
  await fixIssueHere(c.lib, { chapterId: id, line: place.line, phrase: "kh* q*a", replacement: "khá qua" });
  const r = await c.lib.chapterReading(id);
  expect(r.edited).toBe(true);
  expect(r.mine.join("\n")).toContain("Hắn khá qua mãi.");
  expect(r.mine.join("\n")).toContain("Hắn kh* q*a nữa.");
  const hash = col(id, "speech_hash");
  await expect(fixIssueHere(c.lib, { chapterId: id, line: place.line, phrase: "kh* q*a", replacement: "x" })).rejects.toThrow("Chỗ này đã thay đổi, hãy xem lại danh sách.");
  expect(col(id, "speech_hash")).toBe(hash);
});

test("a proposed watermark cut really removes the issue, even with glued lines", async () => {
  const id = await add("Đoạn giả số 1\nĐọc nhanh tại www.abc.xyz\n\nĐoạn giả số 2. Đọc nhanh tại www.abc.xyz\n");
  await scanStale(c.lib);
  const groups = cleanView(c.lib, slug).groups.filter((g) => g.kind === "rac");
  expect(groups.length).toBeGreaterThan(0);
  for (const g of groups) addTextRule(c.lib, slug, { scope: "truyen", kind: "cat", pattern: g.phrase, replacement: "" });
  await scanStale(c.lib);
  expect(cleanView(c.lib, slug).groups.filter((g) => g.kind === "rac")).toEqual([]);
  expect((await c.lib.chapterReading(id)).rules.story.length).toBeGreaterThan(0);
});

test("each place keeps its own phrase, so a fix on place 2 works with a different case", async () => {
  await add("Hắn kh* q*a mãi.\n\nKH* Q*A nữa.\n");
  await scanStale(c.lib);
  const g = cleanView(c.lib, slug).groups[0]!;
  expect(g.places.map((p) => p.phrase)).toEqual(["kh* q*a", "KH* Q*A"]);
});

test("bo-qua hides a group, and removing the rule brings it back after a scan", async () => {
  await add("Hắn kh* q*a mãi.\n");
  await scanStale(c.lib);
  const { id } = addRule("bo-qua", "KH* Q*A");
  await scanStale(c.lib);
  expect(cleanView(c.lib, slug).groups).toEqual([]);
  expect(cleanView(c.lib, slug).story.ignored).toEqual([{ id, key: "kh* q*a" }]);
  removeTextRule(c.lib, id);
  await scanStale(c.lib);
  expect(cleanView(c.lib, slug).groups).toHaveLength(1);
});

test("setStorySwitch is read back by cleanView and effectiveRules", () => {
  setStorySwitch(c.lib, slug, "cat", false);
  expect(cleanView(c.lib, slug).story.switches).toEqual({ cat: false });
  expect(effectiveRules(c.lib, c.lib.storyRow(slug)).builtinCuts).toBe(false);
});

// ---- schema 15: shared rules, switches, inherited rules turned off (spec 2026-12-29-cau-hinh-chung-normalize) ----

const DEFAULT_FILE_RULES = { ...NO_RULES, builtinCuts: true, builtinMasks: true };

test("upgrade 14 -> 15: rules_off becomes the story's switches, the rules stay", async () => {
  const root = join(c.dir, "v14");
  await makeV14Library(root, (db) => {
    for (const [i, off] of ["", "cat", "che", "cat,che"].entries()) {
      db.run("INSERT INTO stories (slug, name, thumbnail_file, thumbnail_auto, sort_order, created_at, rules_off) VALUES (?, ?, 'thumbnail.png', 1, ?, 500, ?)", `t${i}`, `Truyện ${i}`, i, off);
    }
    for (const [scope, key] of [["nguon", "file"], ["truyen", "1"], ["provider", "edge"]]) {
      db.run("INSERT INTO text_rules (scope, scope_key, kind, pattern, replacement, created_at) VALUES (?, ?, 'thay', 'a', 'b', 1)", scope, key);
    }
  });
  const lib = openLibrary(root);
  try {
    expect(["t0", "t1", "t2", "t3"].map((s) => storySwitches(lib.storyRow(s)))).toEqual([{}, { cat: false }, { che: false }, { cat: false, che: false }]);
    expect(lib.db.all("SELECT scope, scope_key FROM text_rules ORDER BY id")).toEqual([
      { scope: "nguon", scope_key: "file" }, { scope: "truyen", scope_key: "1" }, { scope: "provider", scope_key: "edge" },
    ]);
    expect(globalSwitches(lib)).toEqual({ cat: true, che: true, dots: true, colon: true, lines: true });
    expect(effectiveRules(lib, lib.storyRow("t3"))).toMatchObject({ builtinCuts: false, builtinMasks: false });
  } finally {
    lib.close();
  }
});

test("upgrade 14 -> 15 keeps the audio of clean, watermarked and hand-edited chapters", async () => {
  const root = join(c.dir, "v14");
  const txt = ["Đoạn giả số 1.\n\n...\n\nHắn nói:\n\n“Đi.”\n", `${WM}\n`, "Đoạn giả số 3.\n\nHắn nói:\n\n“Đi.”\n"];
  const rh = sha(applyRules(cleanText(txt[1]!), DEFAULT_FILE_RULES));
  const base = autoSpeech(txt[2]!, DEFAULT_FILE_RULES).join("\n");
  const mine = base.replace("Đoạn giả số 3.", "Đoạn giả số ba.");
  const sh = sha(`${base}\0${mine}`);
  const audioHash = [sha(txt[0]!), sha(`${sha(txt[1]!)}\0\0${rh}`), sha(`${sha(txt[2]!)}\0${sh}`)];
  await makeV14Library(root, (db) => {
    const d = db.get("SELECT provider, voice, rate FROM settings WHERE id = 1")!;
    db.run("INSERT INTO stories (slug, name, thumbnail_file, thumbnail_auto, sort_order, created_at) VALUES ('t', 'Truyện', 'thumbnail.png', 1, 1, 500)");
    for (let i = 0; i < 3; i++) {
      db.run(
        `INSERT INTO chapters (story_id, position, title, text_hash, created_at, updated_at, audio_file, audio_text_hash, audio_provider, audio_voice, audio_rate, audio_duration, audio_at, rules_hash, scan_key, speech_hash)
         VALUES (1, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, 1, 1, ?, 'old', ?)`,
        i + 1, `Chương ${i + 1}`, sha(txt[i]!), `0000${i + 1} - c`, audioHash[i]!, d.provider, d.voice, d.rate, i === 1 ? rh : null, i === 2 ? sh : null,
      );
    }
    db.run("INSERT INTO chapter_speech (chapter_id, base, text) VALUES (3, ?, ?)", base, mine);
  });
  await mkdir(join(root, "t", "text"), { recursive: true });
  await mkdir(join(root, "t", "out"), { recursive: true });
  for (let i = 0; i < 3; i++) {
    await writeFile(join(root, "t", "text", `${i + 1}.txt`), txt[i]!, "utf8");
    await writeFile(join(root, "t", "out", `0000${i + 1} - c.mp3`), "x");
  }
  const lib = openLibrary(root);
  try {
    await scanStale(lib);
    for (let i = 1; i <= 3; i++) expect(await lib.showChapter(i)).toMatchObject({ state: "co-audio" });
    expect([1, 2, 3].map((i) => lib.db.get("SELECT rules_hash AS v FROM chapters WHERE id = ?", i)!.v)).toEqual([null, rh, null]);
    expect(await scanStale(lib)).toBe(0);
  } finally {
    lib.close();
  }
});

test("a chung rule acts on stories from a file, from a source, and on stories added later", async () => {
  rule("chung", "", "thay", "%", "phần trăm");
  const web = (await c.lib.addStory({ name: "Truyện web" })).slug;
  c.lib.db.run("UPDATE stories SET source = 'webnovel-vn' WHERE slug = ?", web);
  const later = (await c.lib.addStory({ name: "Truyện sau" })).slug;
  for (const s of [slug, web, later]) {
    expect(effectiveRules(c.lib, c.lib.storyRow(s)).global).toEqual([{ kind: "thay", pattern: "%", replacement: "phần trăm" }]);
  }
});

test("the cat switch: off at chung drops inherited cuts, a story can turn it on again or follow", () => {
  rule("chung", "", "cat", "quảng cáo chung");
  rule("nguon", FILE_SOURCE, "cat", "quảng cáo nguồn");
  rule("truyen", String(storyId()), "cat", "quảng cáo truyện");
  const eff = () => effectiveRules(c.lib, c.lib.storyRow(slug));
  setGlobalSwitch(c.lib, "cat", false);
  expect(globalSwitches(c.lib).cat).toBe(false);
  expect(eff()).toMatchObject({ builtinCuts: false, global: [], source: [], story: [{ pattern: "quảng cáo truyện" }] });
  setStorySwitch(c.lib, slug, "cat", true);
  expect(eff()).toMatchObject({ builtinCuts: true, global: [{ pattern: "quảng cáo chung" }], source: [{ pattern: "quảng cáo nguồn" }] });
  setStorySwitch(c.lib, slug, "cat", null);
  expect(storySwitches(c.lib.storyRow(slug))).toEqual({});
  expect(eff()).toMatchObject({ builtinCuts: false, global: [], source: [] });
});

test("setRuleOff turns a phrase off at every shared level for one story only, and survives the rule being re-added", async () => {
  const other = (await c.lib.addStory({ name: "Truyện khác" })).slug;
  rule("chung", "", "thay", "%", "phần trăm");
  rule("nguon", FILE_SOURCE, "thay", "%", "phân");
  rule("provider", "edge", "thay", "%", "phẩy");
  const pct = (s: string) => {
    const r = effectiveRules(c.lib, c.lib.storyRow(s));
    return [...r.global, ...r.source, ...r.provider].filter((x) => x.pattern === "%").length;
  };
  setRuleOff(c.lib, slug, { kind: "thay", pattern: "%", off: true });
  expect(pct(slug)).toBe(0);
  expect(pct(other)).toBe(3);
  c.lib.db.run("DELETE FROM text_rules WHERE scope = 'chung'");
  rule("chung", "", "thay", "%", "phần trăm");
  expect(pct(slug)).toBe(0);
  setRuleOff(c.lib, slug, { kind: "thay", pattern: "%", off: false });
  expect(pct(slug)).toBe(3);
});

test("inheritedRules: the most specific shared level only, nothing the story replaces, nothing turned off", async () => {
  rule("chung", "", "thay", "%", "phần trăm");
  rule("nguon", FILE_SOURCE, "thay", "%", "phân");
  rule("chung", "", "thay", "km", "ki lô mét");
  rule("chung", "", "cat", "quảng cáo");
  const got = () => inheritedRules(c.lib, c.lib.storyRow(slug)).map((r) => [r.scope, r.kind, r.pattern, r.replacement]);
  expect(got()).toEqual([["chung", "thay", "km", "ki lô mét"], ["chung", "cat", "quảng cáo", ""], ["nguon", "thay", "%", "phân"]]);
  setRuleOff(c.lib, slug, { kind: "thay", pattern: "%", off: true });
  expect(got()).toEqual([["chung", "thay", "km", "ki lô mét"], ["chung", "cat", "quảng cáo", ""]]);
  rule("truyen", String(storyId()), "thay", "km", "cây số");
  setStorySwitch(c.lib, slug, "cat", false);
  expect(got()).toEqual([]);
  await c.lib.deleteStory(slug);
  expect(c.lib.db.get("SELECT COUNT(*) AS n FROM text_rules_off")!.n).toBe(0);
});

test("dots off at chung outdates only chapters with a '...' line, and on again they fit", async () => {
  const a = await add("Đoạn giả số 1.\n\n...\n\nĐoạn giả số 2.\n");
  const b = await add("Đoạn giả số 3. Trời đẹp.\n");
  await render(a);
  await render(b);
  setGlobalSwitch(c.lib, "dots", false);
  await scanStale(c.lib);
  expect(await state(a)).toMatchObject({ state: "lech", reasons: ["noi-dung"] });
  expect(await state(b)).toMatchObject({ state: "co-audio" });
  setGlobalSwitch(c.lib, "dots", true);
  await scanStale(c.lib);
  expect(await state(a)).toMatchObject({ state: "co-audio" });
});

test("a story that sets dots on itself does not move when chung turns dots off", async () => {
  const a = await add("Đoạn giả số 1.\n\n...\n\nĐoạn giả số 2.\n");
  setStorySwitch(c.lib, slug, "dots", true);
  await render(a);
  setGlobalSwitch(c.lib, "dots", false);
  await scanStale(c.lib);
  expect(await state(a)).toMatchObject({ state: "co-audio" });
  expect(effectiveRules(c.lib, c.lib.storyRow(slug)).reading.dots).toBe(true);
});

test("colon off does not outdate a chapter whose hand edit covers the joined line", async () => {
  const id = await add("Đoạn giả số 1.\n\nHắn nói:\n\n“Đi.”\n");
  const r = await c.lib.chapterReading(id);
  const line = r.mine.findIndex((l) => l.includes("Hắn nói:"));
  expect(r.mine[line]).toContain("“Đi.”");
  const mine = [...r.mine];
  mine[line] = "Hắn nói: “Đi nào.”";
  await c.lib.saveReading(id, { speech: mine.join("\n"), token: r.token });
  await render(id);
  const before = col(id, "rules_hash");
  setGlobalSwitch(c.lib, "colon", false);
  await scanStale(c.lib);
  expect(col(id, "rules_hash")).toBe(before);
  expect(await state(id)).toMatchObject({ state: "co-audio" });
});

test("what the worker sends matches chapterReading for every reading switch", async () => {
  const body = "Đoạn giả số 1\nvẫn tiếp tục câu.\n\n...\n\nHắn nói:\n\n“Đi.”\n";
  const squash = (s: string) => s.replace(/\s+/gu, "");
  for (let k = 0; k < 8; k++) {
    const sw = { dots: !!(k & 1), colon: !!(k & 2), lines: !!(k & 4) };
    for (const [id, on] of Object.entries(sw)) setGlobalSwitch(c.lib, id as "dots", on);
    const id = await add(body.replace("1", String(k + 1)));
    const reading = (await c.lib.chapterReading(id)).mine.filter((l) => /[\p{L}\p{N}]/u.test(l));
    expect(squash((await render(id)).join(""))).toBe(squash(reading.join("")));
  }
});

test("a chapter whose text file is gone does not stop the scan of the others", async () => {
  const gone = await add("Đoạn giả số 1.\n");
  const kept = await add("Đoạn giả số 2.\n");
  await scanStale(c.lib);
  await rm(c.lib.textPath(slug, gone));
  const key = col(kept, "scan_key");
  setGlobalSwitch(c.lib, "dots", false);
  await expect(scanStale(c.lib)).resolves.toBeTypeOf("number");
  expect(col(kept, "scan_key")).not.toBe(key);
});

// ---- shared levels seen from Settings (task 4) ----
const KNOWN = { sources: [{ key: "webnovel-vn", name: "Webnovel" }], providers: [{ key: "edge", name: "Edge" }, { key: "c-aaaaaa", name: "Cổng A" }] };

test("textConfigView lists the levels in order, orphan levels included and removable", async () => {
  rule("provider", "c-gone", "thay", "a", "b");
  rule("nguon", "old-src", "thay", "c", "d");
  const v = textConfigView(c.lib, KNOWN);
  expect(v.groups.map((g) => `${g.scope}:${g.key}`)).toEqual(["chung:", "nguon:webnovel-vn", "nguon:file", "nguon:old-src", "provider:edge", "provider:c-aaaaaa", "provider:c-gone"]);
  expect(v.groups[0]!.name).toBe("Chung");
  expect(v.groups[2]!.name).toBe("Tệp văn bản");
  const gone = v.groups.find((g) => g.key === "c-gone")!;
  expect(gone).toMatchObject({ name: "c-gone", stories: 0 });
  removeTextRule(c.lib, gone.rules[0]!.id);
  expect(textConfigView(c.lib, KNOWN).groups.some((g) => g.key === "c-gone")).toBe(false);
  expect(v.groups.find((g) => g.key === "edge")!.stories).toBe(1);
});

test("addSharedRule shares the checks of addTextRule", () => {
  const base = { scope: "chung" as const, key: "zzz", kind: "thay" as const, pattern: "%", replacement: "phần trăm" };
  expect(() => addSharedRule(c.lib, { ...base, scope: "provider", key: "edge", kind: "cat" })).toThrow(/giọng đọc/);
  expect(() => addSharedRule(c.lib, { ...base, pattern: "  " })).toThrow(/trống/);
  const { id } = addSharedRule(c.lib, base);
  expect(c.lib.db.get("SELECT scope_key AS k FROM text_rules WHERE id = ?", id)!.k).toBe("");
  expect(() => addSharedRule(c.lib, base)).toThrow("Quy tắc này đã có.");
  expect(() => addSharedRule(c.lib, { ...base, kind: "cat" })).not.toThrow();
  expect(() => addTextRule(c.lib, slug, { scope: "chung", kind: "bo-qua", pattern: "q", replacement: "" })).toThrow(/một truyện/);
});

test("textImpact counts the stories a change reaches", async () => {
  const s2 = (await c.lib.addStory({ name: "Hai" })).slug;
  const s3 = (await c.lib.addStory({ name: "Ba" })).slug;
  addTextRule(c.lib, slug, { scope: "truyen", kind: "thay", pattern: "%", replacement: "phân" });
  setRuleOff(c.lib, s2, { kind: "thay", pattern: "%", off: true });
  void s3;
  expect(textImpact(c.lib, { scope: "chung", key: "", kind: "thay", pattern: "%" })).toBe(1);
  setStorySwitch(c.lib, slug, "dots", false);
  setStorySwitch(c.lib, s2, "dots", true);
  expect(textImpact(c.lib, { switch: "dots" })).toBe(1);
  expect(textImpact(c.lib, { scope: "provider", key: "edge", kind: "thay", pattern: "q" })).toBe(3);
  expect(textImpact(c.lib, { scope: "provider", key: "c-other", kind: "thay", pattern: "q" })).toBe(0);
  expect(textImpact(c.lib, { scope: "nguon", key: FILE_SOURCE, kind: "cat", pattern: "q" })).toBe(3);
  setGlobalSwitch(c.lib, "cat", false);
  expect(textImpact(c.lib, { scope: "chung", key: "", kind: "cat", pattern: "q" })).toBe(0);
});

test("cleanView gives inherited rules with their level name and the turned-off phrases, even when the rule is gone", () => {
  rule("chung", "", "thay", "%", "phần trăm");
  rule("nguon", FILE_SOURCE, "cat", "quảng cáo");
  setRuleOff(c.lib, slug, { kind: "cat", pattern: "quảng cáo", off: true });
  c.lib.db.run("DELETE FROM text_rules WHERE scope = 'nguon'");
  setRuleOff(c.lib, slug, { kind: "thay", pattern: "%", off: true });
  setRuleOff(c.lib, slug, { kind: "thay", pattern: "%", off: false });
  const v = cleanView(c.lib, slug);
  expect(v.story.inherited).toMatchObject([{ scope: "chung", levelName: "Chung", pattern: "%" }]);
  expect(v.story.off).toEqual([{ kind: "cat", pattern: "quảng cáo" }]);
  expect(v.globalSwitches.dots).toBe(true);
  expect(v.source.key).toBe(FILE_SOURCE);
  expect(v.builtinMasks.length).toBeGreaterThan(0);
});
