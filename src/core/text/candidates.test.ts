import { expect, test } from "vitest";
import { type Candidate, CandidateCollector } from "./candidates";
import { cleanText } from "./paragraphs";
import { applyRules, NO_RULES, openText, type RuleSet, type TextRule } from "./rules";

const got = (chapters: string[], rules = NO_RULES) => {
  const c = new CandidateCollector(rules);
  chapters.forEach((t, i) => c.add(i + 1, cleanText(t)));
  return c.result();
};
const brief = (cs: Candidate[]) => cs.map((x) => [x.kind, x.phrase, x.count, x.chapters]);

test("foreign names, joined when they stand together", () => {
  expect(brief(got(["Hắn gặp Arthur Pendragon. Arthur cười.", "Arthur đi."]))).toEqual([["la", "Arthur", 2, 2], ["la", "Arthur Pendragon", 1, 1]]);
});
test("abbreviations, symbols", () => {
  expect(brief(got(["Mất 50% HP, còn 20% HP. Xe chạy 30 km/h. ANH ơi, nặng 5kg."])).sort()).toEqual([["ky-hieu", "%", 2, 1], ["ky-hieu", "km/h", 1, 1], ["viet-tat", "HP", 2, 1]].sort());
});
test("a flagged phrase comes first, an ignored one does not come", () => {
  const t = "Arthur và Arthur thấy nh*c nh*i.";
  expect(got([t])[0]).toMatchObject({ kind: "che", phrase: "nh*c nh*i", count: 1 });
  expect(got([t], { ...NO_RULES, ignored: ["nh*c nh*i"] }).map((x) => x.phrase)).toEqual(["Arthur"]);
});
test("what an existing rule handles, or writes, is not collected", () => {
  const r: RuleSet = { ...NO_RULES, global: [{ kind: "thay", pattern: "Arthur", replacement: "Akthur" }] };
  expect(got(["Arthur đi."], r)).toEqual([]);
});
test("a line repeated in 5 chapters, not in 4, not a heading", () => {
  const L = "Mời bạn ghé đọc";
  const ch = (n: number) => Array.from({ length: n }, (_, i) => `Chương 1: Tên\n\nĐoạn giả số ${i}.\n\n${L}`);
  expect(brief(got(ch(5)))).toEqual([["lap", L, 5, 5]]);
  expect(got(ch(4))).toEqual([]);
});
test("every candidate can be changed by a new story rule, on its own first snippet", () => {
  const text = "Arthur mất 50% HP.\nXe 30 km/h, hạng A+, 30°C.\nHắn nh*c nh*i đựơc.";
  const cs = got([text]);
  expect(cs.map((c) => c.phrase).sort()).toEqual(["%", "A+", "Arthur", "HP", "km/h", "nh*c nh*i", "°C", "đựơc"].sort());
  for (const c of cs) {
    const rule: TextRule = { kind: "thay", pattern: c.phrase, replacement: "giả" };
    expect(applyRules(c.snippets[0]!, { ...NO_RULES, story: [rule] })).not.toBe(c.snippets[0]);
  }
});
test("openText marks only what an existing thay rule takes", () => {
  const { text, free } = openText("A+ và B", { ...NO_RULES, story: [{ kind: "thay", pattern: "A+", replacement: "x" }] });
  expect([text, free]).toEqual(["A+ và B", " và B"]);
});

test("snippets come from different chapters first, at most 3", () => {
  const one = "Arthur đi.\nArthur về.\nArthur ngủ.\nArthur ăn.";
  const c = got([one, "Hôm nay Arthur cười."]).find((x) => x.phrase === "Arthur")!;
  expect(c.count).toBe(5);
  expect(c.snippets).toHaveLength(3);
  expect(c.snippets.some((s) => s.includes("cười"))).toBe(true);
});
test("web addresses, words with digits and cut lines are left out", () => {
  const r: RuleSet = { ...NO_RULES, story: [{ kind: "cat", pattern: "Ghé Truyenxyz", replacement: "" }] };
  const line = "Vào www.abc.com/x?a=1 hoặc gửi a@b.vn nhé.";
  expect(brief(got([`${line}\nNặng 5kg, mạng1.\nGhé Truyenxyz`], r))).toEqual([["rac", line, 1, 1]]); // only the "Cần xem" watermark
  expect(got(["Gửi a@b.vn nhé, xem abc.com/x."])).toEqual([]);
});
