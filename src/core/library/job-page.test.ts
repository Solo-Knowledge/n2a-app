import { afterEach, describe, expect, test } from "vitest";
import { jobGroup, jobScope } from "./job-page";
import { chapterText, type Ctx, makeLibrary, textFile } from "./test-helpers";

const j = (o: Partial<Parameters<typeof jobScope>[0]>) => jobScope({ kind: "manual", count: 1, minPos: 1, maxPos: 1, stories: 1, ...o });

test("jobScope says which chapters a job holds", () => {
  expect(j({ kind: "auto", count: 8 })).toBe("8 chương mới · tự động");
  expect(j({ count: 20, minPos: 1, maxPos: 20 })).toBe("ch. 1–20");
  expect(j({ count: 1, minPos: 7, maxPos: 7 })).toBe("ch. 7");
  expect(j({ count: 7, minPos: 3, maxPos: 40 })).toBe("7 chương đã chọn");
  expect(j({ count: 4, minPos: 1, maxPos: 4, stories: 2 })).toBe("4 chương đã chọn");
  expect(j({ count: 2, minPos: null, maxPos: null, stories: 0 })).toBe("2 chương đã chọn");
});

test("jobGroup puts each status in at most one filter", () => {
  expect(["cho", "dang-chay", "tam-dung", "xong", "xong-co-loi", "da-huy"].map(jobGroup)).toEqual(["active", "active", "active", "done", "failed", null]);
});

describe("Library.jobPage and jobItems", () => {
  let c: Ctx;
  afterEach(() => c.cleanup());

  async function story(n: number) {
    c = await makeLibrary();
    c.lib.setSettings({ autoJob: false });
    const s = await c.lib.addStory({ name: "Truyện thử" });
    const ids: number[] = [];
    for (let i = 1; i <= n; i++) ids.push((await c.lib.addChapter(s.slug, { input: await textFile(c.dir, `${i}.txt`, chapterText(i)) })).id);
    return { slug: s.slug, ids };
  }

  test("counts and filters jobs, with story names and scope", async () => {
    const { slug, ids } = await story(4);
    const waiting = c.lib.createJob({ story: slug, chapters: [ids[0]!, ids[1]!] }).jobId;
    const done = c.lib.createJob({ story: slug, chapters: [ids[2]!] }).jobId;
    const cancelled = c.lib.createJob({ story: slug, chapters: [ids[3]!] }).jobId;
    c.lib.db.run("UPDATE jobs SET status = 'xong' WHERE id = ?", done);
    c.lib.db.run("UPDATE job_items SET status = 'xong' WHERE job_id = ?", done);
    c.lib.db.run("UPDATE jobs SET status = 'da-huy' WHERE id = ?", cancelled);
    const all = c.lib.jobPage({ filter: "all", offset: 0 });
    expect(all.filterCounts).toEqual({ active: 1, done: 1, failed: 0, all: 3 });
    expect(all.jobs.map((x) => x.id)).toEqual([cancelled, done, waiting]);
    expect(all.active).toEqual({ done: 0, running: 0, waiting: 2, failed: 0 });
    expect(all.runningJob).toBeNull();
    expect(all.hasMore).toBe(false);
    const active = c.lib.jobPage({ filter: "active", offset: 0 });
    expect(active.jobs.map((x) => x.id)).toEqual([waiting]);
    expect(active.jobs[0]).toMatchObject({ scope: "ch. 1–2", stories: [{ slug, name: "Truyện thử" }], items: { cho: 2 }, status: "cho" });
    c.lib.db.run("UPDATE jobs SET status = 'dang-chay' WHERE id = ?", waiting);
    expect(c.lib.jobPage({ filter: "done", offset: 0 }).runningJob).toMatchObject({ id: waiting, scope: "ch. 1–2" });
  });

  test("lists 50 jobs at a time", async () => {
    c = await makeLibrary();
    for (let i = 0; i < 55; i++) c.lib.db.run("INSERT INTO jobs (kind, status, queue_order, created_at) VALUES ('manual', 'xong', ?, ?)", i, i);
    const first = c.lib.jobPage({ filter: "all", offset: 0 });
    expect(first.jobs).toHaveLength(50);
    expect(first.hasMore).toBe(true);
    const rest = c.lib.jobPage({ filter: "all", offset: 50 });
    expect(rest.jobs).toHaveLength(5);
    expect(rest.hasMore).toBe(false);
  });

  test("jobItems filters and pages the chapters of a job", async () => {
    const { slug, ids } = await story(60);
    const id = c.lib.createJob({ story: slug, chapters: ids }).jobId;
    c.lib.db.run("UPDATE job_items SET status = 'loi', error = 'x' WHERE job_id = ? AND chapter_id IN (?, ?)", id, ids[0]!, ids[1]!);
    c.lib.db.run("UPDATE job_items SET status = 'xong' WHERE job_id = ? AND chapter_id = ?", id, ids[2]!);
    const all = c.lib.jobItems(id, { filter: "all", page: 2, size: 50 });
    expect(all).toMatchObject({ id, counts: { all: 60, failed: 2, open: 59 }, page: 2, pages: 2, total: 60, scope: "ch. 1–60", stories: [{ slug, name: "Truyện thử" }] });
    expect(all.byStatus).toEqual({ loi: 2, xong: 1, cho: 57 });
    expect(all.items).toHaveLength(10);
    expect(all.items[0]).toEqual(c.lib.getJob(id).items[50]);
    expect(c.lib.jobItems(id, { filter: "failed", page: 1, size: 50 }).items.map((x) => x.position)).toEqual([1, 2]);
    expect(c.lib.jobItems(id, { filter: "open", page: 1, size: 100 }).items).toHaveLength(59);
  });
});
