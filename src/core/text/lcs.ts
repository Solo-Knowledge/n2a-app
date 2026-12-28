/**
 * Longest common subsequence of two lists of lines: for each line of `a`, the index of its partner in `b`, or -1.
 * `weight` makes some matches worth more (a matching blank line must not win over matching text).
 */
export function matchLines(a: string[], b: string[], weight: (line: string) => number = () => 1): number[] {
  const out = new Array<number>(a.length).fill(-1);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) out[start] = start++;
  let endA = a.length, endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) out[--endA] = --endB;
  const m = endA - start, n = endB - start;
  if (m === 0 || n === 0) return out;
  // best[i][j] = weight of the best match of a[start+i..endA) with b[start+j..endB)
  const best = Array.from({ length: m + 1 }, () => new Float64Array(n + 1));
  const same = (i: number, j: number) => a[start + i] === b[start + j];
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      const pair = same(i, j) ? best[i + 1]![j + 1]! + weight(a[start + i]!) : 0;
      best[i]![j] = Math.max(best[i + 1]![j]!, best[i]![j + 1]!, pair);
    }
  }
  for (let i = 0, j = 0; i < m && j < n; ) {
    if (same(i, j) && best[i]![j] === best[i + 1]![j + 1]! + weight(a[start + i]!)) out[start + i++] = start + j++;
    else if (best[i + 1]![j]! >= best[i]![j + 1]!) i++;
    else j++;
  }
  return out;
}
