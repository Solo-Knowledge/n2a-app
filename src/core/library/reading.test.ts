// The hand-edited reading of a chapter (spec 2026-12-28-ban-doc-tts).
import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, expect, test } from "vitest";
import { FakeProvider } from "../providers/fake";
import { type Ctx, makeLibrary, run, textFile } from "./test-helpers";

const RAW = "Chương 1: Khởi đầu\n\nTrời hôm nay rất đẹp.\n\nHắn thở dài:\n\n“Đi thôi.”\n\nMọi người cùng lên đường.\n";
let c: Ctx, id: number, slug: string;
beforeEach(async () => {
  c = await makeLibrary();
  slug = (await c.lib.addStory({ name: "Truyện" })).slug;
  id = (await c.lib.addChapter(slug, { input: await textFile(c.dir, "a.txt", RAW) })).id;
});
afterEach(() => c.cleanup());

const update = async (text: string) => c.lib.updateChapter(id, await textFile(c.dir, "b.txt", text));
const status = async () => c.lib.showChapter(id);
const save = async (speech: string, raw?: string) => c.lib.saveReading(id, { raw, speech, token: (await c.lib.chapterReading(id)).token });
async function sent(): Promise<string[]> {
  const p = new FakeProvider();
  const out: string[] = [];
  const real = p.synthesize.bind(p);
  p.synthesize = (text, ...rest) => (out.push(text), real(text, ...rest));
  await run(c.lib, p);
  return out;
}
const SPLIT = "Chương 1: Khởi đầu.\nTrời hôm nay rất đẹp.\nHắn thở dài.\n“Đi thôi.”\nMọi người cùng lên đường.";

test("an untouched chapter: the reading is the automatic one", async () => {
  const r = await c.lib.chapterReading(id);
  expect(r).toMatchObject({ raw: RAW, edited: false });
  expect(r.mine).toEqual(["Chương 1: Khởi đầu.", "Trời hôm nay rất đẹp.", "Hắn thở dài: “Đi thôi.”", "Mọi người cùng lên đường."]);
  expect(r.base).toEqual(r.mine);
  expect((await status()).speechEdited).toBe(false);
});

test("a hand edit is what gets read; the text file is not touched", async () => {
  await save(SPLIT);
  expect((await sent()).join(" ")).toContain("Hắn thở dài. “Đi thôi.”");
  expect(await readFile(c.lib.textPath(slug, id), "utf8")).toBe(RAW);
  expect(await status()).toMatchObject({ state: "co-audio", speechEdited: true });
});

test("editing the reading makes the audio outdated; dropping the edit makes it fit again", async () => {
  await sent();
  await save(SPLIT);
  expect(await status()).toMatchObject({ state: "lech", reasons: ["noi-dung"] });
  await save((await c.lib.chapterReading(id)).base.join("\n"));
  expect(await status()).toMatchObject({ state: "co-audio", speechEdited: false });
  expect(c.lib.db.get("SELECT COUNT(*) AS n FROM chapter_speech")!.n).toBe(0);
});

test("a later change of the text is normalized and the hand edit elsewhere stays", async () => {
  await save(SPLIT);
  await sent();
  await update(RAW.replace("Trời hôm nay rất đẹp.", "Trời hôm nay rất đẹp.\n\nHắn nói:\n\n“Chờ đã.”"));
  expect((await status()).state).toBe("lech");
  c.lib.createJob({ story: slug, chapters: [id] });
  const text = (await sent()).join(" ");
  expect(text).toContain("Hắn nói: “Chờ đã.”");
  expect(text).toContain("Hắn thở dài. “Đi thôi.”");
});

test("both sides are saved together", async () => {
  const raw = RAW.replace("Mọi người cùng lên đường.", "Mọi người ở lại.");
  await save(SPLIT.replace("Mọi người cùng lên đường.", "Mọi người ở lại."), raw);
  const r = await c.lib.chapterReading(id);
  expect(r.raw).toBe(raw);
  expect(r.base.at(-1)).toBe("Mọi người ở lại.");
  expect(r.edited).toBe(true);
});

test("a stale save is refused and changes nothing", async () => {
  const { token } = await c.lib.chapterReading(id);
  await update(RAW.replace("đẹp", "xấu"));
  await expect(c.lib.saveReading(id, { raw: "Mất.", speech: SPLIT, token })).rejects.toThrow("đã thay đổi");
  expect(await readFile(c.lib.textPath(slug, id), "utf8")).toContain("rất xấu");
  expect((await status()).speechEdited).toBe(false);
});

test("a reading or a text without words is refused", async () => {
  await expect(save("...\n***")).rejects.toThrow("không có chữ nào");
  await expect(save(SPLIT, "  \n***")).rejects.toThrow("không có chữ nào");
  expect(await readFile(c.lib.textPath(slug, id), "utf8")).toBe(RAW);
});

test("deleting the chapter removes its reading", async () => {
  await save(SPLIT);
  await c.lib.deleteChapter(id);
  expect(c.lib.db.get("SELECT COUNT(*) AS n FROM chapter_speech")!.n).toBe(0);
});
