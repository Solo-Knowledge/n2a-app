import { afterEach, beforeEach, expect, test } from "vitest";
import { chapterText, type Ctx, makeLibrary, run, textFile } from "../core/library/test-helpers";
import { serveMedia } from "./media";

let c: Ctx;
let id: number;
beforeEach(async () => {
  c = await makeLibrary();
  c.lib.setSettings({ autoJob: true });
  const s = await c.lib.addStory({ name: "Truyện nghe" });
  id = (await c.lib.addChapter(s.slug, { input: await textFile(c.dir, "c1.txt", chapterText(1)) })).id;
  await run(c.lib);
});
afterEach(() => c.cleanup());

const get = (path: string, range?: string, method = "GET") =>
  serveMedia(c.lib, new Request(`n2a-media://chapter/${path}`, { method, headers: range ? { range } : {} }));

test("whole file, ranges, and a range past the end", async () => {
  const all = await get(`${id}/video`);
  expect(all.status).toBe(200);
  const bytes = Buffer.from(await all.arrayBuffer());
  expect(bytes.length).toBeGreaterThan(1000);
  expect(all.headers.get("accept-ranges")).toBe("bytes");

  const part = await get(`${id}/video`, "bytes=10-19");
  expect(part.status).toBe(206);
  expect(part.headers.get("content-range")).toBe(`bytes 10-19/${bytes.length}`);
  expect(Buffer.from(await part.arrayBuffer()).equals(bytes.subarray(10, 20))).toBe(true);

  const tail = await get(`${id}/video`, "bytes=-5");
  expect(Buffer.from(await tail.arrayBuffer()).equals(bytes.subarray(bytes.length - 5))).toBe(true);
  const open = await get(`${id}/video`, `bytes=${bytes.length - 3}-`);
  expect(open.headers.get("content-range")).toBe(`bytes ${bytes.length - 3}-${bytes.length - 1}/${bytes.length}`);
  expect((await get(`${id}/video`, `bytes=${bytes.length}-`)).status).toBe(416);
  expect((await get(`${id}/video`, undefined, "HEAD")).headers.get("content-length")).toBe(String(bytes.length));
});

test("subtitle is served as WebVTT", async () => {
  const r = await get(`${id}/subtitle`);
  expect(r.headers.get("content-type")).toContain("text/vtt");
  expect((await r.text()).startsWith("WEBVTT\n")).toBe(true);
});

test("still right after the file is renamed; unknown or odd addresses are refused", async () => {
  const before = Buffer.from(await (await get(`${id}/video`)).arrayBuffer());
  await c.lib.moveChapter(id, 1); // no-op reorder is fine; now really rename through a title change
  await c.lib.setChapter(id, { title: "Tên mới hẳn" });
  const mp4 = c.lib.mediaPath(id, "video")!;
  expect(mp4).toContain("Tên mới hẳn");
  expect(Buffer.from(await (await get(`${id}/video`)).arrayBuffer()).equals(before)).toBe(true);

  expect((await get("9999/video")).status).toBe(404);
  expect((await get(`${id}/other`)).status).toBe(404);
  expect((await get(`abc/video`)).status).toBe(404);
  expect((await serveMedia(c.lib, new Request(`n2a-media://other/${id}/video`))).status).toBe(404);
  expect((await serveMedia(null, new Request(`n2a-media://chapter/${id}/video`))).status).toBe(404);
});

test("a missing .srt is 404 while the video still plays; a missing .mp4 is 404", async () => {
  const { rm } = await import("node:fs/promises");
  await rm(c.lib.mediaPath(id, "subtitle")!);
  expect((await get(`${id}/subtitle`)).status).toBe(404);
  expect((await get(`${id}/video`)).status).toBe(200);
  await rm(c.lib.mediaPath(id, "video")!);
  expect((await get(`${id}/video`)).status).toBe(404);
});
