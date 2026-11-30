import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { chapterText, type Ctx, makeLibrary, run, textFile } from "./test-helpers";

let c: Ctx;
beforeEach(async () => {
  c = await makeLibrary();
});
afterEach(() => c.cleanup());

/** A story of `n` chapters; `with` lists the 1-based chapters that get a video. */
async function setup(n: number, withVideo: number[]) {
  c.lib.setSettings({ autoJob: false });
  const s = await c.lib.addStory({ name: "Truyện nghe" });
  const ids: number[] = [];
  for (let i = 1; i <= n; i++) ids.push((await c.lib.addChapter(s.slug, { input: await textFile(c.dir, `c${i}.txt`, chapterText(i)) })).id);
  c.lib.createJob({ story: s.slug, chapters: withVideo.map((i) => ids[i - 1]!) });
  await run(c.lib);
  return { s, ids };
}

describe("listening position", () => {
  test("next / previous skip chapters without video; positions are per story", async () => {
    const { s, ids } = await setup(4, [1, 3]);
    expect(c.lib.adjacentChapter(ids[0]!, "next")).toEqual({ chapterId: ids[2], seconds: 0 });
    expect(c.lib.adjacentChapter(ids[2]!, "next")).toBeNull();
    expect(c.lib.adjacentChapter(ids[2]!, "prev", 1)).toEqual({ chapterId: ids[0], seconds: 0 });
    expect(c.lib.adjacentChapter(ids[2]!, "prev", 10)).toEqual({ chapterId: ids[2], seconds: 0 });

    const other = await c.lib.addStory({ name: "Truyện khác" });
    const oc = await c.lib.addChapter(other.slug, { input: await textFile(c.dir, "o.txt", chapterText(1)) });
    expect(c.lib.savePosition(ids[0]!, 0.5)).toBe(true);
    expect(c.lib.savePosition(oc.id, 7)).toBe(true);
    expect(c.lib.resumeFor(s.slug)).toMatchObject({ chapterId: ids[0], seconds: 0 });
    const d = c.lib.playInfo(ids[0]!).durationS!;
    c.lib.savePosition(ids[0]!, d - 1); // near the end: on to the next chapter with a video
    expect(c.lib.resumeFor(s.slug)).toMatchObject({ chapterId: ids[2], seconds: 0 });
    c.lib.savePosition(ids[2]!, d); // nothing after the last chapter
    expect(c.lib.resumeFor(s.slug)).toBeNull();
    expect(() => c.lib.resumeFor("khong-co")).toThrow();
  });

  test("a rebuilt or reordered chapter keeps its position", async () => {
    const { s, ids } = await setup(3, [1, 2, 3]);
    c.lib.savePosition(ids[1]!, 2);
    await c.lib.moveChapter(ids[1]!, 1);
    expect(c.lib.resumeFor(s.slug)).toMatchObject({ chapterId: ids[1], seconds: 0 });
    c.lib.savePosition(ids[1]!, 99999); // longer than any rebuilt video
    expect(c.lib.resumeFor(s.slug)).toMatchObject({ chapterId: ids[1], seconds: 0 });
  });

  test("deleting the chapter moves the spot to the next chapter with a video, or drops it", async () => {
    const { s, ids } = await setup(3, [1, 3]);
    c.lib.savePosition(ids[0]!, 1);
    await c.lib.deleteChapter(ids[0]!);
    expect(c.lib.resumeFor(s.slug)).toMatchObject({ chapterId: ids[2], seconds: 0 });
    await c.lib.deleteChapter(ids[2]!);
    expect(c.lib.resumeFor(s.slug)).toBeNull();
    expect(c.lib.savePosition(ids[2]!, 3)).toBe(false);
  });

  test("deleting the story deletes its position", async () => {
    const { s, ids } = await setup(1, [1]);
    c.lib.savePosition(ids[0]!, 4);
    await c.lib.deleteStory(s.slug);
    expect(c.lib.db.all("SELECT * FROM listen_positions")).toEqual([]);
  });

  test("playInfo and mediaPath follow the files on disk", async () => {
    const { s, ids } = await setup(1, [1]);
    const info = c.lib.playInfo(ids[0]!);
    expect(info).toMatchObject({ hasVideo: true, hasSubtitle: true, slug: s.slug });
    const srt = c.lib.mediaPath(ids[0]!, "subtitle")!;
    await rm(srt);
    expect(c.lib.playInfo(ids[0]!)).toMatchObject({ hasVideo: true, hasSubtitle: false });
    await rm(c.lib.mediaPath(ids[0]!, "video")!);
    expect(c.lib.playInfo(ids[0]!).hasVideo).toBe(false);
    expect(c.lib.mediaPath(ids[0]!, "video")).toBeNull();
    expect(c.lib.mediaPath(9999, "video")).toBeNull();
    expect(c.lib.mediaPath(ids[0]!, "thumbnail")!.startsWith(join(c.lib.root))).toBe(true);
    expect(() => c.lib.playInfo(9999)).toThrow();
  });
});
