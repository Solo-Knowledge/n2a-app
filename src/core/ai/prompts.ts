// The text sent to the AI services: the story's opening for a summary, and the cover request.
import { cleanText, splitParagraphs } from "../text/paragraphs";

/** Most code points of story text sent for one summary (about 10k tokens). */
export const SUMMARY_MAX_CHARS = 40_000;

const SEP = "\n\n";
const cps = (s: string) => Array.from(s).length;

/**
 * Chapters (in reading order) → the text to summarise: each chapter as `## <title>` and its paragraphs, until
 * SUMMARY_MAX_CHARS code points. A chapter is cut between paragraphs; only when not even one paragraph fits is a
 * paragraph cut hard. `chaptersUsed` counts the chapters with at least part of them in `source`.
 */
export function summarySource(chapters: { title: string; text: string }[]): { source: string; chaptersUsed: number; truncated: boolean } {
  const parts: string[] = [];
  let used = 0; // code points in parts, separators included
  let chaptersUsed = 0;
  let truncated = false;
  const room = () => SUMMARY_MAX_CHARS - used - (parts.length > 0 ? cps(SEP) : 0);
  const push = (s: string) => {
    used += (parts.length > 0 ? cps(SEP) : 0) + cps(s);
    parts.push(s);
  };

  for (const ch of chapters) {
    const heading = `## ${ch.title.normalize("NFC").trim()}`;
    const paras = splitParagraphs(cleanText(ch.text)).filter((p) => p.kind !== "break").map((p) => p.text);
    if (cps(heading) >= room()) {
      truncated = true;
      break;
    }
    push(heading);
    let added = 0;
    for (const p of paras) {
      if (cps(p) <= room()) {
        push(p);
        added++;
        continue;
      }
      truncated = true;
      // Nothing of the very first chapter fits: cut the paragraph itself rather than send nothing.
      if (chaptersUsed === 0 && added === 0 && room() > 0) {
        push(Array.from(p).slice(0, room()).join(""));
        added++;
      }
      break;
    }
    if (added === 0 && truncated) {
      // None of this chapter's text fits: a lone heading says nothing, take it back.
      parts.pop();
      break;
    }
    chaptersUsed++;
    if (truncated) break;
  }
  return { source: parts.join(SEP), chaptersUsed, truncated };
}

export function summaryPrompt(name: string, source: string): string {
  return [
    `Dưới đây là phần đầu của truyện “${name.normalize("NFC").trim()}”.`,
    "Hãy viết một đoạn mô tả truyện dài 3–5 câu bằng tiếng Việt, theo giọng văn giới thiệu truyện cho người đọc: " +
      "nêu bối cảnh, nhân vật chính và mâu thuẫn chính.",
    "Không tiết lộ kết truyện hay các diễn biến bất ngờ. Chỉ trả về đúng đoạn mô tả, không tiêu đề, không lời dẫn, không ghi chú.",
    "",
    "--- NỘI DUNG TRUYỆN ---",
    source,
    "--- HẾT ---",
  ].join("\n");
}

/** The default cover request. The name goes in verbatim (NFC) between curly quotes, so a `"` in it breaks nothing. */
export function coverPrompt(p: { name: string; description?: string | null; style?: string | null }): string {
  const name = p.name.normalize("NFC").trim();
  const description = p.description?.normalize("NFC").trim();
  const style = p.style?.normalize("NFC").trim();
  const lines = [
    "Vẽ một ảnh bìa truyện khổ ngang, tỉ lệ 16:9.",
    `Trên ảnh có tên truyện “${name}”, viết chính xác từng chữ và từng dấu tiếng Việt, không thêm, bớt hay đổi chữ nào.`,
    "Chữ tên truyện lớn, rõ ràng, dễ đọc, nổi trên nền. Ngoài tên truyện không viết thêm chữ nào khác.",
  ];
  if (description) lines.push(`Mô tả truyện: ${description}`);
  if (style) lines.push(`Phong cách: ${style}`);
  return lines.join("\n");
}
