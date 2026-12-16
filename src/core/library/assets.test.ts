import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { makeMedia } from "../media/test-media";
import { type AssetEvent, addAssets, listAssets, removeAsset, renameAsset, resetInterruptedAssets, retryAsset, sweepAssetParts, runAssetPrep } from "./assets";
import { InputError } from "./errors";
import { slugify, validateCustomSlug } from "./naming";
import { openLibrary } from "./library";
import { type Ctx, getTools, makeLibrary } from "./test-helpers";

let c: Ctx | undefined;
afterEach(async () => {
  await c?.cleanup();
  c = undefined;
});

async function video(ctx: Ctx, name: string, seconds = 3): Promise<string> {
  const p = join(ctx.dir, name);
  await makeMedia(await getTools(), p, { seconds });
  return p;
}
const prep = async (ctx: Ctx, events: AssetEvent[] = []) => runAssetPrep(ctx.lib, { tools: await getTools(), onEvent: (e) => events.push(e) });
const row = (ctx: Ctx, id: number) => ctx.lib.db.get("SELECT * FROM assets WHERE id = ?", id)!;

describe("assets", () => {
  test("an added video is normalized in the background and becomes san-sang", async () => {
    c = await makeLibrary();
    const [a] = addAssets(c.lib, "video", [await video(c, "Cảnh đẹp.mp4")]);
    expect(a).toMatchObject({ kind: "video", name: "Cảnh đẹp", state: "cho", durationS: null });
    const events: AssetEvent[] = [];
    await prep(c, events);
    const [done] = listAssets(c.lib, "video");
    expect(done!.state).toBe("san-sang");
    expect(done!.durationS).toBeCloseTo(3, 0);
    expect(existsSync(join(c.lib.root, "_assets", "video", `${a!.id}.mp4`))).toBe(true);
    expect(row(c, a!.id).src_path).toBeNull();
    expect(events.some((e) => e.event === "asset-done" && e.id === a!.id)).toBe(true);
    expect(readdirSync(join(c.lib.root, "_assets", "video")).some((n) => n.includes(".part"))).toBe(false);
  });

  test("a sound becomes m4a", async () => {
    c = await makeLibrary();
    const p = join(c.dir, "nhac.mp3");
    await makeMedia(await getTools(), p, { seconds: 3, video: false });
    const [a] = addAssets(c.lib, "sound", [p]);
    await prep(c);
    expect(listAssets(c.lib, "sound")[0]!.state).toBe("san-sang");
    expect(existsSync(join(c.lib.root, "_assets", "sound", `${a!.id}.m4a`))).toBe(true);
  });

  test("a missing path is an InputError", async () => {
    c = await makeLibrary();
    expect(() => addAssets(c!.lib, "video", [join(c!.dir, "none.mp4")])).toThrow(InputError);
  });

  test("a broken file ends in loi with the reason and leaves no file", async () => {
    c = await makeLibrary();
    const bad = join(c.dir, "bad.mp4");
    writeFileSync(bad, "not a video");
    const [a] = addAssets(c.lib, "video", [bad]);
    const events: AssetEvent[] = [];
    await prep(c, events);
    const r = listAssets(c.lib)[0]!;
    expect(r).toMatchObject({ state: "loi", error: "Không đọc được file." });
    expect(events.some((e) => e.event === "asset-failed" && e.id === a!.id)).toBe(true);
    expect(readdirSync(join(c.lib.root, "_assets", "video"))).toEqual([]);
    expect(row(c, a!.id).src_path).toBe(bad);
  });

  test("source file removed before prep → loi 'Không tìm thấy file gốc'", async () => {
    c = await makeLibrary();
    const p = await video(c, "a.mp4");
    addAssets(c.lib, "video", [p]);
    const { rm } = await import("node:fs/promises");
    await rm(p);
    await prep(c);
    expect(listAssets(c.lib)[0]).toMatchObject({ state: "loi", error: "Không tìm thấy file gốc" });
  });

  test("retry: loi goes back to cho; without a source it is refused", async () => {
    c = await makeLibrary();
    const bad = join(c.dir, "bad.mp4");
    writeFileSync(bad, "x");
    const [a] = addAssets(c.lib, "video", [bad]);
    await prep(c);
    retryAsset(c.lib, a!.id);
    expect(listAssets(c.lib)[0]!.state).toBe("cho");
    c.lib.db.run("UPDATE assets SET state = 'loi', src_path = NULL WHERE id = ?", a!.id);
    expect(() => retryAsset(c!.lib, a!.id)).toThrow("Không còn file gốc, hãy thêm lại.");
  });

  test("prep interrupted (abort) → reopening sets dang-xu-ly back to cho and removes .part files", async () => {
    c = await makeLibrary();
    const [a] = addAssets(c.lib, "video", [await video(c, "a.mp4")]);
    // an abort before the work starts changes nothing
    const ac = new AbortController();
    ac.abort();
    await runAssetPrep(c.lib, { tools: await getTools(), signal: ac.signal });
    expect(listAssets(c.lib)[0]!.state).toBe("cho");
    // a process that died mid-prep
    c.lib.db.run("UPDATE assets SET state = 'dang-xu-ly' WHERE id = ?", a!.id);
    const dir = join(c.lib.root, "_assets", "video");
    await mkdir(dir, { recursive: true });
    writeFileSync(join(dir, `${a!.id}.part.mp4`), "half");
    const off = openLibrary(c.lib.root);
    try {
      expect(off.db.get("SELECT state FROM assets WHERE id = ?", a!.id)!.state).toBe("dang-xu-ly");
      expect(readdirSync(dir)).toEqual([`${a!.id}.part.mp4`]);
      sweepAssetParts(off); // the row is busy: its .part stays
      expect(readdirSync(dir)).toEqual([`${a!.id}.part.mp4`]);
    } finally {
      off.close();
    }
    const lib2 = openLibrary(c.lib.root, { resetAssets: true });
    try {
      expect(lib2.db.get("SELECT state FROM assets WHERE id = ?", a!.id)!.state).toBe("cho");
      expect(readdirSync(dir)).toEqual([]);
    } finally {
      lib2.close();
    }
    resetInterruptedAssets(c.lib);
  });

  test("an abort in the middle of ffmpeg leaves dang-xu-ly and no .part", async () => {
    c = await makeLibrary();
    addAssets(c.lib, "video", [await video(c, "a.mp4", 20)]);
    const ac = new AbortController();
    await runAssetPrep(c.lib, { tools: await getTools(), signal: ac.signal, onEvent: () => ac.abort() }).catch(() => {});
    const s = listAssets(c.lib)[0]!.state;
    expect(["dang-xu-ly", "san-sang"]).toContain(s);
    expect(readdirSync(join(c.lib.root, "_assets", "video")).filter((n) => n.includes(".part"))).toEqual([]);
  });

  test("an asset removed while it is being prepared leaves no file behind", async () => {
    c = await makeLibrary();
    const [a] = addAssets(c.lib, "video", [await video(c, "a.mp4")]);
    let removed = false;
    const events: AssetEvent[] = [];
    await runAssetPrep(c.lib, {
      tools: await getTools(),
      onEvent: (e) => {
        events.push(e);
        if (!removed && e.event === "asset-progress") {
          removed = true;
          c!.lib.db.run("DELETE FROM assets WHERE id = ?", a!.id);
        }
      },
    });
    const dir = join(c.lib.root, "_assets", "video");
    expect(readdirSync(dir).filter((n) => n.startsWith(`${a!.id}.`))).toEqual([]);
    if (removed) expect(events.some((e) => e.event === "asset-done")).toBe(false);
  });

  test("rename changes only the display name", async () => {
    c = await makeLibrary();
    const [a] = addAssets(c.lib, "video", [await video(c, "a.mp4")]);
    await prep(c);
    renameAsset(c.lib, a!.id, "  Tên mới  ");
    expect(listAssets(c.lib)[0]).toMatchObject({ name: "Tên mới", state: "san-sang" });
    expect(existsSync(join(c.lib.root, "_assets", "video", `${a!.id}.mp4`))).toBe(true);
    expect(() => renameAsset(c!.lib, a!.id, "   ")).toThrow(InputError);
    expect(() => renameAsset(c!.lib, a!.id, "x".repeat(121))).toThrow(InputError);
  });

  test("remove is refused while an unfinished video job uses the asset, allowed after cancel", async () => {
    c = await makeLibrary();
    const [a] = addAssets(c.lib, "video", [await video(c, "a.mp4")]);
    await prep(c);
    const jobId = c.lib.db.run("INSERT INTO jobs (kind, status, queue_order, created_at) VALUES ('video', 'cho', 1, 1)").id;
    const mix = JSON.stringify({ videos: [a!.id], sounds: [], voice: 100, sound: 25, original: 0 });
    c.lib.db.run("INSERT INTO video_jobs (job_id, from_pos, to_pos, chapter_ids, mix) VALUES (?, 1, 1, '[1]', ?)", jobId, mix);
    await expect(removeAsset(c.lib, a!.id)).rejects.toThrow(`Đang được dùng bởi job video #${jobId}. Huỷ job đó trước.`);
    c.lib.db.run("UPDATE jobs SET status = 'huy' WHERE id = ?", jobId);
    await removeAsset(c.lib, a!.id);
    expect(listAssets(c.lib)).toEqual([]);
    expect(existsSync(join(c.lib.root, "_assets", "video", `${a!.id}.mp4`))).toBe(false);
  });

  test("a failed file delete goes to pending_deletes", async () => {
    c = await makeLibrary({ fsOps: { rm: async () => { throw new Error("busy"); } } });
    const [a] = addAssets(c.lib, "video", [await video(c, "a.mp4")]);
    await prep(c);
    await removeAsset(c.lib, a!.id);
    expect(c.lib.db.all("SELECT path FROM pending_deletes").map((r) => r.path)).toEqual([join("_assets", "video", `${a!.id}.mp4`)]);
  });

  test("a file system error while preparing ends that asset in loi and the next one is still prepared", async () => {
    let failOnce = true;
    c = await makeLibrary({
      fsOps: {
        rename: async (from, to) => {
          if (failOnce && from.includes(".part.")) {
            failOnce = false;
            throw Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" });
          }
          const { rename } = await import("node:fs/promises");
          await rename(from, to);
        },
      },
    });
    const [a, b] = addAssets(c.lib, "video", [await video(c, "a.mp4"), await video(c, "b.mp4")]);
    const events: AssetEvent[] = [];
    await prep(c, events);
    expect(row(c, a!.id)).toMatchObject({ state: "loi", error: "Không lưu được file đã chuẩn hoá: không có quyền ghi." });
    expect(events.some((e) => e.event === "asset-failed" && e.id === a!.id)).toBe(true);
    expect(row(c, b!.id).state).toBe("san-sang");
    expect(readdirSync(join(c.lib.root, "_assets", "video")).some((n) => n.includes(".part"))).toBe(false);
    retryAsset(c.lib, a!.id);
    await prep(c);
    expect(row(c, a!.id).state).toBe("san-sang");
  });

  test("a DB error after the rename ends in loi with the reason and leaves no final file behind", async () => {
    c = await makeLibrary();
    const [a] = addAssets(c.lib, "video", [await video(c, "a.mp4")]);
    c.lib.db.run("CREATE TRIGGER t_fail BEFORE UPDATE OF state ON assets WHEN NEW.state = 'san-sang' BEGIN SELECT RAISE(ABORT, 'disk I/O error'); END");
    await prep(c);
    c.lib.db.run("DROP TRIGGER t_fail");
    expect(row(c, a!.id)).toMatchObject({ state: "loi", error: "Không lưu được file đã chuẩn hoá." });
    expect(readdirSync(join(c.lib.root, "_assets", "video"))).toEqual([]);
  });

  test("a throwing asset-done listener does not undo a finished asset", async () => {
    c = await makeLibrary();
    const [a] = addAssets(c.lib, "video", [await video(c, "a.mp4")]);
    await runAssetPrep(c.lib, {
      tools: await getTools(),
      onEvent: (e) => {
        if (e.event === "asset-done") throw new Error("window gone");
      },
    });
    expect(row(c, a!.id).state).toBe("san-sang");
    expect(existsSync(join(c.lib.root, "_assets", "video", `${a!.id}.mp4`))).toBe(true);
  });

  test("a slug can never collide with _assets", () => {
    expect(slugify("Assets")).not.toBe("_assets");
    expect(slugify("_assets")).not.toBe("_assets");
    expect(() => validateCustomSlug("_assets")).toThrow();
  });
});
