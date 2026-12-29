// Rules that ship with the app (spec 2026-12-29-lam-sach-van-ban). Pure data, no node:* imports.

/** Raise it when the tables below change, so stored fingerprints of cleaned text can notice. */
export const BUILTIN_RULES_VERSION = 1;

/** Phrases that sources hide with `*` (one `*` per letter), in the order of the spec. */
export const BUILTIN_MASKS: string[] = [
  "biến thái", "giết chết", "hiếp", "lên đỉnh", "chỗ kín", "vuốt ve", "kích thích", "cắm vào", "điếm", "thở dốc", "bắn ra",
  "lột trần", "cương cứng", "đũng quần", "liếm liếm", "khủng bố", "căng trướng", "lỗ mãng", "kêu rên", "thô tục", "trần truồng", "thân dưới",
];

const DASH = "[–-]";
// A lead-in sentence AND a site name must both be there; the cut runs to the end of the line.
const LEAD = [
  "bạn đang đọc truyện được (?:lấy|copy) tại",
  "nguồn(?: truyện)?:",
  "đọc truyện[^.!?:\\n]{0,25}?(?:\\btại\\b|:)",
  `truyện(?:[ \\t]+\\p{L}+){1,3}[ \\t]*${DASH}`,
].join("|");
const SITE = ["(?:https?://)?(?:www\\.)?truyenfull\\.vn\\S*", "truyện full", "truyenyy chấm cơm"].join("|");
// Start of a line, or after a finished sentence (a closing quote may follow the mark).
const AFTER = "(?:^[ \\t]*|(?<=[.!?…][”\"’'»)\\]]*)[ \\t]+)";

export const BUILTIN_CUTS = new RegExp(`${AFTER}(?:${LEAD})[ \\t]*(?:${SITE})[ \\t.]*$`, "gimu");
