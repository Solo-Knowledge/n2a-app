import { expect, test } from "vitest";
import { matchLines } from "./lcs";
import { normalizeForSpeech } from "./normalize";
import { cleanText, splitParagraphs } from "./paragraphs";
import { DEFAULT_READING, NO_RULES, type ReadingOpts } from "./rules";
import { autoSpeech, handEdits, joinSpeech, mergeSpeech, speechLines, speechParagraphs, undoHandEdit } from "./speech";

const L = (s: string) => s.split(" ");
const merged = (base: string, mine: string, fresh: string) => mergeSpeech(L(base), L(mine), L(fresh));

test("matchLines pairs equal lines in order", () => {
  expect(matchLines(L("a b c d"), L("a x c d"))).toEqual([0, -1, 2, 3]);
  expect(matchLines([], L("a"))).toEqual([]);
  expect(matchLines(L("a b"), [])).toEqual([-1, -1]);
});

test("autoSpeech is what is sent: normalized, one paragraph per line, sentences closed", () => {
  expect(autoSpeech("Tiêu đề\n\nHắn nói:\n“Đi.”\n...\nHậu viện\n————\nHết.")).toEqual(["Tiêu đề.", "Hắn nói: “Đi.”", "Hậu viện.", "————", "Hết."]);
});

test("speechParagraphs keeps every line as typed: no joining, no dropping", () => {
  expect(speechParagraphs(["Tiêu đề.", "Hắn nói:", "“Đi.”", "...", "Chương 2: Mới"]).map((p) => p.kind)).toEqual(["heading", "text", "text", "break", "heading"]);
});

test("speechLines ignores blank lines and cleans like the source text", () => {
  expect(speechLines("a  b\r\n\r\n  c \n")).toEqual(["a b", "c"]);
  expect(speechLines(joinSpeech(["a", "b"], true))).toEqual(["a", "b"]);
});

test("no hand edit: the fresh text wins; no fresh change: the hand edit wins", () => {
  expect(merged("a b c", "a b c", "a x c").lines).toEqual(L("a x c"));
  expect(merged("a b c", "a X Y c", "a b c")).toEqual({ lines: L("a X Y c"), conflicts: [] });
});

test("edits in different places are both kept, also right next to each other", () => {
  expect(merged("a b c d", "a B c d", "a b c n d")).toEqual({ lines: L("a B c n d"), conflicts: [] });
  expect(merged("a b c d", "a B c d", "a b C d")).toEqual({ lines: L("a B C d"), conflicts: [] });
  expect(merged("a b c", "a B1 B2 c", "a n b c")).toEqual({ lines: L("a n B1 B2 c"), conflicts: [] });
  expect(merged("a b", "a b z", "n a b")).toEqual({ lines: L("n a b z"), conflicts: [] });
});

test("the same change on both sides is applied once", () => {
  expect(merged("a b c", "a x c", "a x c")).toEqual({ lines: L("a x c"), conflicts: [] });
  expect(merged("a c", "a n c", "a n c")).toEqual({ lines: L("a n c"), conflicts: [] });
});

test("a changed paragraph that was edited by hand: the edit stays and the conflict is reported", () => {
  const r = mergeSpeech(["đầu.", "Hắn nói: “Đi thôi.”", "cuối."], ["đầu.", "Hắn nói:", "“Đi thôi.”", "cuối."], ["đầu.", "Hắn khẽ nói: “Đi thôi.”", "cuối."]);
  expect(r.lines).toEqual(["đầu.", "Hắn nói:", "“Đi thôi.”", "cuối."]);
  expect(r.conflicts).toEqual([{ mine: ["Hắn nói:", "“Đi thôi.”"], fresh: ["Hắn khẽ nói: “Đi thôi.”"], kept: "mine", after: "đầu." }]);
});

test("a chapter whose content was replaced is never read from the old text", () => {
  const r = mergeSpeech(["Một hai ba.", "Bốn năm sáu."], ["Một hai ba.", "Bốn", "năm sáu."], ["Trời mưa.", "Gió thổi mạnh.", "Hết chuyện."]);
  expect(r.lines).toEqual(["Trời mưa.", "Gió thổi mạnh.", "Hết chuyện."]);
  expect(r.conflicts).toHaveLength(1);
  expect(r.conflicts[0]!.kept).toBe("fresh");
});

test("neighbours of an edited paragraph always follow the fresh text", () => {
  const r = mergeSpeech(["a một.", "b hai.", "c ba."], ["a một.", "b hai sửa.", "c ba."], ["a một mới.", "b hai mới.", "c ba mới."]);
  expect(r.lines).toEqual(["a một mới.", "b hai sửa.", "c ba mới."]);
  expect(r.conflicts).toHaveLength(1);
});

