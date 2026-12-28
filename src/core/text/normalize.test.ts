import { expect, test } from "vitest";
import { chunkParagraphs } from "./chunker";
import { normalizeForSpeech } from "./normalize";
import { cleanText, splitParagraphs } from "./paragraphs";

const paras = (raw: string) => normalizeForSpeech(splitParagraphs(cleanText(raw)));
const spoken = (raw: string) => chunkParagraphs(paras(raw), 1000).map((c) => (c.speak ? c.text : `<${c.text}>`));

test.each(["...", "…", "......", ". . .", "“...”", "\"…\""])("a line of only %s is dropped, not a scene break", (dots) => {
  expect(spoken(`Tiêu đề\n\nHắn im lặng.\n${dots}\nTrời đã tối.`)).toEqual(["Tiêu đề.", "Hắn im lặng. Trời đã tối."]);
});

test.each(["————", "***", "* * *", "____", "---"])("%s stays a scene break", (mark) => {
  expect(spoken(`Tiêu đề\n\nHắn im lặng.\n${mark}\nTrời đã tối.`)).toEqual(["Tiêu đề.", "Hắn im lặng.", `<${mark}>`, "Trời đã tối."]);
});

test("a line ending with ':' is read on into the next one, without an added period", () => {
  expect(spoken("Tiêu đề\n\nNgười lữ khách thở dài:\n\n“Đi thôi.”\nHắn quay đi.")).toEqual([
    "Tiêu đề.",
    "Người lữ khách thở dài: “Đi thôi.” Hắn quay đi.",
  ]);
});

test("':' lines in a row, and a dropped '...' after ':', still reach the next text", () => {
  expect(paras("Tiêu đề\n\nHắn nói:\n...\nBa điều:\nMột là đi.").map((p) => p.text)).toEqual(["Tiêu đề", "Hắn nói: Ba điều: Một là đi."]);
});

test("':' does not swallow a scene break or a heading, and a heading ending with ':' stays alone", () => {
  const got = paras("Chương 1:\n\nHắn nói:\n***\nHết:\nChương 2: Mới\nNội dung.");
  expect(got.map((p) => [p.kind, p.text])).toEqual([
    ["heading", "Chương 1:"],
    ["text", "Hắn nói:"],
    ["break", "***"],
    ["text", "Hết:"],
    ["heading", "Chương 2: Mới"],
    ["text", "Nội dung."],
  ]);
});

test("ordinary text is unchanged and the input is not modified", () => {
  const input = splitParagraphs(cleanText("Tiêu đề\n\nHắn nói:\n“Ta… đi đây...”\nXong."));
  const before = structuredClone(input);
  normalizeForSpeech(input);
  expect(input).toEqual(before);
  expect(paras("Tiêu đề\n\nTa… đi đây...\nXong.").map((p) => p.text)).toEqual(["Tiêu đề", "Ta… đi đây...", "Xong."]);
});
