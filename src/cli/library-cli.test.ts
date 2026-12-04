import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Library } from "../core/library/library";
import { FONT } from "../core/library/test-helpers";
import { openDb, SCHEMA_VERSION } from "../core/library/store";
import { resolveFfmpeg } from "../core/media/ffmpeg";
import { PermanentProviderError } from "../core/providers/base";
import { FakeProvider } from "../core/providers/fake";
import { FakeImageProvider, FakeTextProvider, solidPng } from "../core/ai/index";
import { run, type RunOptions } from "./main";

let dir: string;
let lib: string;
let stdin = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "n2a-libcli-"));
  lib = join(dir, "thu-vien");
  stdin = "";
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const chapter = (n: number, extra = "") => `Chương ${n}: Mở đầu\n\nNội dung chương ${n}. ${extra}Gió thổi rất nhẹ.\n`;

async function call(argv: string[], o: RunOptions = {}) {
  let out = "";
  let err = "";
  const fake = new FakeProvider();
  const code = await run(argv, { out: (s) => (out += s), err: (s) => (err += s) }, {
    cwd: dir,
    env: { N2A_CONFIG_DIR: join(dir, "cfg") },
    tools: () => resolveFfmpeg(),
    fontPath: FONT,
    providerFactory: () => fake,
    readStdin: async () => new TextEncoder().encode(stdin),
    ...o,
  });
  return { code, out, err, json: () => JSON.parse(out), lines: () => out.trim().split("\n").map((l) => JSON.parse(l)) };
}


