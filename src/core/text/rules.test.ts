import { expect, test } from "vitest";
import { BUILTIN_MASKS } from "./builtin-rules";
import { applyRules, cutSuffix, findIssues, fitsMask, NO_RULES, openText, type RuleSet } from "./rules";

const R: RuleSet = { ...NO_RULES, builtinCuts: true, builtinMasks: true };

test.each([
  "Nguồn truyện: Truyện FULL", "Nguồn: http://truyenfull.vn",
  "Đọc Truyện Kiếm Hiệp Hay Nhất: http://truyenfull.vn", "Đọc Truyện Online Tại http://truyenfull.vn",
  "Bạn đang đọc truyện được lấy tại Truyenyy chấm cơm.", "Bạn đang đọc truyện được copy tại Truyện FULL",
  "Truyện Sắc Hiệp – http://truyenfull.vn", "Truyện Tiên Hiệp – Truyện FULL",
])("cuts %s after a finished sentence and alone, nothing else", (wm) => {
  expect(applyRules(`Đoạn giả số 1. ${wm}`, R)).toBe("Đoạn giả số 1.");
  expect(applyRules(`“Đoạn giả!” ${wm}`, R)).toBe("“Đoạn giả!”");
  expect(applyRules(`Đoạn giả số 1.\n${wm}\nĐoạn giả số 2.`, R)).toBe("Đoạn giả số 1.\n\nĐoạn giả số 2.");
  expect(applyRules(`Đoạn giả. ${wm}`, NO_RULES)).toBe(`Đoạn giả. ${wm}`);
});
test.each([
  "Hắn hỏi. Nguồn: sức mạnh của hắn.", "Đoạn giả. Bạn đang đọc truyện gì thế?",
  "Hắn mở http://truyenfull.vn rồi đọc tiếp.", "Truyện FULL là gì? Hắn không biết.",
])("keeps real text: %s", (t) => expect(applyRules(t, R)).toBe(t));

test.each([
  ["Tiếng th* d*c vang lên.", "Tiếng thở dốc vang lên."],
  ["Th* d*c, hắn g**t ch*t nó.", "Thở dốc, hắn giết chết nó."],
  ["đá hoa c**ng cứng", "đá hoa cương cứng"], // a neighbour that is not masked
  ["ức h**p, đây", "ức hiếp, đây"],
])("%s", (a, b) => expect(applyRules(a, R)).toBe(b));
test.each(["liễu diệp đao*, thế", "***", "************", "2*3"])("not a masked word: %s", (t) => {
  expect(applyRules(t, R)).toBe(t);
  expect(findIssues([t], R)).toEqual([]);
});
test("a story phrase wins over the source; two answers in one level are only suggested", () => {
  const che = (pattern: string) => ({ kind: "che" as const, pattern, replacement: "" });
  const two = { ...NO_RULES, source: [che("chết"), che("chút")] };
  expect(applyRules("một ch*t", two)).toBe("một ch*t");
  expect(findIssues(["một ch*t"], two)).toMatchObject([{ kind: "che", line: 0, phrase: "ch*t", suggestions: ["chết", "chút"] }]);
  expect(applyRules("một ch*t", { ...two, story: [che("chặt")] })).toBe("một chặt");
});

const RUNS = [
  "b**n th**", "g**t ch*t", "h**p", "l*n đ*nh", "ch* k*n", "v**t v*", "k*ch th*ch", "c*m v**", "đ**m", "th* d*c", "b*n r*",
  "l*t tr*n", "c**ng c*ng", "đ*ng q**n", "l**m l**m", "kh*ng b*", "c*ng tr**ng", "l* m*ng", "k** r*n", "th* t*c", "tr*n tr**ng", "th*n d***",
];
test("every one of the 22 built-in phrases is restored", () => {
  expect(RUNS).toHaveLength(22);
  RUNS.forEach((run, i) => {
    expect(fitsMask(run, BUILTIN_MASKS[i]!)).toBe(true);
    expect(applyRules(run, R)).toBe(BUILTIN_MASKS[i]);
    expect(applyRules(`Đoạn giả ${run} xong.`, R)).toBe(`Đoạn giả ${BUILTIN_MASKS[i]} xong.`);
  });
});

