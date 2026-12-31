import { describe, expect, test } from "vitest";
import { type KnownChapter, planTailApply, planTocApply, syncDecision, tocTrustProblem } from "./source-sync";

const k = (id: number, url: string | null, o: Partial<KnownChapter> = {}): KnownChapter => ({ id, position: id, sourceUrl: url, title: `T${id}`, sourceTitle: `T${id}`, gone: false, ...o });
const e = (url: string, title = url, index = 0) => ({ url, title, index });
const toc = (...urls: string[]) => urls.map((u, i) => e(u, u, i));

describe("tocTrustProblem", () => {
  test("empty toc", () => expect(tocTrustProblem([], [k(1, "a")])).toMatch(/\S/));
  test("duplicate urls", () => expect(tocTrustProblem(toc("a", "a"), [])).toMatch(/\S/));
  test("4/10 matched", () => {
    const known = Array.from({ length: 10 }, (_, i) => k(i + 1, `u${i}`));
    expect(tocTrustProblem(toc("u0", "u1", "u2", "u3"), known)).toContain("(4/10)");
  });
  test("5/10 matched is fine", () => {
    const known = Array.from({ length: 10 }, (_, i) => k(i + 1, `u${i}`));
    expect(tocTrustProblem(toc("u0", "u1", "u2", "u3", "u4"), known)).toBeNull();
  });
  test("no source chapters yet", () => expect(tocTrustProblem(toc("a"), [k(1, null)])).toBeNull());
});

describe("planTocApply", () => {
  const known = [k(1, "a"), k(2, "b"), k(3, "c")];
  test("new entries at the end are added in source order", () => {
    const p = planTocApply(known, toc("a", "b", "c", "d", "e"), new Set());
    expect(p.add).toEqual([{ url: "d", title: "d", afterId: 3 }, { url: "e", title: "e", afterId: 3 }]);
    expect(p.order).toEqual([1, 2, 3, { url: "d" }, { url: "e" }]);
    expect(p.reordered).toBe(false);
  });
  test("an entry inserted in the middle lands in source order", () => {
    const p = planTocApply(known, toc("a", "x", "b", "c"), new Set());
    expect(p.order).toEqual([1, { url: "x" }, 2, 3]);
    expect(p.add[0].afterId).toBe(1);
    expect(p.reordered).toBe(true);
  });
  test("a tombstoned url is not added", () => {
    const p = planTocApply(known, toc("a", "b", "c", "d"), new Set(["d"]));
    expect(p.add).toEqual([]);
    expect(p.order).toEqual([1, 2, 3]);
  });
  test("a missing chapter becomes gone and keeps its place after its anchor", () => {
    const p = planTocApply(known, toc("a", "c"), new Set());
    expect(p.gone).toEqual([2]);
    expect(p.order).toEqual([1, 2, 3]);
    expect(p.reordered).toBe(false);
  });
  test("a gone chapter that reappears is back", () => {
    const p = planTocApply([k(1, "a"), k(2, "b", { gone: true })], toc("a", "b"), new Set());
    expect(p.back).toEqual([2]);
    expect(p.gone).toEqual([]);
  });
  test("reversed source order: anchors follow the source, a hand-added chapter follows the anchor before it", () => {
    const kn = [k(1, "a"), k(2, "b"), k(3, null), k(4, "c")];
    const p = planTocApply(kn, toc("c", "b", "a"), new Set());
    expect(p.order).toEqual([4, 2, 3, 1]);
    expect(p.reordered).toBe(true);
  });
  test("a hand-added chapter before every anchor stays first", () => {
    const kn = [k(1, null), k(2, "a"), k(3, "b")];
    const p = planTocApply(kn, toc("b", "a"), new Set());
    expect(p.order).toEqual([1, 3, 2]);
  });
  test("retitle: user title untouched gives the new title; user-renamed keeps theirs (title null)", () => {
    const kn = [k(1, "a"), k(2, "b", { title: "Mine" })];
    const p = planTocApply(kn, [e("a", " Moi ", 0), e("b", "Khac", 1)], new Set());
    expect(p.retitle).toEqual([{ id: 1, title: "Moi", sourceTitle: "Moi" }, { id: 2, title: null, sourceTitle: "Khac" }]);
  });
  test("null sourceTitle counts as equal to title", () => {
    const p = planTocApply([k(1, "a", { sourceTitle: null })], [e("a", "T1")], new Set());
    expect(p.retitle).toEqual([]);
  });
  test("unchanged toc gives an empty plan with reordered false", () => {
    const p = planTocApply(known, [e("a", "T1"), e("b", "T2"), e("c", "T3")], new Set());
    expect(p).toEqual({ add: [], retitle: [], gone: [], back: [], order: [1, 2, 3], reordered: false });
  });
});

describe("syncDecision", () => {
  test("table", () => {
    expect(syncDecision("h", "h", "s")).toBe("same");
    expect(syncDecision("h", "t", "h")).toBe("kept-edit");
    expect(syncDecision("h", "t", "t")).toBe("update");
    expect(syncDecision("h", "t", "s")).toBe("conflict");
    expect(syncDecision("h", "t", null)).toBe("conflict");
  });
});

describe("planTailApply", () => {
  const kn = [k(1, "a"), k(2, "b"), k(3, "c")];
  const names = (p: ReturnType<typeof planTailApply>) => p.order.map((x) => (typeof x === "number" ? x : x.url));

  test("new chapters at the end go after the last known one", () => {
    const p = planTailApply(kn, toc("b", "c", "d", "e"), new Set());
    expect(p.add.map((x) => x.url)).toEqual(["d", "e"]);
    expect(names(p)).toEqual([1, 2, 3, "d", "e"]);
  });

  test("a new chapter between two known ones goes right after the earlier one", () => {
    const p = planTailApply(kn, toc("a", "x", "y", "b", "c"), new Set());
    expect(names(p)).toEqual([1, "x", "y", 2, 3]);
  });

  test("before the first known entry of the tail they go right before it", () => {
    const p = planTailApply(kn, toc("x", "b", "c"), new Set());
    expect(names(p)).toEqual([1, "x", 2, 3]);
  });

  test("a tombstone is not added back", () => {
    const p = planTailApply(kn, toc("c", "d", "e"), new Set(["d"]));
    expect(p.add.map((x) => x.url)).toEqual(["e"]);
    expect(names(p)).toEqual([1, 2, 3, "e"]);
  });

  test("a chapter the user moved keeps its place; the new one follows its anchor", () => {
    const moved = [k(1, "a", { position: 1 }), k(3, "c", { position: 2 }), k(2, "b", { position: 3 })];
    const p = planTailApply(moved, toc("b", "c", "d"), new Set());
    expect(names(p)).toEqual([1, 3, "d", 2]);
  });

  test("an entry with the title of an old chapter changed does not rename it", () => {
    const p = planTailApply(kn, [e("b", "Tên mới"), e("c", "Tên khác"), e("d", "D")], new Set());
    expect(p).not.toHaveProperty("retitle");
    expect(p.add).toEqual([{ url: "d", title: "D" }]);
    expect(names(p)).toEqual([1, 2, 3, "d"]);
  });
});
