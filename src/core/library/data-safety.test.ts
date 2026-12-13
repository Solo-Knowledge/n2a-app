// Regression tests for data loss in Library (review 2026-12-04: FT-08/CB-01, CB-02, CB-03, CB-05).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { InputError } from "./errors";
import { FakeProvider } from "../providers/fake";
import { chapterText, type Ctx, getTools, makeLibrary, run, textFile } from "./test-helpers";

let c: Ctx;
// Paths whose rm / rename-to fails, like a file locked on Windows.
const lockedRm = new Set<string>();
let failRenameTo: RegExp | null = null;
beforeEach(async () => {
  lockedRm.clear();
  failRenameTo = null;
  c = await makeLibrary({
    fsOps: {
      rm: async (p) => {
        if (lockedRm.has(p)) throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
        await rm(p, { recursive: true, force: true });
      },
      rename: async (from, to) => {
        if (failRenameTo?.test(to)) throw Object.assign(new Error("EIO"), { code: "EIO" });
        const { rename } = await import("node:fs/promises");
        await rename(from, to);
      },
    },
  });
});
afterEach(() => c.cleanup());

const pendingRows = () => c.lib.db.all("SELECT path FROM pending_deletes").map((r) => r.path as string);
async function addChapter(slug: string, n = 1) {
  return (await c.lib.addChapter(slug, { input: await textFile(c.dir, `c${n}-${Math.random()}.txt`, chapterText(n)) })).id;
}
const videoOf = (storyId: number) => c.lib.db.get("SELECT audio_file FROM chapters WHERE story_id = ?", storyId)?.audio_file as string;

describe("pending_deletes never removes something alive (FT-08/CB-01)", () => {
  test("a story deleted while locked, then created again with the same name: the new one survives retryPending", async () => {
    const old = await c.lib.addStory({ name: "Truyện A" });
    const oldDir = c.lib.storyDir(old.slug);
    lockedRm.add(oldDir);
    const del = await c.lib.deleteStory(old.slug);
    expect(del.warnings).toHaveLength(1);
    expect(pendingRows()).toEqual([old.slug]);
    lockedRm.clear();

    const fresh = await c.lib.addStory({ name: "Truyện A" });
    expect(fresh.slug).not.toBe(old.slug); // a slug waiting to be deleted counts as taken
    await addChapter(fresh.slug);
    await run(c.lib);
    const freshId = c.lib.db.get("SELECT id FROM stories WHERE slug = ?", fresh.slug)!.id as number;

    expect(await c.lib.retryPending()).toEqual([]);
    expect(existsSync(oldDir)).toBe(false); // the old leftovers are cleaned
    expect(pendingRows()).toEqual([]);
    const fd = c.lib.storyDir(fresh.slug);
    expect(existsSync(join(fd, "out", `${videoOf(freshId)}.mp3`))).toBe(true);
    expect(readdirSync(join(fd, "text"))).toHaveLength(1);
  });

  test("an explicit --slug that is waiting to be deleted is refused", async () => {
    const old = await c.lib.addStory({ name: "Truyện A" });
    lockedRm.add(c.lib.storyDir(old.slug));
    await c.lib.deleteStory(old.slug);
    await expect(c.lib.addStory({ name: "Khác", slug: old.slug })).rejects.toThrow(/đang chờ xoá|còn trên đĩa|đã có/);
  });

  test("an old database: pending rows pointing at a living story, its video, or outside the library delete nothing", async () => {
    const s = await c.lib.addStory({ name: "Truyện B" });
    await addChapter(s.slug);
    await run(c.lib);
    const sid = c.lib.db.get("SELECT id FROM stories WHERE slug = ?", s.slug)!.id as number;
    const vf = videoOf(sid);
    const outside = join(c.dir, "outside.txt"); // the library root is <dir>/lib, so "../outside.txt" is this file
    writeFileSync(outside, "keep", "utf8");
    for (const p of [s.slug, join(s.slug, "out", `${vf}.mp3`), join(s.slug, "out", `${vf}.srt`), join("..", "outside.txt")]) {
      c.lib.db.run("INSERT INTO pending_deletes (path) VALUES (?)", p);
    }
    expect(await c.lib.retryPending()).toEqual([]);
    expect(existsSync(c.lib.storyDir(s.slug))).toBe(true);
    expect(existsSync(join(c.lib.outDir(s.slug), `${vf}.mp3`))).toBe(true);
    expect(existsSync(join(c.lib.outDir(s.slug), `${vf}.srt`))).toBe(true);
    expect(existsSync(outside)).toBe(true);
    expect(pendingRows()).toEqual([]);
  });

  test("a chapter's out files left by a locked delete do not take down a new chapter with the same file name", async () => {
    const s = await c.lib.addStory({ name: "Truyện C" });
    const sid = c.lib.db.get("SELECT id FROM stories WHERE slug = ?", s.slug)!.id as number;
    const id1 = await addChapter(s.slug);
    await run(c.lib);
    const vf = videoOf(sid);
    const mp4 = join(c.lib.outDir(s.slug), `${vf}.mp3`);
    lockedRm.add(mp4);
    lockedRm.add(join(c.lib.outDir(s.slug), `${vf}.srt`));
    await c.lib.deleteChapter(id1);
    expect(pendingRows()).toHaveLength(2);

    await addChapter(s.slug); // same position and title, so the same file name
    await run(c.lib); // the files are still locked, so the old rows survive the retry done when the worker starts
    expect(videoOf(sid)).toBe(vf);
    lockedRm.clear();
    await c.lib.retryPending();
    expect(existsSync(mp4)).toBe(true);
    expect(pendingRows()).toEqual([]);
  });

  test("the trash entries made by the cache sweep are still deleted", async () => {
    c.lib.db.run("INSERT INTO pending_deletes (path) VALUES (?)", join(".work", ".trash", "12-abc"));
    mkdirSync(join(c.lib.root, ".work", ".trash", "12-abc"), { recursive: true });
    expect(await c.lib.retryPending()).toEqual([]);
    expect(existsSync(join(c.lib.root, ".work", ".trash", "12-abc"))).toBe(false);
  });
});