const thay = (pattern: string, replacement: string) => ({ kind: "thay" as const, pattern, replacement });
test("whole words, case kept, levels in order, the story replaces the source's rule", () => {
  expect(applyRules("Lí và Líu, lí", { ...NO_RULES, story: [thay("Lí", "Lý")] })).toBe("Lý và Líu, lí");
  expect(applyRules("50% (a.b)", { ...NO_RULES, provider: [thay("%", " phần trăm"), thay("(a.b)", "x")] })).toBe("50 phần trăm x");
  expect(applyRules("abc aXb", { ...NO_RULES, story: [thay("a.b", "z")] })).toBe("abc aXb");
  expect(applyRules("A", { ...NO_RULES, source: [thay("A", "B")], story: [thay("A", "C")] })).toBe("C");
  expect(applyRules("K*n đáo", { ...NO_RULES, story: [thay("k*n", "kín kẽ")] })).toBe("Kín kẽ đáo"); // a masked pattern ignores case
  expect(applyRules("a b", { ...NO_RULES, story: [thay("a", "$&$&")] })).toBe("$&$& b");
});
test("a cut added by hand: end of line, any case and spacing, never inside a word", () => {
  const cut = { ...NO_RULES, source: [{ kind: "cat" as const, pattern: "Đọc nhanh tại abc.xyz", replacement: "" }] };
  expect(applyRules("Đoạn giả – đọc  nhanh tại ABC.xyz", cut)).toBe("Đoạn giả –");
  expect(applyRules("Đọc nhanh tại abc.xyz nhé", cut)).toBe("Đọc nhanh tại abc.xyz nhé");
  expect(applyRules("Đọc nhanh tại abcxxyz", cut)).toBe("Đọc nhanh tại abcxxyz");
});

test("finds what is left, skips what was ignored", () => {
  const lines = ["Đoạn giả nh*c nh*i thôi.", "Hắn n�i.", "※※� ��※", "Hắn đi. Đọc nhanh tại www.abc.xyz"];
  expect(findIssues(lines, R).map((i) => [i.line, i.kind, i.phrase])).toEqual([
    [0, "che", "nh*c nh*i"], [1, "hong", "n�i"], [3, "rac", "Đọc nhanh tại www.abc.xyz"],
  ]);
  expect(findIssues(lines, { ...R, ignored: ["nh*c nh*i"] })).toHaveLength(2);
  expect(findIssues(lines, R)[0]!.key).toBe("nh*c nh*i");
});

test("odd patterns never throw and match literally", () => {
  const cut = (pattern: string) => ({ ...NO_RULES, source: [{ kind: "cat" as const, pattern, replacement: "" }] });
  for (const p of ["a-b", "a\\b", "a[b", "a|b", "(x", "a]", "{1}"]) {
    expect(applyRules(`Đoạn giả ${p}`, cut(p))).toBe("Đoạn giả");
    expect(applyRules(`xx ${p} yy`, { ...NO_RULES, story: [thay(p, "Z")] })).toBe("xx Z yy");
  }
  expect(applyRules("a|b", { ...NO_RULES, story: [thay("a", "Z")] })).toBe("Z|b");
  expect(applyRules("Hắn  đi", { ...NO_RULES, story: [thay("   ", "Z"), thay("", "Z")], source: [{ kind: "cat", pattern: " ", replacement: "" }] })).toBe("Hắn  đi");
  expect(applyRules("xóa đi", { ...NO_RULES, story: [thay("xóa ", "")] })).toBe(" đi"); // empty replacement; pattern is trimmed
});
test("an ambiguous story phrase falls through to the source level", () => {
  const che = (pattern: string) => ({ kind: "che" as const, pattern, replacement: "" });
  expect(applyRules("một ch*t", { ...NO_RULES, story: [che("chết"), che("chút")], source: [che("chặt")] })).toBe("một chặt");
});

