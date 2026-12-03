import { describe, expect, test } from "vitest";
import { InputError } from "../text/loader";
import { PermanentProviderError, TransientProviderError } from "../providers/base";
import {
  AiNotConfigured,
  coverPrompt,
  FakeImageProvider,
  FakeTextProvider,
  getImageProvider,
  getTextProvider,
  isRetrySafe,
  solidPng,
  SUMMARY_MAX_CHARS,
  summaryPrompt,
  summarySource,
  withSafeRetry,
} from "./index";

const cps = (s: string) => Array.from(s).length;

describe("summarySource", () => {
  test("keeps chapter order, titles, and the 40 000 code-point cap", () => {
    const r = summarySource([
      { title: "Chương 1", text: "Đoạn một.\n\nĐoạn hai." },
      { title: "Chương 2", text: "Ba." },
    ]);
    expect(r.source.indexOf("Chương 1")).toBeLessThan(r.source.indexOf("Chương 2"));
    expect(r.source).toContain("Đoạn hai.");
    expect(r).toMatchObject({ chaptersUsed: 2, truncated: false });
    expect(SUMMARY_MAX_CHARS).toBe(40_000);
  });

  test("one chapter longer than the cap with no line breaks is hard-cut", () => {
    const r = summarySource([{ title: "C1", text: "ạ".repeat(50_000) }, { title: "C2", text: "x" }]);
    expect(cps(r.source)).toBeLessThanOrEqual(SUMMARY_MAX_CHARS);
    expect(cps(r.source)).toBeGreaterThan(SUMMARY_MAX_CHARS - 10);
    expect(r.source).not.toContain("C2");
    expect(r).toMatchObject({ chaptersUsed: 1, truncated: true });
  });

  test("the hard cut never splits a surrogate pair", () => {
    const r = summarySource([{ title: "C1", text: "😀".repeat(50_000) }]);
    expect(cps(r.source)).toBeLessThanOrEqual(SUMMARY_MAX_CHARS);
    expect(r.source).not.toMatch(/[\uD800-\uDBFF]$/);
  });

  test("a chapter is cut at a paragraph boundary when one fits", () => {
    const para = "a".repeat(15_000);
    const r = summarySource([{ title: "C1", text: [para, para, para].join("\n\n") }]);
    expect(r.source.endsWith("a")).toBe(true);
    expect(cps(r.source)).toBeLessThan(31_000); // two paragraphs + title, not a partial third
    expect(r.truncated).toBe(true);
  });

  test("a later chapter that does not fit at all is not counted", () => {
    const para = "b".repeat(39_000);
    const r = summarySource([{ title: "C1", text: para }, { title: "C2", text: "c".repeat(5_000) }]);
    expect(r).toMatchObject({ chaptersUsed: 1, truncated: true });
  });

  test("no chapters: empty source", () => {
    expect(summarySource([])).toEqual({ source: "", chaptersUsed: 0, truncated: false });
  });
});

describe("prompts", () => {
  test("coverPrompt quotes the NFC name exactly and asks for 16:9 and exact Vietnamese text", () => {
    const p = coverPrompt({ name: "Kiếm Lai".normalize("NFD"), description: "Mô tả.", style: "thuỷ mặc" });
    expect(p).toContain("“Kiếm Lai”".normalize("NFC"));
    expect(p).toContain("ảnh bìa truyện");
    expect(p).toContain("16:9");
    expect(p).toContain("Mô tả truyện: Mô tả.");
    expect(p).toContain("Phong cách: thuỷ mặc");
    expect(coverPrompt({ name: 'Ánh "Trăng"' })).toContain("“Ánh \"Trăng\"”");
    const bare = coverPrompt({ name: "A", description: "  ", style: null });
    expect(bare).not.toContain("Mô tả truyện:");
    expect(bare).not.toContain("Phong cách:");
  });

  test("summaryPrompt holds the name, the source, and asks for 3–5 sentences", () => {
    const p = summaryPrompt("Kiếm Lai", "NGUỒN");
    expect(p).toContain("Kiếm Lai");
    expect(p).toContain("NGUỒN");
    expect(p).toContain("3–5 câu");
    expect(p).toMatch(/không tiết lộ kết/i);
    expect(p).toMatch(/bối cảnh, nhân vật chính và mâu thuẫn chính/);
  });
});

