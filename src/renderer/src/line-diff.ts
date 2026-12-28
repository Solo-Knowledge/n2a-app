// Line-first diff for the compare screen, like git: whole lines are kept, removed or added; only a changed pair of
// lines is compared by word. CodeMirror's own diff works on characters and shows a joined line as one lost "\n".
import { Change, presentableDiff } from "@codemirror/merge";
import { matchLines } from "../../core/text/lcs";

export function lineDiff(a: string, b: string): Change[] {
  const A = a.split("\n"), B = b.split("\n");
  const starts = (lines: string[]) => {
    let p = 0;
    return lines.map((l) => ((p += l.length + 1), p - l.length - 1));
  };
  const sa = starts(A), sb = starts(B);
  const match = matchLines(A, B, (l) => (l.trim() ? 1000 : 1));
  const out: Change[] = [];

  /** Lines a0..a1 became b0..b1: pair them in order, the rest is removed or added whole. */
  const hunk = (a0: number, a1: number, b0: number, b1: number) => {
    const pairs = Math.min(a1 - a0, b1 - b0);
    for (let i = 0; i < pairs; i++) {
      const x = sa[a0 + i]!, y = sb[b0 + i]!;
      for (const c of presentableDiff(A[a0 + i]!, B[b0 + i]!)) out.push(new Change(x + c.fromA, x + c.toA, y + c.fromB, y + c.toB));
    }
    const x = a0 + pairs, y = b0 + pairs;
    if (x === a1 && y === b1) return;
    if (a1 === A.length && b1 === B.length) {
      // At the end there is no "\n" after the last line: take the one before the first extra line.
      const from = (s: number[], i: number, len: number) => (i < s.length ? Math.max(0, s[i]! - 1) : len);
      out.push(new Change(from(sa, x, a.length), a.length, from(sb, y, b.length), b.length));
    } else {
      const at = (s: number[], i: number, len: number) => s[i] ?? len;
      out.push(new Change(at(sa, x, a.length), at(sa, a1, a.length), at(sb, y, b.length), at(sb, b1, b.length)));
    }
  };

  let a0 = 0, b0 = 0;
  match.forEach((j, i) => {
    if (j < 0) return;
    hunk(a0, i, b0, j);
    a0 = i + 1;
    b0 = j + 1;
  });
  hunk(a0, A.length, b0, B.length);
  return out;
}

/** One changed block, as line numbers from 1; `a1`/`b1` = the first line after it. */
export type LineBlock = { a0: number; a1: number; b0: number; b1: number };

/** The number shown beside each right-hand line: the one of the same line on the left, or "+" for a line only the right has. */
export function rightNumbers(blocks: LineBlock[], lines: number): string[] {
  const out: string[] = [];
  let a = 1;
  const upTo = (b: number) => {
    while (out.length + 1 < b) out.push(String(a++));
  };
  for (const c of blocks) {
    upTo(c.b0);
    for (let i = 0; c.b0 + i < c.b1; i++) out.push(c.a0 + i < c.a1 ? String(c.a0 + i) : "+");
    a = c.a1;
  }
  upTo(lines + 1);
  return out;
}