describe("library commands", () => {
  test("a library notice is printed once to stderr, never into --json", async () => {
    await call(["library", "init", lib]);
    const db = openDb(join(lib, "library.db"), false);
    db.run("UPDATE settings SET notice = '2 truyện dùng Azure/Google/OpenAI đã chuyển về giọng mặc định.'");
    db.close();
    const first = await call(["story", "list", "--json"]);
    expect(first.json()).toEqual([]);
    expect(first.err).toBe("2 truyện dùng Azure/Google/OpenAI đã chuyển về giọng mặc định.\n");
    expect((await call(["story", "list", "--json"])).err).toBe("");
  });

  test("init, story add, three chapters (one from stdin), run, status --json", async () => {
    const init = await call(["library", "init", lib, "--json"]);
    expect(init.code).toBe(0);
    expect(init.json()).toMatchObject({ created: true });
    // the chosen library is remembered: later commands need no --library
    const added = await call(["story", "add", "--name", "Đấu Phá Thương Khung", "--json"]);
    expect(added.json()).toMatchObject({ slug: "dau-pha-thuong-khung", thumbnailGenerated: true });
    for (const n of [1, 3]) writeFileSync(join(dir, `c${n}.txt`), chapter(n));
    expect((await call(["chapter", "add", "dau-pha-thuong-khung", join(dir, "c1.txt"), "--json"])).json().action).toBe("added");
    stdin = chapter(2);
    expect((await call(["chapter", "add", "dau-pha-thuong-khung", "-", "--json"])).json().action).toBe("added");
    expect((await call(["chapter", "add", "dau-pha-thuong-khung", "c3.txt", "--title", "Tiêu đề: có dấu?", "--json"])).json().id).toBe(3);

    const r = await call(["run", "--json"]);
    expect(r.code).toBe(0);
    const events = r.lines();
    expect(events.at(-1)).toMatchObject({ event: "stopped", done: 3, failed: 0 });
    expect(events.filter((e) => e.event === "chapter-done")).toHaveLength(3);

    const st = (await call(["status", "--json"])).json();
    expect(st.stories[0].chapters.map((c: any) => c.state)).toEqual(["co-video", "co-video", "co-video"]);
    const out = join(lib, "dau-pha-thuong-khung", "out");
    expect(readdirSync(out).sort()).toEqual([
      "00001 - Chương 1 Mở đầu.mp4", "00001 - Chương 1 Mở đầu.srt",
      "00002 - Chương 2 Mở đầu.mp4", "00002 - Chương 2 Mở đầu.srt",
      "00003 - Tiêu đề có dấu.mp4", "00003 - Tiêu đề có dấu.srt",
    ]);
  });

  test("defaults and story take --provider with --voice, and show prints provider · voice", async () => {
    await call(["library", "init", lib]);
    expect((await call(["defaults", "show"])).out).toContain("giọng: edge · vi-VN-HoaiMyNeural");
    const d = await call(["defaults", "set", "--provider", "fake", "--voice", "fake-en", "--json"]);
    expect(d.code).toBe(0);
    expect(d.json()).toMatchObject({ provider: "fake", voice: "fake-en" });
    expect((await call(["defaults", "show"])).out).toContain("giọng: fake · fake-en");
    expect((await call(["defaults", "set", "--provider", "fake", "--voice", "fake-vi"])).out).toContain("giọng fake · fake-vi");

    const add = await call(["story", "add", "--name", "A", "--provider", "fake", "--voice", "fake-en", "--json"]);
    expect(add.code).toBe(0);
    expect((await call(["story", "show", "a"])).out).toContain("giọng: fake · fake-en");
    expect((await call(["story", "show", "a", "--json"])).json()).toMatchObject({ provider: "fake", voice: "fake-en", effectiveProvider: "fake" });

    const reset = await call(["story", "set", "a", "--voice", "default", "--json"]);
    expect(reset.json()).toMatchObject({ provider: null, voice: null, effectiveProvider: "fake" });
    expect((await call(["story", "show", "a"])).out).toContain("giọng: fake · fake-vi (mặc định)");
  });

  test("defaults set --keep pins the named stories to the old voice", async () => {
    await call(["library", "init", lib]);
    await call(["story", "add", "--name", "A"]);
    await call(["story", "add", "--name", "B"]);
    await call(["story", "add", "--name", "C"]);
    const r = await call(["defaults", "set", "--provider", "fake", "--voice", "fake-en", "--keep", "b", "--keep", "c", "--json"]);
    expect(r.code).toBe(0);
    expect(r.json()).toMatchObject({ provider: "fake", voice: "fake-en" });
    expect((await call(["story", "show", "a", "--json"])).json()).toMatchObject({ provider: null, effectiveProvider: "fake" });
    for (const slug of ["b", "c"]) {
      expect((await call(["story", "show", slug, "--json"])).json()).toMatchObject({ provider: "edge", voice: "vi-VN-HoaiMyNeural" });
    }
    const bad = await call(["defaults", "set", "--provider", "edge", "--voice", "vi-VN-HoaiMyNeural", "--keep", "b"]);
    expect(bad.code).toBe(2);
    expect(bad.err).toContain("Truyện 'b' không dùng giọng mặc định.");
  });

  test("run --provider overrides every story's provider; an unknown one exits 2", async () => {
    await call(["library", "init", lib]);
    await call(["story", "add", "--name", "A", "--provider", "fake", "--voice", "fake-vi"]);
    writeFileSync(join(dir, "c1.txt"), chapter(1));
    await call(["chapter", "add", "a", join(dir, "c1.txt")]);
    // no injected factory: the real registry answers
    const bad = await call(["run", "--provider", "nope"], { providerFactory: undefined });
    expect(bad.code).toBe(2);
    expect(bad.err).toContain("Provider 'nope' không còn tồn tại");
    const ok = await call(["run", "--provider", "fake", "--json"]);
    expect(ok.code).toBe(0);
    expect(ok.lines().at(-1)).toMatchObject({ event: "stopped", done: 1, failed: 0, pauseReason: null });
    // the video records the provider the story asked for, not the one that played it
    const st = (await call(["status", "--json"])).json();
    expect(st.stories[0].chapters[0]).toMatchObject({ state: "co-video" });
  });

  test("a lone --provider, or an unknown one, exits 2", async () => {
    await call(["library", "init", lib]);
    await call(["story", "add", "--name", "A"]);
    const lone = await call(["story", "set", "a", "--provider", "fake"]);
    expect(lone.code).toBe(2);
    const unknown = await call(["defaults", "set", "--provider", "nope", "--voice", "x"]);
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain("Provider 'nope' không còn tồn tại");
  });

  test("human output and --library / N2A_LIBRARY precedence", async () => {
    const init = await call(["library", "init", lib]);
    expect(init.out).toContain("Đã tạo thư viện");
    const add = await call(["story", "add", "--name", "Truyện A", "--library", lib]);
    expect(add).toMatchObject({ code: 0, out: "truyen-a\n" });
    const viaEnv = await call(["story", "list"], { env: { N2A_LIBRARY: lib, N2A_CONFIG_DIR: join(dir, "none") } });
    expect(viaEnv.out).toContain("truyen-a");
  });

  test("errors: one {error} object in --json, exit codes 2 for input/missing", async () => {
    const none = await call(["story", "list", "--json"]);
    expect(none.code).toBe(2);
    expect(none.json()).toEqual({ error: { code: "InputError", message: expect.stringContaining("Chưa chọn thư viện") } });
    await call(["library", "init", lib]);
    const nf = await call(["story", "show", "khong-co", "--json"]);
    expect(nf.code).toBe(2);
    expect(nf.json().error.code).toBe("NotFound");
    const usage = await call(["story", "add", "--json"]);
    expect(usage.code).toBe(2);
    expect(usage.json().error.code).toBe("UsageError");
    const noYes = await call(["story", "delete", "x", "--json"]);
    expect(noYes.code).toBe(2);
    expect(Object.keys(noYes.json())).toEqual(["error"]);
    const bad = await call(["chapter", "show", "abc", "--json"]);
    expect(bad.code).toBe(2);
  });

  test("settings set --keep-hours saves; no option or a non-number is a usage error", async () => {
    await call(["library", "init", lib]);
    const ok = await call(["settings", "set", "--keep-hours", "12"]);
    expect(ok.code).toBe(0);
    expect(ok.out).toContain("giữ file tạm: 12 giờ");
    expect((await call(["defaults", "show"])).out).toContain("giữ file tạm: 12 giờ");
    const none = await call(["settings", "set", "--json"]);
    expect(none.code).toBe(2);
    expect(none.json().error.code).toBe("UsageError");
    const bad = await call(["settings", "set", "--keep-hours", "abc", "--json"]);
    expect(bad.code).toBe(2);
    expect(bad.json().error.code).toBe("UsageError");
    expect((await call(["settings", "set", "--keep-hours", "999"])).code).toBe(2);
  });

  test("cache clean reports chapters kept (in a job) and skipped, and --json has all four counts", async () => {
    await call(["library", "init", lib]);
    await call(["settings", "set", "--auto-job", "off"]);
    await call(["story", "add", "--name", "A"]);
    const f = join(dir, "c.txt");
    for (const n of [1, 2]) {
      writeFileSync(f, chapter(n));
      await call(["chapter", "add", "a", f]);
    }
    const ids = (await call(["story", "show", "a", "--json"])).json().chapterList.map((c: any) => c.id);
    await call(["job", "create", "--story", "a", "--chapters", String(ids[0])]);
    for (const id of ids) mkdirSync(join(lib, ".work", String(id)), { recursive: true });
    const r = await call(["cache", "clean"]);
    expect(r.out).toBe("Đã xoá cache của 1 chương, giải phóng 0.0 MB. Giữ lại 1 chương đang xử lý.\n");
    mkdirSync(join(lib, ".work", "5"), { recursive: true });
    const j = await call(["cache", "clean", "--json"]);
    expect(j.json()).toEqual({ removed: 1, freedBytes: 0, skipped: 0, active: 1 });
    expect((await call(["status", "--json"])).json().stories[0].chapters[0]).toMatchObject({ audio: "dang-xu-ly", audioExpiresAt: null });
  });

  test("a library from a newer n2a is refused with exit 2", async () => {
    await call(["library", "init", lib]);
    const db = openDb(join(lib, "library.db"), false);
    db.run(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    db.run("PRAGMA wal_checkpoint(TRUNCATE)");
    db.close();
    const r = await call(["status", "--json"]);
    expect(r.code).toBe(2);
    expect(r.json().error.code).toBe("LibraryTooNew");
  });

  test("run: a failed chapter gives exit 1; a second run while another worker is live gives exit 3", async () => {
    await call(["library", "init", lib]);
    await call(["story", "add", "--name", "T"]);
    writeFileSync(join(dir, "a.txt"), chapter(1, "Hỏng. "));
    await call(["chapter", "add", "t", "a.txt"]);
    const bad = new FakeProvider({ failures: { "Hỏng.": [new PermanentProviderError("cấm")] } });
    const r = await call(["run", "--json"], { providerFactory: () => bad });
    expect(r.code).toBe(1);
    expect(r.lines().find((e) => e.event === "chapter-failed")).toBeTruthy();
    // a live lock (the parent process) → busy
    const db = openDb(join(lib, "library.db"), false);
    db.run("INSERT OR REPLACE INTO worker VALUES (1, 'x', ?, NULL, 'app', ?, ?)", process.ppid, Date.now(), Date.now());
    db.close();
    await call(["job", "retry", "1"]);
    const busy = await call(["run", "--json"]);
    expect(busy.code).toBe(3);
    expect(busy.lines().at(-1).error.code).toBe("Busy");
  });

  test("queue pause makes run a no-op with exit 0", async () => {
    await call(["library", "init", lib]);
    await call(["queue", "pause"]);
    const r = await call(["run", "--json"]);
    expect(r.code).toBe(0);
    expect(r.lines().at(-1)).toMatchObject({ event: "stopped", paused: true, pauseReason: "tay" });
  });

  test("story add/set --description; an empty one clears it", async () => {
    await call(["library", "init", lib]);
    const a = await call(["story", "add", "--name", "T", "--description", "Mở đầu", "--json"]);
    expect(a.json().description).toBe("Mở đầu");
    const s = await call(["story", "set", "t", "--description", "Mô tả", "--json"]);
    expect(s.code).toBe(0);
    expect(s.json().description).toBe("Mô tả");
    expect((await call(["story", "list", "--json"])).json()[0].description).toBe("Mô tả");
    expect((await call(["story", "set", "t", "--description", "", "--json"])).json().description).toBeNull();
    expect((await call(["story", "show", "t", "--json"])).json().description).toBeNull();
  });

  test("story summarize prints the AI description; --save stores it", async () => {
    const text = new FakeTextProvider();
    const ai = { libraryOptions: { textProvider: () => text } };
    await call(["library", "init", lib]);
    await call(["story", "add", "--name", "Kiếm Lai"]);
    writeFileSync(join(dir, "c1.txt"), chapter(1));
    await call(["chapter", "add", "kiem-lai", "c1.txt"]);
    const plain = await call(["story", "summarize", "kiem-lai"], ai);
    expect(plain.code).toBe(0);
    expect(plain.out).toBe("Mô tả giả của truyện.\n");
    expect((await call(["story", "show", "kiem-lai", "--json"])).json().description).toBeNull();
    const saved = await call(["story", "summarize", "kiem-lai", "--save", "--json"], ai);
    expect(saved.json()).toEqual({ slug: "kiem-lai", description: "Mô tả giả của truyện.", chaptersUsed: 1, truncated: false, saved: true });
    expect((await call(["story", "show", "kiem-lai", "--json"])).json().description).toBe("Mô tả giả của truyện.");
    expect(text.prompts[0]).toContain("Kiếm Lai");
    expect((await call(["story", "summarize", "kiem-lai", "--save"], ai)).out).toContain("Đã lưu mô tả.");
  });

  test("the CLI env reaches the text and image providers (not process.env)", async () => {
    vi.stubEnv("N2A_PROVIDER", "");
    vi.stubEnv("N2A_CONFIG_DIR", join(dir, "empty-cfg"));
    try {
      const env = { N2A_PROVIDER: "fake", N2A_CONFIG_DIR: join(dir, "cfg") };
      await call(["library", "init", lib], { env });
      await call(["story", "add", "--name", "Kiếm Lai"], { env });
      writeFileSync(join(dir, "c1.txt"), chapter(1));
      await call(["chapter", "add", "kiem-lai", "c1.txt"], { env });
      const sum = await call(["story", "summarize", "kiem-lai", "--json"], { env });
      expect(sum.code).toBe(0);
      expect(sum.json().description).toBeTruthy();
      const cover = await call(["story", "cover", "kiem-lai", "--count", "1", "--out", "anh", "--json"], { env });
      expect(cover.code).toBe(0);
      expect(cover.json().files).toHaveLength(1);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  test("story cover copies the images out, --use sets one as thumbnail, temp files are gone", async () => {
    const img = new FakeImageProvider();
    const ai = { libraryOptions: { imageProvider: () => img } };
    await call(["library", "init", lib]);
    await call(["story", "add", "--name", "Kiếm Lai", "--description", "Thiếu niên ở trấn nhỏ."]);
    const outDir = join(dir, "anh");
    const r = await call(["story", "cover", "kiem-lai", "--count", "2", "--out", "anh", "--use", "2", "--style", "thuỷ mặc", "--json"], ai);
    expect(r.code).toBe(0);
    const j = r.json();
    expect(j.files).toEqual([join(outDir, "cover-kiem-lai-1.png"), join(outDir, "cover-kiem-lai-2.png")]);
    expect(j.used).toBe(j.files[1]);
    expect(j.prompt).toContain("“Kiếm Lai”");
    expect(j.prompt).toContain("Thiếu niên ở trấn nhỏ.");
    expect(j.prompt).toContain("thuỷ mặc");
    expect(img.prompts).toEqual([j.prompt]);
    expect(readdirSync(outDir).sort()).toEqual(["cover-kiem-lai-1.png", "cover-kiem-lai-2.png"]);
    expect((await call(["story", "show", "kiem-lai", "--json"])).json().thumbnailGenerated).toBe(false);
    expect(readdirSync(join(lib, ".cover-tmp"))).toEqual([]);

    const own = await call(["story", "cover", "kiem-lai", "--prompt", "tự viết", "--count", "1", "--out", "anh2"], ai);
    expect(own.out.trim()).toBe(join(dir, "anh2", "cover-kiem-lai-1.png"));
    expect(img.prompts.at(-1)).toBe("tự viết");
  });

  test("story cover with fewer images than asked warns on stderr and keeps the --json keys", async () => {
    const img = new FakeImageProvider({ images: () => [new Uint8Array([1, 2, 3]), solidPng(16, 9)] });
    await call(["library", "init", lib]);
    await call(["story", "add", "--name", "Kiếm Lai"]);
    const r = await call(["story", "cover", "kiem-lai", "--count", "2", "--out", "anh3", "--json"], { libraryOptions: { imageProvider: () => img } });
    expect(r.code).toBe(0);
    expect(Object.keys(r.json()).sort()).toEqual(["files", "prompt", "slug", "used"]);
    expect(r.err).toContain("Chỉ tạo được 1/2 ảnh");
  });

  test("story cover --use out of range is a usage error before any AI call", async () => {
    const img = new FakeImageProvider();
    await call(["library", "init", lib]);
    await call(["story", "add", "--name", "T"]);
    const r = await call(["story", "cover", "t", "--count", "2", "--use", "3", "--json"], { libraryOptions: { imageProvider: () => img } });
    expect(r.code).toBe(2);
    expect(r.json().error.code).toBe("UsageError");
    expect(img.prompts).toHaveLength(0);
  });

  test("no AI provider configured: exit 2, InputError", async () => {
    await call(["library", "init", lib]);
    await call(["story", "add", "--name", "T"]);
    const r = await call(["story", "cover", "t", "--json"]);
    expect(r.code).toBe(2);
    expect(r.json().error).toEqual({ code: "InputError", message: "Chưa cấu hình provider tạo ảnh trong Cài đặt." });
    // N2A_PROVIDER=fake in the CLI's env reaches the AI getters
    const fake = await call(["story", "cover", "t", "--count", "1", "--json"], { env: { N2A_CONFIG_DIR: join(dir, "cfg"), N2A_PROVIDER: "fake" } });
    expect(fake.code).toBe(0);
    expect(fake.json().files).toHaveLength(1);
  });

  test("--title and --name with diacritics survive; output is UTF-8", async () => {
    await call(["library", "init", lib]);
    const s = await call(["story", "add", "--name", "Truyện Ư Ơ Đ", "--json"]);
    expect(s.json().name).toBe("Truyện Ư Ơ Đ");
    expect(Buffer.from(s.out, "utf8").toString("utf8")).toBe(s.out);
  });
});

describe("n2a run: text output and the expired-cache sweep", () => {
  async function setup(chapters: number) {
    await call(["library", "init", lib, "--json"]);
    await call(["story", "add", "--name", "Truyện", "--json"]);
    for (let n = 1; n <= chapters; n++) {
      writeFileSync(join(dir, `t${n}.txt`), chapter(n));
      await call(["chapter", "add", "truyen", join(dir, `t${n}.txt`), "--json"]);
    }
  }
  const addChapter = async (n: number) => {
    writeFileSync(join(dir, `t${n}.txt`), chapter(n));
    await call(["chapter", "add", "truyen", join(dir, `t${n}.txt`), "--json"]);
  };
  const age = () => {
    const db = openDb(join(lib, "library.db"), false);
    db.run("UPDATE chapters SET work_used_at = work_used_at - 3*86400000 WHERE id = 1");
    db.close();
  };
  const work = (id: number) => join(lib, ".work", String(id));

  test("success: summary on stdout, progress on stderr", async () => {
    await setup(1);
    const r = await call(["run"]);
    expect(r.code).toBe(0);
    expect(r.out).toBe("Đã làm 1 chương, 0 lỗi.\n");
    expect(r.err).toContain("Job #1: 1 chương");
    expect(r.err).toContain("Chương #1:");
    expect(r.err).toContain("Xong:");
  });

  test("a failed chapter: exit 1 and the error on stderr", async () => {
    await setup(1);
    const r = await call(["run"], { providerFactory: () => new FakeProvider({ failures: { "Nội dung": [new PermanentProviderError("giọng sai")] } }) });
    expect(r.code).toBe(1);
    expect(r.err).toContain("Lỗi chương #1:");
    expect(r.out).toBe("Đã làm 0 chương, 1 lỗi.\n");
  });

  test("a paused queue says so", async () => {
    await setup(1);
    await call(["queue", "pause"]);
    const r = await call(["run"]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/Hàng chờ đang tạm dừng \(.+\)\. Chạy "n2a queue resume"\./);
  });

  test("interrupted: exit 130 with the resume hint", async () => {
    await setup(1);
    const ctl = new AbortController();
    ctl.abort();
    const r = await call(["run"], { signal: ctl.signal });
    expect(r.code).toBe(130);
    expect(r.err).toContain('Đã dừng. Chạy lại "n2a run" để tiếp tục từ đoạn đã xong.');
  });

  test("an empty queue sweeps expired caches, and says so on stderr", async () => {
    await setup(2);
    await call(["run", "--json"]);
    age();
    await addChapter(3);
    const r = await call(["run"]);
    expect(r.code).toBe(0);
    expect(existsSync(work(1))).toBe(false);
    expect(existsSync(work(2))).toBe(true);
    expect(r.err).toContain("Đã dọn cache quá hạn của 1 chương");
  });

  test("--json prints nothing extra about the sweep", async () => {
    await setup(2);
    await call(["run", "--json"]);
    age();
    await addChapter(3);
    const r = await call(["run", "--json"]);
    expect(existsSync(work(1))).toBe(false);
    expect(r.err).not.toContain("Đã dọn cache");
    expect(r.lines().every((e) => e.event !== "swept")).toBe(true);
  });

  test("an interrupted run does not sweep", async () => {
    await setup(2);
    await call(["run", "--json"]);
    age();
    await addChapter(3);
    const ctl = new AbortController();
    ctl.abort();
    await call(["run"], { signal: ctl.signal });
    expect(existsSync(work(1))).toBe(true);
  });

  test("a sweep that throws only warns", async () => {
    await setup(2);
    await call(["run", "--json"]);
    await addChapter(3);
    const spy = vi.spyOn(Library.prototype, "sweepWork").mockRejectedValue(new Error("hỏng"));
    try {
      const r = await call(["run"]);
      expect(r.code).toBe(0);
      expect(r.err).toContain("Không dọn được cache quá hạn");
    } finally {
      spy.mockRestore();
    }
  });
});
