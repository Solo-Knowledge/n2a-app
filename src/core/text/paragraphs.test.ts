import { expect, test } from "vitest";
import { cleanText, splitParagraphs } from "./paragraphs";

test("cleanText normalizes to NFC", () => {
  const nfd = "Việt".normalize("NFD");
  expect(cleanText(nfd)).toBe("Việt".normalize("NFC"));
});

test("cleanText handles CRLF, spaces and control chars", () => {
  expect(cleanText("a  \t b\r\nc\x07")).toBe("a b\nc");
});

test("blank-line style", () => {
  const ps = splitParagraphs(cleanText('Chương 1: Mở đầu\n\n"Xin chào."\n\nHắn gật đầu.'));
  expect(ps.map((p) => p.kind)).toEqual(["heading", "text", "text"]);
  expect(ps.map((p) => p.text)).toEqual(["Chương 1: Mở đầu", '"Xin chào."', "Hắn gật đầu."]);
});

test("newline style", () => {
  const ps = splitParagraphs(cleanText("Câu một.\nCâu hai.\nCâu ba."));
  expect(ps.map((p) => p.text)).toEqual(["Câu một.", "Câu hai.", "Câu ba."]);
});

test("hard wrap joined", () => {
  const ps = splitParagraphs(cleanText("Hắn đi rất\nchậm về nhà.\nTrời mưa."));
  expect(ps.map((p) => p.text)).toEqual(["Hắn đi rất chậm về nhà.", "Trời mưa."]);
});

test("unpunctuated line then capital is not joined", () => {
  const ps = splitParagraphs(cleanText("Cấp bậc hiện tại: cấp 1, Bạo Thực Giả\nKỹ năng: Uống máu."));
  expect(ps).toHaveLength(2);
});

test("scene break", () => {
  expect(splitParagraphs(cleanText("A.\n\n* * *\n\nB."))[1]).toEqual({ text: "* * *", kind: "break" });
});

test("chapter heading mid file", () => {
  const ps = splitParagraphs(cleanText("Mở đầu.\n\nChương 2: Tiếp\n\nNội dung."));
  expect(ps.map((p) => p.kind)).toEqual(["heading", "heading", "text"]);
});

test("underscore line is a break", () => {
  expect(splitParagraphs(cleanText("A.\n\n______\n\nB."))[1]).toEqual({ text: "______", kind: "break" });
});

test("heading with a non-ASCII digit", () => {
  const ps = splitParagraphs(cleanText("Mở đầu.\n\nChương １: X\n\nY."));
  expect(ps.map((p) => p.kind)).toEqual(["heading", "heading", "text"]);
});

test("'chương' without a number is text", () => {
  const ps = splitParagraphs(cleanText("Mở đầu.\n\nchương mở\n\nY."));
  expect(ps[1]!.kind).toBe("text");
});

test("a line starting with any lowercase character joins the unfinished line, like Python's islower()", () => {
  for (const first of ["ª", "º", "ⅰ", "ⓐ", "ʰ", "đ"]) {
    expect(splitParagraphs(cleanText(`Hắn đi rất\n${first}bc về nhà.`))).toHaveLength(1);
  }
  expect(splitParagraphs(cleanText("Hắn đi rất\nVề nhà."))).toHaveLength(2);
  expect(splitParagraphs(cleanText("Hắn đi rất\n1 về nhà."))).toHaveLength(2);
});
