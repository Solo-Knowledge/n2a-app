// Story summary and AI covers, with the fake text/image providers of core/ai.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { readdir, utimes } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { AiNotConfigured, FakeImageProvider, FakeTextProvider, solidPng } from "../ai/index";
import { TransientProviderError } from "../providers/base";
import { InputError, ProcessingError } from "./errors";
import { chapterText, type Ctx, getTools, makeLibrary, run, textFile } from "./test-helpers";
import type { LibraryOptions } from "./library";

let c: Ctx | undefined;
afterEach(async () => {
  await c?.cleanup();
  c = undefined;
});

async function setup(o: LibraryOptions = {}) {
  c = await makeLibrary({ aiBackoffMs: 0, ...o });
  return c;
}

async function storyWithChapters(ctx: Ctx, n: number, name = "Kiếm Lai") {
  const s = await ctx.lib.addStory({ name });
  for (let i = 1; i <= n; i++) {
    await ctx.lib.addChapter(s.slug, { input: await textFile(ctx.dir, `c${i}.txt`, chapterText(i)), title: `Hồi ${i}` });
  }
  return s;
}

describe("summarizeStory", () => {
  test("sends the name and the chapters in order; returns the trimmed reply without saving it", async () => {
    const fake = new FakeTextProvider({ reply: () => "  Mô tả giả của truyện.  " });
    const ctx = await setup({ textProvider: () => fake });
    const s = await storyWithChapters(ctx, 2);
    // reorder: the summary follows positions, not ids
    const ids = (await ctx.lib.showStory(s.slug)).chapterList.map((x) => x.id);
    await ctx.lib.moveChapter(ids[1]!, 1);
    const r = await ctx.lib.summarizeStory(s.slug);
    expect(r).toEqual({ description: "Mô tả giả của truyện.", chaptersUsed: 2, truncated: false });
    const prompt = fake.prompts[0]!;
    expect(prompt).toContain("Kiếm Lai");
    expect(prompt.indexOf("Hồi 2")).toBeGreaterThan(-1);
    expect(prompt.indexOf("Hồi 2")).toBeLessThan(prompt.indexOf("Hồi 1"));
    expect((await ctx.lib.showStory(s.slug)).description).toBeNull();
  });

  test("a story with no chapters is an InputError and the provider is not called", async () => {
    const fake = new FakeTextProvider();
    const ctx = await setup({ textProvider: () => fake });
    const s = await ctx.lib.addStory({ name: "Trống" });
    await expect(ctx.lib.summarizeStory(s.slug)).rejects.toThrow(new InputError("Truyện chưa có chương nào để tóm tắt."));
    expect(fake.prompts).toHaveLength(0);
  });

  test("a blank reply is a ProcessingError", async () => {
    const ctx = await setup({ textProvider: () => new FakeTextProvider({ reply: () => "   " }) });
    const s = await storyWithChapters(ctx, 1);
    const p = ctx.lib.summarizeStory(s.slug);
    await expect(p).rejects.toBeInstanceOf(ProcessingError);
    await expect(ctx.lib.summarizeStory(s.slug)).rejects.toThrow("AI không trả về mô tả.");
  });

  test("a retry-safe error (429) is retried; a 5xx is not", async () => {
    const ok = new FakeTextProvider({ fail: [new TransientProviderError("429", { retrySafe: true })] });
    const ctx = await setup({ textProvider: () => ok });
    const s = await storyWithChapters(ctx, 1);
    expect((await ctx.lib.summarizeStory(s.slug)).description).toBe("Mô tả giả của truyện.");
    expect(ok.prompts).toHaveLength(2);

    const bad = new FakeTextProvider({ fail: [new TransientProviderError("503")] });
    const ctx2 = await makeLibrary({ aiBackoffMs: 0, textProvider: () => bad });
    try {
      const s2 = await storyWithChapters(ctx2, 1);
      const p = ctx2.lib.summarizeStory(s2.slug);
      await expect(p).rejects.toBeInstanceOf(ProcessingError);
      await expect(p).rejects.toThrow("503");
      expect(bad.prompts).toHaveLength(1);
    } finally {
      await ctx2.cleanup();
    }
  });

  test("no provider configured: AiNotConfigured passes through", async () => {
    const ctx = await setup({
      textProvider: () => {
        throw new AiNotConfigured("Chưa cấu hình provider văn bản (tóm tắt) trong Cài đặt.");
      },
    });
    const s = await storyWithChapters(ctx, 1);
    await expect(ctx.lib.summarizeStory(s.slug)).rejects.toBeInstanceOf(AiNotConfigured);
  });

  test("an aborted signal is 'Đã huỷ.'", async () => {
    const ctx = await setup({ textProvider: () => new FakeTextProvider() });
    const s = await storyWithChapters(ctx, 1);
    const ac = new AbortController();
    ac.abort();
    await expect(ctx.lib.summarizeStory(s.slug, { signal: ac.signal })).rejects.toThrow(new ProcessingError("Đã huỷ."));
  });
});

