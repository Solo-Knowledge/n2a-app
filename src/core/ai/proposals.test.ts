import { expect, test } from "vitest";
import { ProviderError } from "../providers/base";
import { FakeTextProvider } from "./fake";
import { PROPOSAL_MARK, parseProposals, proposalPrompt } from "./proposals";

const J = (items: unknown[]) => JSON.stringify({ items });
const ok = { n: 1, y: "doc", v: "A-thơ", chac: true };

test("plain, fenced, wrapped in words", () => {
  const want = [{ n: 1, action: "doc", value: "A-thơ", sure: true }];
  for (const s of [J([ok]), "```json\n" + J([ok]) + "\n```", `Đây là kết quả:\n${J([ok])}\nHết.`]) expect(parseProposals(s, [1])).toEqual(want);
});
test("bad entries are left out, the good ones stay", () => {
  const items = [{ ...ok, n: 9 }, ok, { ...ok, v: "khác" }, { n: 2, y: "xoa", v: "" }, { n: 3, y: "doc", v: "" }, "x", null, { n: 4, y: "giu", v: "" }];
  expect(parseProposals(J(items), [1, 2, 3, 4])).toEqual([{ n: 1, action: "doc", value: "A-thơ", sure: true }, { n: 4, action: "giu", value: "", sure: false }]);
});
test.each(["", "không có gì", '{"items": [', "[]"])("not the format: %j", (s) => expect(() => parseProposals(s, [1])).toThrow(ProviderError));
test("the prompt numbers the phrases, carries snippets and known readings", () => {
  const p = proposalPrompt({ name: "Truyện", items: [{ n: 7, kind: "la", phrase: "Arthur", snippets: ["…Arthur đi…"] }], known: [{ phrase: "Merlin", value: "Mơ-lin" }] });
  expect(p.startsWith(PROPOSAL_MARK)).toBe(true);
  for (const s of ["7", "Arthur", "…Arthur đi…", "Merlin", "Mơ-lin"]) expect(p).toContain(s);
});
test("fake provider answers by kind", async () => {
  const items = (["la", "viet-tat", "lap", "che"] as const).map((kind, i) => ({ n: i + 1, kind, phrase: "x", snippets: [] }));
  const out = await new FakeTextProvider().complete(proposalPrompt({ name: "T", items, known: [] }));
  expect(parseProposals(out, [1, 2, 3, 4])).toEqual([
    { n: 1, action: "doc", value: "đọc giả", sure: true },
    { n: 2, action: "doc", value: "tắt giả", sure: false },
    { n: 3, action: "cat", value: "", sure: true },
    { n: 4, action: "giu", value: "", sure: false },
  ]);
});
