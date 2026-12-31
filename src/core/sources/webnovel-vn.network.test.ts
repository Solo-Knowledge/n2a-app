// Real webnovel.vn, one polite request at a time. Run with `npm run test:network -- webnovel`.
// Its job: notice that the site changed its layout before a user does.
import { describe, expect, test } from "vitest";
import { PoliteClient } from "./http";
import { outsideAllowed } from "./net-guard";
import type { SourceCtx } from "./types";
import { makeWebnovelVn } from "./webnovel-vn";

const src = makeWebnovelVn();
const ctx: SourceCtx = { http: new PoliteClient({ userAgent: "n2a/network-test" }), priority: "interactive" };
const STORY = "https://webnovel.vn/huyen-giam-tien-toc/";

describe.skipIf(!outsideAllowed())("webnovel.vn (network)", () => {
  test("suggestions has a non-empty row", async () => {
    const rows = await src.suggestions(ctx);
    expect(rows.some((r) => r.items.length > 0)).toBe(true);
  });

  test("searching 'huyền giám' finds something", async () => {
    expect((await src.search("huyền giám", ctx)).length).toBeGreaterThan(0);
  });

  test("story info reads", async () => {
    const info = await src.story(STORY, ctx);
    expect(info.name).toBe("Huyền Giám Tiên Tộc");
    expect(info.chapters).toBeGreaterThan(1000);
  });

  test("chapter 1 is open and long, chapter 3000 is locked", async () => {
    const one = await src.chapter(`${STORY}chuong-1/`, ctx);
    expect(one.kind).toBe("ok");
    if (one.kind === "ok") expect(one.text.length).toBeGreaterThanOrEqual(1000);
    expect(await src.chapter(`${STORY}chuong-3000/`, ctx)).toEqual({ kind: "locked" });
  });
});
