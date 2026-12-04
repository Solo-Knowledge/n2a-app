// Slugs, file names and chapter titles (spec 3.2).
import { InputError } from "../text/loader";
import { cleanText, splitParagraphs } from "../text/paragraphs";

export const SLUG_MAX = 40;
export const TITLE_FILE_MAX = 80;
const FORBIDDEN = /[<>:"/\\|?*\p{Cc}]/gu;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** A Windows device name (`con`, `nul`, `com1`...): a folder with this name breaks on Windows. */
export function isReservedName(s: string): boolean {
  return RESERVED.test(s);
}

const cp = (s: string) => Array.from(s);
const cut = (s: string, n: number) => cp(s).slice(0, n).join("");

export function slugify(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[đĐ]/g, "d")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (base === "") return "truyen";
  let out = base;
  if (base.length > SLUG_MAX) {
    let s = base.slice(0, SLUG_MAX);
    if (base[SLUG_MAX] !== "-") {
      const i = s.lastIndexOf("-");
      if (i > 0) s = s.slice(0, i);
    }
    out = s.replace(/-+$/g, "");
  }
  // "Con" is a common Vietnamese word written without marks, and `con` is a device name on Windows.
  return isReservedName(out) ? `${out}-truyen` : out;
}

/** `base`, `base-2`, `base-3`… that is not taken (the suffix keeps the slug within SLUG_MAX). */
export function uniqueSlug(base: string, taken: (slug: string) => boolean): string {
  if (!taken(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    const candidate = base.slice(0, SLUG_MAX - suffix.length).replace(/-+$/g, "") + suffix;
    if (!taken(candidate)) return candidate;
  }
}

export function validateCustomSlug(slug: string): void {
  if (!/^[a-z0-9-]{1,40}$/.test(slug)) {
    throw new InputError("--slug chỉ gồm a-z, 0-9 và dấu '-', dài tối đa 40 ký tự.");
  }
  if (isReservedName(slug)) throw new InputError(`--slug "${slug}" trùng tên thiết bị của Windows, hãy chọn tên khác (ví dụ ${slug}-truyen).`);
}

/** A title made safe for a Windows file name (Vietnamese diacritics kept, NFC). */
export function safeTitle(title: string): string {
  let t = cut(title.normalize("NFC").replace(FORBIDDEN, " ").replace(/\s+/g, " ").trim(), TITLE_FILE_MAX);
  t = t.replace(/[. ]+$/g, "").trim();
  if (t === "") t = "chuong";
  if (RESERVED.test(t.split(".")[0]!)) t = `_${t}`;
  return t;
}

/** `00001 - <title>` (without extension). `position` starts at 1. */
export function chapterFileName(position: number, title: string): string {
  return `${String(position).padStart(5, "0")} - ${safeTitle(title)}`;
}

/** Title when `--title` is absent: the first heading paragraph, else the first non-empty line (spec 3.2). */
export function deriveTitle(text: string): string {
  const paragraphs = splitParagraphs(cleanText(text));
  const heading = paragraphs.find((p) => p.kind === "heading");
  if (heading) return cut(heading.text, 200);
  const line = text.split("\n").map((l) => l.trim()).find((l) => l !== "");
  return cut(line ?? "", TITLE_FILE_MAX) || "Chương";
}