test("a cut also matches the closing punctuation the reading adds, and cutSuffix keeps to one source line", () => {
  const cut = (pattern: string) => ({ ...NO_RULES, source: [{ kind: "cat" as const, pattern, replacement: "" }] });
  expect(applyRules("Đoạn giả số 1. Đọc nhanh tại www.abc.xyz", cut("Đọc nhanh tại www.abc.xyz."))).toBe("Đoạn giả số 1.");
  expect(applyRules("Đoạn giả số 1. Đọc nhanh tại www.abc.xyz.", cut("Đọc nhanh tại www.abc.xyz"))).toBe("Đoạn giả số 1.");
  expect(cutSuffix("Đoạn giả số 1\nĐọc nhanh tại www.abc.xyz", "Đoạn giả số 1. Đọc nhanh tại www.abc.xyz.")).toBe("Đọc nhanh tại www.abc.xyz.");
  expect(cutSuffix("Đoạn giả số 1. Đọc nhanh tại www.abc.xyz", "Đoạn giả số 1. Đọc nhanh tại www.abc.xyz.")).toBe("Đoạn giả số 1. Đọc nhanh tại www.abc.xyz.");
});

const che = (pattern: string) => ({ kind: "che" as const, pattern, replacement: "" });
test("the most specific level wins for the same phrase", () => {
  const all = { ...NO_RULES, global: [thay("A", "1")], source: [thay("A", "2")], provider: [thay("A", "3")], story: [thay("A", "4")] };
  expect(applyRules("A", all)).toBe("4");
  expect(applyRules("A", { ...all, story: [] })).toBe("3");
  expect(applyRules("A", { ...all, story: [], provider: [] })).toBe("2");
  expect(applyRules("A", { ...all, story: [], provider: [], source: [] })).toBe("1");
});
test("replaced text is never replaced again", () => {
  expect(applyRules("5%", { ...NO_RULES, story: [thay("%", " phân")], global: [thay("phân", "x"), thay("%", "y")] })).toBe("5 phân");
  expect(applyRules("a b", { ...NO_RULES, global: [thay("a", "b"), thay("b", "a")] })).toBe("b a");
});
test("overlapping phrases: the level first, then the longer phrase", () => {
  expect(applyRules("A Mạc Lí", { ...NO_RULES, global: [thay("A Mạc Lí", "dài")], story: [thay("Mạc", "ngắn")] })).toBe("A ngắn Lí");
  expect(applyRules("A Mạc Lí", { ...NO_RULES, global: [thay("Mạc", "ngắn"), thay("A Mạc Lí", "dài")] })).toBe("dài");
});
test("masks: story, then source, then the shared ones with the built-in table", () => {
  expect(applyRules("ch*t", { ...NO_RULES, source: [che("chút")], global: [che("chết")] })).toBe("chút");
  expect(applyRules("ch*t", { ...NO_RULES, global: [che("chết"), che("chút")] })).toBe("ch*t");
});
test("cuts add up from every level", () => {
  const cut = (pattern: string) => ({ kind: "cat" as const, pattern, replacement: "" });
  expect(applyRules("Hết. Tin một\nXong. Tin hai", { ...NO_RULES, global: [cut("Tin một")], story: [cut("Tin hai")] })).toBe("Hết.\nXong.");
});
test("openText: after cuts and masks, before the thay rules; free marks what a thay rule takes", () => {
  const r: RuleSet = { ...R, story: [thay("Mạc", "ngắn"), thay("x", "Mạc")] };
  const cleaned = "Tiếng th* d*c, Mạc nghe x.\nTruyện Tiên Hiệp – Truyện FULL";
  const { text, free } = openText(cleaned, r);
  expect(text).toBe("Tiếng thở dốc, Mạc nghe x.\n");
  expect(free).toBe("Tiếng thở dốc,  nghe .\n");
  expect(applyRules(cleaned, r)).toBe("Tiếng thở dốc, ngắn nghe Mạc.\n");
});
