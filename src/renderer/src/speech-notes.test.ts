import { expect, test } from "vitest";
import type { SpeechTrace } from "../../core/text/explain";
import { speechNotes } from "./speech-notes";

const trace = (lines: [string, ...string[]][], dropped: SpeechTrace["dropped"] = []): SpeechTrace => ({
  lines: lines.map(([text, ...r]) => ({ text, reasons: r as never })),
  dropped,
});
const texts = (t: SpeechTrace) => t.lines.map((l) => l.text);

test("lý do tự động và đoạn bị bỏ", () => {
  const t = trace([["A."], ["B.", "noi-dong"], ["C."]], [{ before: 1, count: 1, reasons: ["cham"] }, { before: 3, count: 3, reasons: ["cat", "cham"] }]);
  expect(speechNotes(t, texts(t))).toEqual([
    { kind: "cut", before: 1, text: "Không đọc đoạn này · Bỏ dòng chỉ có dấu chấm" },
    { kind: "auto", line: 1, text: "Nối dòng bị ngắt giữa câu" },
    { kind: "cut", before: 3, text: "Không đọc 3 đoạn này · Cắt dòng rác · Bỏ dòng chỉ có dấu chấm" },
  ]);
});

test("dòng sửa tay chỉ có chú thích sửa tay", () => {
  const t = trace([["A."], ["B.", "ket-cau"], ["C."]]);
  const notes = speechNotes(t, ["A.", "B sửa.", "C."]);
  expect(notes).toEqual([{ kind: "hand", line: 1, edit: { from: 1, to: 2, at: 1, lines: ["B sửa."] } }]);
});

test("xoá một dòng", () => {
  const t = trace([["A."], ["B."], ["C."]]);
  const notes = speechNotes(t, ["A.", "C."]);
  expect(notes).toEqual([{ kind: "cut", before: 1, text: "Không đọc đoạn này · Sửa tay", edit: { from: 1, to: 2, at: 1, lines: [] } }]);
});

test("chỉ số theo mine khi có dòng thêm phía trước", () => {
  const t = trace([["A."], ["B.", "thay"], ["C."]], [{ before: 3, count: 1, reasons: ["cat"] }]);
  const notes = speechNotes(t, ["X.", "Y.", "A.", "B.", "C."]);
  expect(notes.map((n) => n.kind)).toEqual(["hand", "auto", "cut"]);
  expect(notes[0]).toMatchObject({ kind: "hand", line: 1 });
  expect(notes[1]).toMatchObject({ kind: "auto", line: 3 });
  expect(notes[2]).toMatchObject({ kind: "cut", before: 5 });
});

test("đoạn bị bỏ ở cuối: before = mine.length", () => {
  const t = trace([["A."], ["B."]], [{ before: 2, count: 1, reasons: ["cat"] }]);
  expect(speechNotes(t, ["A.", "B."])).toEqual([{ kind: "cut", before: 2, text: "Không đọc đoạn này · Cắt dòng rác" }]);
});

test("một dòng tách thành hai", () => {
  const t = trace([["A."], ["B C."]]);
  const notes = speechNotes(t, ["A.", "B", "C."]);
  expect(notes).toEqual([{ kind: "hand", line: 2, edit: { from: 1, to: 2, at: 1, lines: ["B", "C."] } }]);
});

test("dòng thêm ngay trước một dòng có lý do: chú thích vẫn ở dòng của nó", () => {
  const t = trace([["A.", "thay"], ["B."]]);
  const notes = speechNotes(t, ["X.", "A.", "B."]);
  expect(notes.map((n) => n.kind)).toEqual(["hand", "auto"]);
  expect(notes[0]).toMatchObject({ kind: "hand", line: 0 });
  expect(notes[1]).toMatchObject({ kind: "auto", line: 1 });
});
