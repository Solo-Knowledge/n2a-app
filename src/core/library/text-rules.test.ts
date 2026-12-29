// Cleaning rules, the chapter scan and the audio that matches the reading (spec 2026-12-29-lam-sach-van-ban).
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { FakeProvider } from "../providers/fake";
import { openLibrary } from "./library";
import { type Ctx, makeLibrary, makeV13Library, run, textFile } from "./test-helpers";
import { effectiveRules, FILE_SOURCE, scanChapter, scanStale } from "./text-rules";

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

test("rules_off = 'cat' turns off the built-in and the source's own cuts, not the masks", async () => {
  rule("nguon", FILE_SOURCE, "cat", "quảng cáo giả");
  rule("nguon", FILE_SOURCE, "che", "thở dốc");
  expect(effectiveRules(c.lib, c.lib.storyRow(slug))).toMatchObject({ builtinCuts: true, builtinMasks: true, source: [{ kind: "cat" }, { kind: "che" }] });
  c.lib.db.run("UPDATE stories SET rules_off = 'cat'");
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
