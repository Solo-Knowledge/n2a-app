// Cleans raw text and splits it into classified paragraphs (port of text/paragraphs.py).

export type ParagraphKind = "heading" | "text" | "break";
export type Paragraph = { text: string; kind: ParagraphKind };

const SENTENCE_END = /[.!?…]["”’)]*$/u;
// \p{Nd}: Python's \d matches every Unicode decimal digit, e.g. "Chương １".
const HEADING = /^chương\s+\p{Nd}+/iu;
const BLANK_LINES = /\n\s*\n/u;
const CONTROL_OR_FORMAT = /[\p{Cc}\p{Cf}]/u;
const ALNUM = /[\p{L}\p{N}]/u;
// \p{Lowercase} (not \p{Ll}) matches Python's str.islower(): it also accepts ª, º, ⅰ, ⓐ, ʰ.
const LOWER_START = /^\p{Lowercase}/u;

export function cleanText(raw: string): string {
  const text = Array.from(raw.normalize("NFC").replace(/\r\n/g, "\n").replace(/\r/g, "\n"))
    .filter((ch) => ch === "\n" || ch === "\t" || !CONTROL_OR_FORMAT.test(ch))
    .join("");
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .trim();
}

export function endsSentence(text: string): boolean {
  return SENTENCE_END.test(text);
}

function splitBlock(block: string, joinLines: boolean): string[] {
  const paragraphs: string[] = [];
  for (const line of block.split("\n")) {
    if (!line) continue;
    const last = paragraphs.length - 1;
    if (joinLines && last >= 0 && !endsSentence(paragraphs[last]!) && LOWER_START.test(line)) {
      paragraphs[last] += " " + line;
    } else {
      paragraphs.push(line);
    }
  }
  return paragraphs;
}

/** `joinLines` false keeps every line as its own paragraph (no gluing of a line that starts lowercase). */
export function splitParagraphs(cleaned: string, joinLines = true): Paragraph[] {
  const texts = cleaned.split(BLANK_LINES).flatMap((b) => splitBlock(b, joinLines));
  return texts.map((text, i) => {
    let kind: ParagraphKind;
    if (!ALNUM.test(text)) kind = "break";
    else if (i === 0 || HEADING.test(text)) kind = "heading";
    else kind = "text";
    return { text, kind };
  });
}