describe("addStory failure path removes only what it created (CB-02)", () => {
  test("a bad --thumbnail leaves no folder behind", async () => {
    await expect(c.lib.addStory({ name: "Truyện D", thumbnail: join(c.dir, "khong-co.png") })).rejects.toThrow();
    expect(existsSync(c.lib.storyDir("truyen-d"))).toBe(false);
    expect(c.lib.db.all("SELECT 1 FROM stories")).toHaveLength(0);
  });

  test("a folder that is already there (not in the database) is never emptied by a failed add", async () => {
    const dir = c.lib.storyDir("truyen-d");
    mkdirSync(join(dir, "text"), { recursive: true });
    writeFileSync(join(dir, "text", "giu.txt"), "bản duy nhất", "utf8");
    // automatic slug: moves to -2 (the folder is busy) and the failure there removes only truyen-d-2
    await expect(c.lib.addStory({ name: "Truyện D", thumbnail: join(c.dir, "khong-co.png") })).rejects.toThrow();
    expect(existsSync(join(dir, "text", "giu.txt"))).toBe(true);
    expect(existsSync(c.lib.storyDir("truyen-d-2"))).toBe(false);
    // explicit slug: refused before anything is touched
    await expect(c.lib.addStory({ name: "Truyện D", slug: "truyen-d" })).rejects.toThrow();
    expect(existsSync(join(dir, "text", "giu.txt"))).toBe(true);
  });
});