describe("generateCovers", () => {
  const tmpFiles = async (ctx: Ctx) => (existsSync(ctx.lib.coverTmpDir()) ? await readdir(ctx.lib.coverTmpDir()) : []);

  test("writes count images into .cover-tmp and sends the prompt as is", async () => {
    const fake = new FakeImageProvider();
    const ctx = await setup({ imageProvider: () => fake });
    const r = await ctx.lib.generateCovers({ prompt: "p", count: 2 });
    expect(r.files).toHaveLength(2);
    for (const f of r.files) {
      expect(dirname(f)).toBe(ctx.lib.coverTmpDir());
      expect(f.endsWith(".png")).toBe(true);
      expect(existsSync(f)).toBe(true);
    }
    expect(fake.prompts).toEqual(["p"]);
    expect((await ctx.lib.generateCovers({ prompt: "q" })).files).toHaveLength(2); // default count
  });

  test("a WebP from the gateway becomes a PNG cover; a broken WebP is dropped like any bad image", async () => {
    const ff = (await getTools()).ffmpeg;
    const webp = new Uint8Array(
      execFileSync(ff, ["-v", "error", "-f", "lavfi", "-i", "color=c=red:s=32x18", "-frames:v", "1", "-c:v", "libwebp", "-f", "webp", "pipe:1"]),
    );
    expect(Buffer.from(webp.subarray(8, 12)).toString("latin1")).toBe("WEBP");
    const broken = Uint8Array.from([...webp.subarray(0, 16), 0, 0, 0]);
    const ctx = await setup({ imageProvider: () => new FakeImageProvider({ images: () => [webp, broken] }) });
    const r = await ctx.lib.generateCovers({ prompt: "p", count: 2 });
    expect(r.files).toHaveLength(1);
    expect(r.files[0]!.endsWith(".png")).toBe(true);
    expect([...readFileSync(r.files[0]!).subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(await tmpFiles(ctx)).toEqual([r.files[0]!.split(/[\\/]/).at(-1)]);
    const s = await ctx.lib.addStory({ name: "Ảnh WebP", thumbnail: r.files[0]! });
    expect((await ctx.lib.showStory(s.slug)).thumbnailGenerated).toBe(false);
  });

  test("count outside 1..4 or a blank prompt is an InputError, before any call", async () => {
    const fake = new FakeImageProvider();
    const ctx = await setup({ imageProvider: () => fake });
    for (const count of [0, 5, 1.5]) {
      await expect(ctx.lib.generateCovers({ prompt: "p", count })).rejects.toThrow(new InputError("Số ảnh phải từ 1 đến 4."));
    }
    await expect(ctx.lib.generateCovers({ prompt: "  " })).rejects.toThrow(new InputError("Yêu cầu gửi cho AI không được để trống."));
    expect(fake.prompts).toHaveLength(0);
  });

  test("bytes that are not an image are dropped; fewer images than asked is fine", async () => {
    const ctx = await setup({ imageProvider: () => new FakeImageProvider({ images: () => [new Uint8Array([1, 2, 3]), solidPng(16, 9)] }) });
    const r = await ctx.lib.generateCovers({ prompt: "p", count: 3 });
    expect(r.files).toHaveLength(1);
    expect(await tmpFiles(ctx)).toHaveLength(1);
  });

  test("fewer usable images than asked gives one warning with the reason; a full set gives none", async () => {
    const bad = await setup({ imageProvider: () => new FakeImageProvider({ images: () => [new Uint8Array([1, 2, 3]), solidPng(16, 9), solidPng(16, 9)] }) });
    const r = await bad.lib.generateCovers({ prompt: "p", count: 3 });
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain("Chỉ tạo được 2/3 ảnh");
    await bad.cleanup();
    c = undefined;
    const partial = await setup({
      imageProvider: () => ({ generate: async (_p, o) => (o.onPartial?.("503 quá tải"), [solidPng(16, 9)]) }),
    });
    expect((await partial.lib.generateCovers({ prompt: "p", count: 2 })).warnings).toEqual(["Chỉ tạo được 1/2 ảnh: 503 quá tải"]);
    await partial.cleanup();
    c = undefined;
    const full = await setup({ imageProvider: () => new FakeImageProvider() });
    expect((await full.lib.generateCovers({ prompt: "p", count: 2 })).warnings).toEqual([]);
  });

  test("no usable image: ProcessingError and nothing left in .cover-tmp", async () => {
    const ctx = await setup({ imageProvider: () => new FakeImageProvider({ images: () => [new Uint8Array([1])] }) });
    await expect(ctx.lib.generateCovers({ prompt: "p" })).rejects.toThrow(new ProcessingError("AI không trả về ảnh dùng được."));
    expect(await tmpFiles(ctx)).toEqual([]);
    const none = await makeLibrary({ imageProvider: () => new FakeImageProvider({ images: () => [] }) });
    try {
      await expect(none.lib.generateCovers({ prompt: "p" })).rejects.toBeInstanceOf(ProcessingError);
    } finally {
      await none.cleanup();
    }
  });

  test("a 5xx is never retried: one call, ProcessingError", async () => {
    const fake = new FakeImageProvider({ fail: new TransientProviderError("503") });
    const ctx = await setup({ imageProvider: () => fake });
    await expect(ctx.lib.generateCovers({ prompt: "p" })).rejects.toBeInstanceOf(ProcessingError);
    expect(fake.prompts).toHaveLength(1);
    // even a retry-safe one: an image call is never resent
    const safe = new FakeImageProvider({ fail: new TransientProviderError("429", { retrySafe: true }) });
    const ctx2 = await makeLibrary({ aiBackoffMs: 0, imageProvider: () => safe });
    try {
      await expect(ctx2.lib.generateCovers({ prompt: "p" })).rejects.toBeInstanceOf(ProcessingError);
      expect(safe.prompts).toHaveLength(1);
    } finally {
      await ctx2.cleanup();
    }
  });

  test("not configured: AiNotConfigured", async () => {
    const ctx = await setup({
      imageProvider: () => {
        throw new AiNotConfigured("Chưa cấu hình provider tạo ảnh trong Cài đặt.");
      },
    });
    await expect(ctx.lib.generateCovers({ prompt: "p" })).rejects.toBeInstanceOf(AiNotConfigured);
  });

  test("cancelled while the provider works: 'Đã huỷ.', no temp file, story unchanged", async () => {
    let release!: (imgs: Uint8Array[]) => void;
    const held = new Promise<Uint8Array[]>((r) => (release = r));
    const ctx = await setup({ imageProvider: () => new FakeImageProvider({ images: () => held }) });
    const s = await ctx.lib.addStory({ name: "Truyện" });
    const before = await ctx.lib.showStory(s.slug);
    const ac = new AbortController();
    const p = ctx.lib.generateCovers({ prompt: "p", signal: ac.signal });
    ac.abort();
    release([solidPng(16, 9), solidPng(16, 9)]);
    await expect(p).rejects.toThrow(new ProcessingError("Đã huỷ."));
    expect(await tmpFiles(ctx)).toEqual([]);
    expect(await ctx.lib.showStory(s.slug)).toEqual(before);
  });

  test("picking a cover through setStory: a story with videos keeps its background and nothing goes out of date", async () => {
    const ctx = await setup({ imageProvider: () => new FakeImageProvider() });
    ctx.lib.db.run("UPDATE settings SET voice = 'fake-vi'");
    const s = await storyWithChapters(ctx, 1);
    await run(ctx.lib);
    const { files } = await ctx.lib.generateCovers({ prompt: "p" });
    const before = await ctx.lib.showStory(s.slug);
    const r = await ctx.lib.setStory(s.slug, { thumbnail: files[0]! });
    expect(r.affectedChapters).toBe(0);
    expect(r.thumbnailGenerated).toBe(false);
    expect(r.background).toBe(before.background);
    expect((await ctx.lib.showStory(s.slug)).chapterList[0]!.state).toBe("co-video");
  });

  test("picking a cover for a story without videos: the background follows the thumbnail", async () => {
    const ctx = await setup({ imageProvider: () => new FakeImageProvider() });
    const s = await ctx.lib.addStory({ name: "Mới" });
    const { files } = await ctx.lib.generateCovers({ prompt: "p" });
    const r = await ctx.lib.setStory(s.slug, { thumbnail: files[0]! });
    expect(r).toMatchObject({ backgroundFromThumbnail: true, thumbnailGenerated: false, thumbnail: "thumbnail.png", background: "background.png" });
  });
});

describe("discardCovers and cleanCoverTmp", () => {
  test("discardCovers removes only files inside .cover-tmp", async () => {
    const ctx = await setup({ imageProvider: () => new FakeImageProvider() });
    const { files } = await ctx.lib.generateCovers({ prompt: "p" });
    const outside = await textFile(ctx.dir, "x.png", "");
    const sneaky = join(ctx.lib.coverTmpDir(), "..", "library.db");
    const missing = join(ctx.lib.coverTmpDir(), "khong-co.png");
    expect(await ctx.lib.discardCovers([files[0]!, outside, sneaky, missing])).toEqual({ removed: 1 });
    expect(existsSync(files[0]!)).toBe(false);
    expect(existsSync(files[1]!)).toBe(true);
    expect(existsSync(outside)).toBe(true);
    expect(existsSync(join(ctx.lib.root, "library.db"))).toBe(true);
  });

  test("cleanCoverTmp removes files older than a day; a missing folder is fine", async () => {
    const ctx = await setup({ imageProvider: () => new FakeImageProvider() });
    await ctx.lib.cleanCoverTmp();
    const { files } = await ctx.lib.generateCovers({ prompt: "p" });
    const old = new Date(Date.now() - 2 * 86_400_000);
    await utimes(files[0]!, old, old);
    await ctx.lib.cleanCoverTmp();
    expect(existsSync(files[0]!)).toBe(false);
    expect(existsSync(files[1]!)).toBe(true);
  });
});
