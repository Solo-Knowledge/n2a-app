import { describe, expect, test } from "vitest";
import { chapterFileName, deriveTitle, safeTitle, slugify, uniqueSlug, validateCustomSlug } from "./naming";

describe("slugify", () => {
  test("drops diacritics, đ → d, joins words with -", () => {
    expect(slugify("Đấu Phá Thương Khung")).toBe("dau-pha-thuong-khung");
    expect(slugify("  Tôi là ĐỨA   trẻ!! ")).toBe("toi-la-dua-tre");
  });
  test("no Latin letters or digits left → truyen", () => {
    expect(slugify("斗破苍穹")).toBe("truyen");
    expect(slugify("!!!")).toBe("truyen");
  });
  test("at most 40 characters, cut at a word boundary", () => {
    const s = slugify("Một hai ba bốn năm sáu bảy tám chín mười mười một mười hai");
    expect(s.length).toBeLessThanOrEqual(40);
    expect(s).toBe("mot-hai-ba-bon-nam-sau-bay-tam-chin-muoi");
    expect(slugify("a".repeat(60))).toBe("a".repeat(40));
  });
  test("duplicates get -2, -3 and stay within 40", () => {
    const taken = new Set(["abc", "abc-2"]);
    expect(uniqueSlug("abc", (s) => taken.has(s))).toBe("abc-3");
    const long = "a".repeat(40);
    expect(uniqueSlug(long, (s) => s === long)).toHaveLength(40);
  });
  test("custom slugs", () => {
    expect(() => validateCustomSlug("ok-1")).not.toThrow();
    for (const bad of ["Có Dấu", "a_b", "", "a".repeat(41)]) expect(() => validateCustomSlug(bad)).toThrow();
  });
});

describe("file names", () => {
  test("forbidden characters, trailing dots, reserved names, length", () => {
    expect(safeTitle('Chương 1: "Mở đầu"? <a>|b*')).toBe("Chương 1 Mở đầu a b");
    expect(safeTitle("Kết thúc...  ")).toBe("Kết thúc");
    expect(safeTitle("CON")).toBe("_CON");
    expect(safeTitle("com1")).toBe("_com1");
    expect(safeTitle("???")).toBe("chuong");
    expect(Array.from(safeTitle("ă".repeat(300))).length).toBeLessThanOrEqual(80);
    expect(chapterFileName(7, "Tên")).toBe("00007 - Tên");
  });
  test("names are NFC", () => {
    const nfd = "Ươ".normalize("NFD") + "ng";
    expect(safeTitle(nfd)).toBe(nfd.normalize("NFC"));
    expect(Array.from(chapterFileName(1, "x".repeat(500))).length).toBeLessThanOrEqual(8 + 80);
    expect(chapterFileName(1, '\u0001a/b\\c')).not.toMatch(/[\u0000-\u001f/\\]/);
  });
});

describe("deriveTitle", () => {
  test("first heading, else first non-empty line", () => {
    expect(deriveTitle("Chương 5: Gặp gỡ\n\nNội dung")).toBe("Chương 5: Gặp gỡ");
    expect(deriveTitle("\n\n  Dòng đầu tiên rất dài\n\nTiếp")).toBe("Dòng đầu tiên rất dài");
    expect(Array.from(deriveTitle("x".repeat(500))).length).toBeLessThanOrEqual(200);
  });
});

describe("tên thiết bị của Windows", () => {
  test("slugify tránh tên thiết bị", () => {
    for (const [n, want] of [["Con", "con-truyen"], ["NUL", "nul-truyen"], ["Aux", "aux-truyen"], ["COM1", "com1-truyen"], ["lpt9", "lpt9-truyen"]]) expect(slugify(n!)).toBe(want);
    expect(slugify("Con Gái")).toBe("con-gai");
    expect(slugify("Console")).toBe("console");
  });
  test("validateCustomSlug từ chối tên thiết bị", () => {
    expect(() => validateCustomSlug("nul")).toThrow();
    expect(() => validateCustomSlug("con-truyen")).not.toThrow();
  });
  test("uniqueSlug vẫn đúng quy tắc hậu tố", () => {
    expect(uniqueSlug("con-truyen", (s) => s === "con-truyen")).toBe("con-truyen-2");
  });
});