test("random merges: without overlap nothing is lost, and merging with an unchanged side is the identity", () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const mutate = (b: string[], tag: string) => b.flatMap((x, i) => (rnd(6) === 0 ? [] : rnd(5) === 0 ? [`${x} ${tag}${i}`] : rnd(7) === 0 ? [x, `${tag}+${i}`] : [x]));
  for (let k = 0; k < 300; k++) {
    const base = Array.from({ length: rnd(12) }, (_, i) => `d${i}`);
    const a = mutate(base, "m"), b = mutate(base, "f");
    expect(mergeSpeech(base, a, base)).toEqual({ lines: a, conflicts: [] });
    expect(mergeSpeech(base, base, b)).toEqual({ lines: b, conflicts: [] });
    const r = mergeSpeech(base, a, b);
    const shown = new Set([...r.lines, ...r.conflicts.flatMap((c) => [...c.mine, ...c.fresh])]);
    for (const x of [...a, ...b]) if (!base.includes(x)) expect(shown.has(x)).toBe(true);
  }
});

test("handEdits counts places, not lines; neighbours changed in place count one by one", () => {
  expect(handEdits(L("a b c d"), L("a b c d"))).toHaveLength(0);
  expect(handEdits(L("a b c d"), L("a B1 B2 c"))).toHaveLength(2);
  expect(handEdits(L("a b c d"), L("a B C d"))).toHaveLength(2);
});

test("rules run before the automatic reading; a line that was only a watermark leaves no trace", () => {
  const raw = "Đoạn giả số 1\n\n…. Nguồn: http://truyenfull.vn\n\nTiếng th* d*c";
  expect(autoSpeech(raw, { ...NO_RULES, builtinCuts: true, builtinMasks: true })).toEqual(["Đoạn giả số 1.", "Tiếng thở dốc."]);
});
test("reading lines give the same paragraphs as the plain pipeline", () => {
  const raw = "Tiêu đề\n\nHắn nói:\n“Đi.”\n...\nChương 2: Tên\n————\nHết";
  const plain = normalizeForSpeech(splitParagraphs(cleanText(raw)));
  expect(speechParagraphs(autoSpeech(raw)).map((p) => p.kind)).toEqual(plain.map((p) => p.kind));
});

const RAW = "Tiêu đề\n\nHắn nói:\n“Đi.”\n...\nHậu viện\nrất rộng.";
const read = (o: Partial<ReadingOpts>) => autoSpeech(RAW, { ...NO_RULES, reading: { ...DEFAULT_READING, ...o } });
test("each reading switch turns off its own step only", () => {
  expect(read({})).toEqual(["Tiêu đề.", "Hắn nói: “Đi.”", "Hậu viện rất rộng."]);
  expect(read({ dots: false })).toEqual(["Tiêu đề.", "Hắn nói: “Đi.”", "...", "Hậu viện rất rộng."]);
  expect(read({ colon: false })).toEqual(["Tiêu đề.", "Hắn nói:.", "“Đi.”", "Hậu viện rất rộng."]);
  expect(read({ lines: false })).toEqual(["Tiêu đề.", "Hắn nói: “Đi.”", "Hậu viện.", "rất rộng."]);
});
test("a kept line of dots is read as a change of scene", () => {
  expect(speechParagraphs(read({ dots: false })).map((p) => p.kind)).toEqual(["heading", "text", "break", "text"]);
});

test("handEdits lists each place; undoHandEdit removes only one", () => {
  const base = ["a.", "b.", "c.", "d."];
  expect(handEdits(base, ["a.", "B.", "C.", "d."])).toEqual([
    { from: 1, to: 2, at: 1, lines: ["B."] }, { from: 2, to: 3, at: 2, lines: ["C."] }]);
  expect(handEdits(base, ["a.", "c.", "d.", "e."])).toEqual([
    { from: 1, to: 2, at: 1, lines: [] }, { from: 4, to: 4, at: 3, lines: ["e."] }]);
  expect(undoHandEdit(base, ["a.", "B.", "C.", "d."], { from: 1, to: 2, at: 1, lines: ["B."] })).toEqual(["a.", "b.", "C.", "d."]);
  expect(undoHandEdit(base, ["a.", "c.", "d.", "e."], { from: 1, to: 2, at: 1, lines: [] })).toEqual(["a.", "b.", "c.", "d.", "e."]);
  const mine = ["a.", "x.", "y.", "z.", "d.", "e."];
  let cur = mine;
  for (const e of handEdits(base, mine).reverse()) cur = undoHandEdit(base, cur, e);
  expect(cur).toEqual(base);
});
