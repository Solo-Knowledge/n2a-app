// The notes drawn under the lines of the right-hand editor: why a line differs from the text, and what the user changed.
// Pure: indexes are into `mine` (the lines of the reading as it is now, blank lines left out).
import { handEdits, type HandEdit } from "../../core/text/speech";
import type { Reason, SpeechTrace } from "../../core/text/explain";

export const REASON_TEXT: Record<Reason, string> = {
  cat: "Cắt dòng rác",
  che: "Khôi phục từ bị che",
  thay: "Thay từ theo quy tắc",
  cham: "Bỏ dòng chỉ có dấu chấm",
  "noi-dong": "Nối dòng bị ngắt giữa câu",
  "noi-hai-cham": "Nối câu sau dấu hai chấm",
  "ket-cau": "Thêm dấu chấm cuối câu",
  khac: "App tự chuẩn hoá",
};

export type SpeechNote =
  | { kind: "auto"; line: number; text: string } // below mine[line]
  | { kind: "hand"; line: number; edit: HandEdit } // below mine[line], the edit's last line
  | { kind: "cut"; before: number; text: string; edit?: HandEdit }; // in front of mine[before]; mine.length = the end

const reasonsText = (rs: Reason[]) => rs.map((r) => REASON_TEXT[r]).join(" · ");
const cutText = (count: number, why: string) => `Không đọc ${count > 1 ? `${count} ` : ""}đoạn này · ${why}`;

export function speechNotes(trace: SpeechTrace, mine: string[]): SpeechNote[] {
  const base = trace.lines.map((l) => l.text);
  const edits = handEdits(base, mine);
  // Where each line of the base sits in `mine`; -1 = replaced by a hand edit.
  const where: number[] = [];
  let shift = 0, e = 0;
  for (let i = 0; i < base.length; i++) {
    // An insertion (from === to === i) sits in front of base[i], so it counts here.
    while (e < edits.length && edits[e]!.to <= i) {
      shift += edits[e]!.lines.length - (edits[e]!.to - edits[e]!.from);
      e++;
    }
    const inside = edits.some((x) => x.from <= i && i < x.to);
    where.push(inside ? -1 : i + shift);
  }
  /** The position in `mine` of the boundary in front of base[b]. */
  const boundary = (b: number) => {
    let s = 0;
    for (const x of edits) {
      if (x.from < b && b < x.to) return x.at;
      if (x.to <= b && !(x.from === x.to && x.from === b)) s += x.lines.length - (x.to - x.from);
    }
    return b + s;
  };

  const out: (SpeechNote & { order: number })[] = [];
  trace.lines.forEach((l, i) => {
    if (l.reasons.length > 0 && where[i]! >= 0) out.push({ kind: "auto", line: where[i]!, text: reasonsText(l.reasons), order: where[i]! + 0.5 });
  });
  for (const d of trace.dropped) {
    const before = boundary(d.before);
    out.push({ kind: "cut", before, text: cutText(d.count, reasonsText(d.reasons)), order: before - 0.5 });
  }
  for (const x of edits) {
    if (x.lines.length > 0) {
      const line = x.at + x.lines.length - 1;
      out.push({ kind: "hand", line, edit: x, order: line + 0.5 });
    } else {
      out.push({ kind: "cut", before: x.at, text: cutText(x.to - x.from, "Sửa tay"), edit: x, order: x.at - 0.4 });
    }
  }
  return out.sort((a, b) => a.order - b.order).map(({ order: _o, ...n }) => n as SpeechNote);
}