async function makeJpeg(name = "anh.jpg"): Promise<string> {
  const t = await getTools();
  const out = join(c.dir, name);
  execFileSync(t.ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=64x64", "-frames:v", "1", out]);
  return out;
}
const storyRow = (slug: string) => c.lib.db.get("SELECT * FROM stories WHERE slug = ?", slug)!;

describe("setStory writes the database before it deletes old files (CB-03)", () => {
  test("a broken --thumbnail together with other changes changes nothing", async () => {
    const s = await c.lib.addStory({ name: "Truyện E" }); // generated thumbnail.png
    await expect(c.lib.setStory(s.slug, { name: "Tên mới", thumbnail: join(c.dir, "khong-co.png") })).rejects.toThrow();
    expect(storyRow(s.slug).name).toBe("Truyện E");
    const dir = c.lib.storyDir(s.slug);
    expect(storyRow(s.slug).thumbnail_file).toBe("thumbnail.png");
    expect(existsSync(join(dir, "thumbnail.png"))).toBe(true); // the old file is still there
    expect(existsSync(join(dir, "thumbnail.jpg"))).toBe(false); // nothing half-written
  });

  test("the old thumbnail is removed only after the database points at the new one", async () => {
    const s = await c.lib.addStory({ name: "Truyện F" });
    const jpg = await makeJpeg();
    const seen: string[] = [];
    const lib = c.lib as unknown as { doRm: (p: string) => Promise<void> };
    const real = lib.doRm.bind(c.lib);
    lib.doRm = async (p: string) => {
      seen.push(`${p.endsWith("thumbnail.png") ? "rm-old" : "rm"}:${storyRow(s.slug).thumbnail_file}`);
      return real(p);
    };
    await c.lib.setStory(s.slug, { thumbnail: jpg });
    // Every removal of the old png happened when the row already pointed at thumbnail.jpg (after the UPDATE), never before.
    const removedOld = seen.filter((x) => x.startsWith("rm-old:"));
    expect(removedOld.length).toBeGreaterThan(0);
    expect(removedOld.every((x) => x === "rm-old:thumbnail.jpg")).toBe(true);
    expect(existsSync(join(c.lib.storyDir(s.slug), "thumbnail.png"))).toBe(false);
  });
});

describe("addChapter leaves nothing behind when the text cannot be written (CB-05)", () => {
  const counts = () => ({
    chapters: c.lib.db.all("SELECT 1 FROM chapters").length,
    items: c.lib.db.all("SELECT 1 FROM job_items").length,
    jobs: c.lib.db.all("SELECT 1 FROM jobs").length,
  });

  test("the text folder cannot be used: no chapter, no job item, no job", async () => {
    const s = await c.lib.addStory({ name: "Truyện G" });
    const textDir = join(c.lib.storyDir(s.slug), "text");
    rmSync(textDir, { recursive: true });
    writeFileSync(textDir, "không phải thư mục", "utf8"); // mkdir/writeFile under it fail
    const f = await textFile(c.dir, "g.txt", chapterText(1));
    await expect(c.lib.addChapter(s.slug, { input: f })).rejects.toThrow();
    expect(counts()).toEqual({ chapters: 0, items: 0, jobs: 0 });
  });

  test("the final rename fails after the row was added: the row, its job item and the empty job are undone", async () => {
    const s = await c.lib.addStory({ name: "Truyện H" });
    failRenameTo = /text[\\/]\d+\.txt$/;
    const f = await textFile(c.dir, "h.txt", chapterText(1));
    await expect(c.lib.addChapter(s.slug, { input: f })).rejects.toThrow();
    expect(counts()).toEqual({ chapters: 0, items: 0, jobs: 0 });
    expect(readdirSync(join(c.lib.storyDir(s.slug), "text"))).toEqual([]); // no .new-* left
  });

  test("a normal add still produces text/<id>.txt and one job item", async () => {
    const s = await c.lib.addStory({ name: "Truyện I" });
    const id = await addChapter(s.slug);
    expect(readdirSync(join(c.lib.storyDir(s.slug), "text"))).toEqual([`${id}.txt`]);
    expect(counts()).toMatchObject({ chapters: 1, items: 1, jobs: 1 });
  });
});

describe("addStory never reuses a folder that appeared on disk meanwhile (CB-01/CB-02)", () => {
  test("a folder created between the slug check and mkdir is refused and left untouched", async () => {
    await c.cleanup();
    let root = "";
    const racing = "truyen-race";
    c = await makeLibrary({
      voiceProvider: () => {
        // runs inside addStory after the slug was chosen and before mkdir: somebody else makes the folder
        mkdirSync(join(root, racing), { recursive: true });
        writeFileSync(join(root, racing, "cua-nguoi-khac.txt"), "giữ lại", "utf8");
        return new FakeProvider();
      },
    });
    root = c.lib.root;
    await expect(c.lib.addStory({ name: "Truyện Race", voice: "fake-vi" })).rejects.toBeInstanceOf(InputError);
    expect(existsSync(join(root, racing, "cua-nguoi-khac.txt"))).toBe(true);
    expect(c.lib.db.all("SELECT 1 FROM stories")).toHaveLength(0);
  });
});