describe("withSafeRetry", () => {
  const sleep = async () => {};

  test("retries only retry-safe errors, at most 2 times", async () => {
    let n = 0;
    await expect(
      withSafeRetry(async () => {
        n++;
        throw new TransientProviderError("x", { retrySafe: true });
      }, { sleep }),
    ).rejects.toThrow("x");
    expect(n).toBe(3);
    n = 0;
    await expect(
      withSafeRetry(async () => {
        n++;
        throw new TransientProviderError("5xx");
      }, { sleep }),
    ).rejects.toThrow("5xx");
    expect(n).toBe(1);
    n = 0;
    await expect(
      withSafeRetry(async () => {
        n++;
        throw new PermanentProviderError("key sai");
      }, { sleep }),
    ).rejects.toThrow("key sai");
    expect(n).toBe(1);
  });

  test("succeeds after a retry; waits double each time", async () => {
    const waits: number[] = [];
    let n = 0;
    const r = await withSafeRetry(
      async () => {
        if (++n < 3) throw new TransientProviderError("429", { retrySafe: true });
        return "ok";
      },
      { backoffMs: 100, sleep: async (ms) => void waits.push(ms) },
    );
    expect(r).toBe("ok");
    expect(waits).toEqual([100, 200]);
  });

  test("an abort while waiting stops the retries", async () => {
    const ac = new AbortController();
    let n = 0;
    const p = withSafeRetry(
      async () => {
        n++;
        throw new TransientProviderError("429", { retrySafe: true });
      },
      { backoffMs: 10_000, signal: ac.signal },
    );
    setTimeout(() => ac.abort(), 10);
    await expect(p).rejects.toThrow();
    expect(n).toBe(1);
  });

  test("isRetrySafe reads the retrySafe flag of a transient error only", () => {
    expect(isRetrySafe(new TransientProviderError("a", { retrySafe: true }))).toBe(true);
    expect(isRetrySafe(new TransientProviderError("a"))).toBe(false);
    expect(isRetrySafe(Object.assign(new PermanentProviderError("a"), { retrySafe: true }))).toBe(false);
  });
});

describe("fake providers and getters", () => {
  test("fake text provider records prompts and replays failures", async () => {
    const f = new FakeTextProvider({ fail: [new TransientProviderError("t")] });
    await expect(f.complete("p1")).rejects.toThrow("t");
    expect(await f.complete("p2")).toBe("Mô tả giả của truyện.");
    expect(f.prompts).toEqual(["p1", "p2"]);
  });

  test("fake image provider returns count PNGs", async () => {
    const f = new FakeImageProvider();
    const imgs = await f.generate("p", { count: 3 });
    expect(imgs).toHaveLength(3);
    expect(Array.from(imgs[0]!.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(f.prompts).toEqual(["p"]);
    expect(solidPng(4, 2).length).toBeGreaterThan(40);
  });

  test("getters: fake under N2A_PROVIDER=fake, AiNotConfigured otherwise", () => {
    expect(getImageProvider({ N2A_PROVIDER: "fake" })).toBeInstanceOf(FakeImageProvider);
    expect(getTextProvider({ N2A_PROVIDER: "fake" })).toBeInstanceOf(FakeTextProvider);
    expect(() => getTextProvider({})).toThrow(AiNotConfigured);
    expect(() => getImageProvider({})).toThrow("Chưa cấu hình provider tạo ảnh trong Cài đặt.");
    expect(() => getTextProvider({})).toThrow("Chưa cấu hình provider văn bản (tóm tắt) trong Cài đặt.");
  });

  test("AiNotConfigured is an InputError", () => {
    expect(new AiNotConfigured("x")).toBeInstanceOf(InputError);
  });
});
