// Story summary and AI covers, with the fake text/image providers of core/ai.
import { afterEach, describe, expect, test } from "vitest";
import { AiNotConfigured, FakeTextProvider } from "../ai/index";
import { TransientProviderError } from "../providers/base";
import { InputError, ProcessingError } from "./errors";
import { chapterText, type Ctx, makeLibrary, textFile } from "./test-helpers";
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
