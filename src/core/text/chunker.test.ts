import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { CHUNKER_VERSION, chunkParagraphs, contentSignature, NothingToSpeak } from "./chunker";
import { InputError } from "./loader";
import { cleanText, type Paragraph, splitParagraphs } from "./paragraphs";

const WORDS = "hắn nhìn ra ngoài cửa sổ bầu trời Thần Minh Lam Tinh đã chìm vào Vĩnh Dạ thật sự kỳ quái 😀 𠀀".split(" ");
const PUNCT = [".", ",", "!", "?", "…", ";", ":", ""];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomDocument(rng: () => number): string {
  const int = (lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
  const pick = <T>(xs: T[]) => xs[Math.floor(rng() * xs.length)]!;
  const paras: string[] = [];
  for (let p = int(1, 25); p > 0; p--) {
    const r = rng();
    if (r < 0.05) {
      paras.push(pick(["***", "---", "* * *"]));
      continue;
    }
    const words: string[] = [];
    for (let w = int(1, 120); w > 0; w--) words.push(pick(WORDS) + (rng() < 0.2 ? pick(PUNCT) : ""));
    let text = words.join(" ");
    if (r < 0.3) text = `"${text}"`;
    paras.push(text);
  }
  return paras.join("\n\n");
}

const cpLen = (s: string) => Array.from(s).length;

test.each([50, 200, 1000])("invariant preserved (max %i)", (maxChars) => {
  const rng = mulberry32(maxChars);
  for (let i = 0; i < 50; i++) {
    const paragraphs = splitParagraphs(cleanText(randomDocument(rng)));
    if (!paragraphs.some((p) => p.kind !== "break")) continue;
    const chunks = chunkParagraphs(paragraphs, maxChars);
    expect(chunks.map((c) => contentSignature(c.text)).join("")).toBe(
      paragraphs.map((p) => contentSignature(p.text)).join(""),
    );
    for (const c of chunks) expect(cpLen(c.text)).toBeLessThanOrEqual(maxChars);
    expect(chunks.map((c) => c.index)).toEqual(chunks.map((_, k) => k));
  }
});

function textParas(n: number, length = 50): Paragraph[] {
  return Array.from({ length: n }, (_, i) => ({
    text: `Câu số ${i} ${"chữ ".repeat(20)}`.slice(0, length - 1).trim() + ".",
    kind: "text" as const,
  }));
}

test("short paragraphs are packed", () => {
  const chunks = chunkParagraphs([{ text: "Chương 1", kind: "heading" }, ...textParas(10)], 1000);
  expect(chunks).toHaveLength(2);
  expect(chunks[1]!.speak).toBe(true);
  expect(chunks[1]!.pauseAfterMs).toBe(600);
});

test("heading isolated with a long pause", () => {
  const chunks = chunkParagraphs([{ text: "Chương 1: Tận thế", kind: "heading" }, ...textParas(2)], 1000);
  expect(chunks[0]!.text).toBe("Chương 1: Tận thế.");
  expect(chunks[0]!.pauseAfterMs).toBe(1500);
});

test("unpunctuated paragraph gets a period", () => {
  const chunks = chunkParagraphs([{ text: "Cấp bậc hiện tại: cấp 1, Bạo Thực Giả", kind: "text" }], 1000);
  expect(chunks[0]!.text.endsWith("Giả.")).toBe(true);
});

test("long sentence split at commas", () => {
  const sentence = Array(9).fill("hắn nhìn ra ngoài cửa sổ rất lâu").join(", ") + ".";
  expect(cpLen(sentence)).toBeGreaterThan(300);
  const chunks = chunkParagraphs([{ text: sentence, kind: "text" }], 100);
  expect(chunks.length).toBeGreaterThan(1);
  for (const c of chunks) expect(cpLen(c.text)).toBeLessThanOrEqual(100);
  for (const prev of chunks.slice(0, -1)) {
    expect(prev.text.endsWith(",")).toBe(true);
    expect(prev.pauseAfterMs).toBe(0);
  }
  expect(chunks.at(-1)!.pauseAfterMs).toBe(600);
});

test("long paragraph split at sentences", () => {
  const para = Array(10).fill("Hắn nhìn ra ngoài cửa sổ thật lâu.").join(" ");
  const chunks = chunkParagraphs([{ text: para, kind: "text" }], 100);
  for (const c of chunks) {
    expect(c.text.endsWith(".")).toBe(true);
    expect(cpLen(c.text)).toBeLessThanOrEqual(100);
  }
});

test("break is not spoken", () => {
  const chunks = chunkParagraphs([...textParas(1), { text: "***", kind: "break" }, ...textParas(1)], 1000);
  expect(chunks[1]!.speak).toBe(false);
  expect(chunks[1]!.pauseAfterMs).toBe(1500);
});

test.each([[[]], [[{ text: "***", kind: "break" } as Paragraph]]])("nothing to speak %#", (paragraphs) => {
  expect(() => chunkParagraphs(paragraphs, 1000)).toThrow(NothingToSpeak);
  expect(() => chunkParagraphs(paragraphs, 1000)).toThrow(/không có nội dung để đọc/);
});

test("hard cut never splits a surrogate pair", () => {
  const text = "a".repeat(49) + "😀" + "b".repeat(60);
  const chunks = chunkParagraphs([{ text, kind: "text" }], 50);
  for (const c of chunks) expect(c.text).not.toMatch(/\p{Cs}/u);
  expect(chunks[0]!.text).toBe("a".repeat(49) + "😀");
});

test("a bad maxChars is refused, never loops", { timeout: 2000 }, () => {
  const paras: Paragraph[] = [{ kind: "text", text: "Một câu khá dài để cắt. Câu hai." }];
  for (const v of [0, -5, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(() => chunkParagraphs(paras, v)).toThrow(InputError);
  }
});

test("chunker fingerprint: change the output and you must raise CHUNKER_VERSION", () => {
  const sample = [
    "Hắn nhìn ra ngoài cửa sổ, bầu trời Lam Tinh đã chìm vào Vĩnh Dạ. Thật sự kỳ quái! Ai đó đang gõ cửa?",
    "***",
    "Thần Minh không đáp; chỉ lặng im, rồi bước đi thật chậm, thật xa, qua những con phố vắng người và những ngôi nhà đã tắt đèn từ lâu.",
    "Một đoạn ngắn.",
  ].join("\n\n");
  const chunks = chunkParagraphs(splitParagraphs(cleanText(sample)), 80);
  const got = createHash("sha256").update(JSON.stringify(chunks.map((c) => [c.text, c.speak, c.pauseAfterMs]))).digest("hex");
  const EXPECTED = "407cf0f9a46ceaf579db029798c7414ec0d765aafb22eb1278d990af0a1ae8d5";
  expect(got, "chunkParagraphs đổi đầu ra: hãy tăng CHUNKER_VERSION rồi cập nhật EXPECTED").toBe(EXPECTED);
  expect(CHUNKER_VERSION).toBe(2);
});

test("paragraphEnds marks where each paragraph of the chunk ends", () => {
  const ends = (s: string, max: number) => chunkParagraphs(splitParagraphs(cleanText(s)), max).map((c) => [c.text, c.paragraphEnds]);
  expect(ends("Tên\n\nMột hai.\n\nBa bốn.", 100)).toEqual([["Tên.", [4]], ["Một hai. Ba bốn.", [8, 16]]]);
  expect(ends("Tên\n\nMột hai ba. Bốn năm sáu.", 12)).toEqual([["Tên.", [4]], ["Một hai ba.", []], ["Bốn năm sáu.", [12]]]);
  expect(ends("Tên\n\n***\n\nHết.", 100)[1]).toEqual(["***", []]);
});
