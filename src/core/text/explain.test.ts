import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { traceSpeech } from "./explain";
import { NO_RULES, type RuleSet } from "./rules";
import { autoSpeech } from "./speech";

const rules: RuleSet = { ...NO_RULES, builtinCuts: true, builtinMasks: true };
const CASES: string[] = [
  "Tiêu đề\n\nĐi thôi", "Tiêu đề.\n\nĐi thôi.", "T.\n\nHắn đi,\nrồi dừng.", "T.\n\nHắn nói:\n\n“Đi thôi.”", "T.\n\n...\n\nXong.",
  "T.\n\nHắn th* d*c.", "T.\n\nXong. Truyện Sắc Hiệp – http://truyenfull.vn", "T.\n\nHắn th* d*c,\nrồi dừng", "T.\n\nĐi   thôi.", "",
  "T.\n\nHắn nói:\n\n...\n\n“Đi thôi.”", "Hắn nói:\n...\nHắn nói:\n…\n***\n", "...\n\n...",
];

test("dấu chấm cuối", () => {
  expect(traceSpeech("Tiêu đề\n\nĐi thôi", rules).lines).toEqual([{ text: "Tiêu đề.", reasons: ["ket-cau"] }, { text: "Đi thôi.", reasons: ["ket-cau"] }]);
});
test("dòng giữ nguyên", () => {
  const t = traceSpeech("Tiêu đề.\n\nĐi thôi.", rules);
  expect(t.lines.map((l) => l.reasons)).toEqual([[], []]);
  expect(t.dropped).toEqual([]);
});
test("nối dòng", () => {
  expect(traceSpeech("T.\n\nHắn đi,\nrồi dừng.", rules).lines[1]).toEqual({ text: "Hắn đi, rồi dừng.", reasons: ["noi-dong"] });
});
test("nối sau :", () => {
  expect(traceSpeech("T.\n\nHắn nói:\n\n“Đi thôi.”", rules).lines[1]!.reasons).toEqual(["noi-hai-cham"]);
});
test("bỏ dòng chấm", () => {
  expect(traceSpeech("T.\n\n...\n\nXong.", rules).dropped).toEqual([{ before: 1, count: 1, reasons: ["cham"] }]);
});
test("từ bị che", () => {
  expect(traceSpeech("T.\n\nHắn th* d*c.", rules).lines[1]).toEqual({ text: "Hắn thở dốc.", reasons: ["che"] });
});
test("cắt cuối dòng", () => {
  expect(traceSpeech("T.\n\nXong. Truyện Sắc Hiệp – http://truyenfull.vn", rules).lines[1]).toEqual({ text: "Xong.", reasons: ["cat"] });
});
test("cắt cả dòng đầu, cả dòng cuối", () => {
  const r: RuleSet = { ...NO_RULES, story: [{ kind: "cat", pattern: "abc xyz", replacement: "" }] };
  expect(traceSpeech("abc xyz\n\nT.\n\nabc xyz", r).dropped).toEqual([
    { before: 0, count: 1, reasons: ["cat"] }, { before: 1, count: 1, reasons: ["cat"] }]);
});
test("thay", () => {
  const r: RuleSet = { ...NO_RULES, story: [{ kind: "thay", pattern: "A+", replacement: "A cộng" }] };
  expect(traceSpeech("T.\n\nLoại A+ đây.", r).lines[1]!.reasons).toEqual(["thay"]);
});
test("nhiều lý do", () => {
  expect(traceSpeech("T.\n\nHắn th* d*c,\nrồi dừng", rules).lines[1]!.reasons).toEqual(["che", "noi-dong", "ket-cau"]);
});
test("khoảng trắng", () => {
  expect(traceSpeech("T.\n\nĐi   thôi.", rules).lines[1]!.reasons).toEqual(["khac"]);
});
test("dòng bị bỏ nằm giữa đoạn được nối: vẫn nêu đủ lý do, dòng khác không mất lý do", () => {
  const t = traceSpeech("T\n\nHắn nói:\n\n...\n\n“Đi thôi.”\n\nHắn th* d*c.", rules);
  expect(t).toEqual({
    lines: [{ text: "T.", reasons: ["ket-cau"] }, { text: "Hắn nói: “Đi thôi.”", reasons: ["cham", "noi-hai-cham"] }, { text: "Hắn thở dốc.", reasons: ["che"] }],
    dropped: [],
  });
  const cut: RuleSet = { ...NO_RULES, story: [{ kind: "cat", pattern: "abc xyz", replacement: "" }] };
  expect(traceSpeech("T.\n\nHắn nói:\n\nabc xyz\n\n“Đi thôi.”", cut).lines[1]!.reasons).toEqual(["cat", "noi-hai-cham"]);
});
test("thay làm rỗng cả dòng: lý do là thay từ", () => {
  const r: RuleSet = { ...NO_RULES, story: [{ kind: "thay", pattern: "Quảng cáo", replacement: "" }] };
  expect(traceSpeech("T.\n\nQuảng cáo\n\nXong.", r).dropped).toEqual([{ before: 1, count: 1, reasons: ["thay"] }]);
});
test("dòng rỗng", () => {
  expect(traceSpeech("", rules)).toEqual({ lines: [], dropped: [] });
});

test("luôn khớp autoSpeech", () => {
  const dir = join(__dirname, "fixtures");
  const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : e.name.endsWith(".txt") ? [join(d, e.name)] : []));
  const raws = [...CASES, ...files(dir).map((f) => readFileSync(f, "utf8"))];
  for (const raw of [...raws, ...raws.map((r) => r.replace(/\n\n/g, "\n"))]) {
    expect(traceSpeech(raw, rules).lines.map((l) => l.text)).toEqual(autoSpeech(raw, rules));
  }
});
