import { expect, test } from "vitest";
import { isVietnameseSyllable } from "./syllable";

const YES = "a à ạ em anh nghiêng khuỷu quyết quốc gì giếng giặt giữ hoà hòa thuý thúy khoẻ khỏe ngoằn ngoèo nghuệch xoong ươn rượu hươu khuya yêu ý uỷ loè đọc cách thịch oẳn".split(" ");
const NO = "Arthur đựơc HP kg Smith wow jack khôngg nghanh kách đọng2 mạng1 aa cánǵ cat bat sêc".split(" ");

test.each(YES)("%s is a syllable", (w) => {
  expect(isVietnameseSyllable(w)).toBe(true);
  expect(isVietnameseSyllable(w.toUpperCase())).toBe(true);
});
test.each(NO)("%s is not", (w) => expect(isVietnameseSyllable(w)).toBe(false));

test("a decomposed word is read the same as a composed one", () => {
  expect(isVietnameseSyllable("nghiêng".normalize("NFD"))).toBe(true);
  expect(isVietnameseSyllable("")).toBe(false);
});
