import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { readConfiguredLibrary, writeConfiguredLibrary } from "./config";
import { InputError, LibraryTooNew, LibraryTooOld } from "./errors";
import { initLibrary, openLibrary } from "./library";
import { makeV10Library, makeV11Library, makeV16Library, makeV9Library } from "./test-helpers";
import { BASE_VERSION, migrate, openDb, SCHEMA_VERSION } from "./store";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "n2a-open-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

test("a database from a newer n2a is refused and left untouched", async () => {
  const { library } = await initLibrary(join(dir, "l"));
  library.close();
  const db = openDb(join(dir, "l", "library.db"), false);
  db.run(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
  db.run("PRAGMA wal_checkpoint(TRUNCATE)");
  db.close();
  const before = await readFile(join(dir, "l", "library.db"));
  expect(() => openLibrary(join(dir, "l"))).toThrow(LibraryTooNew);
  await expect(initLibrary(join(dir, "l"))).rejects.toBeInstanceOf(LibraryTooNew);
  expect((await readFile(join(dir, "l", "library.db"))).equals(before)).toBe(true);
});

test("init on a folder that already has library.db just opens it; a non-empty folder gets a new one", async () => {
  const a = await initLibrary(join(dir, "l"));
  expect(a.created).toBe(true);
  a.library.setSettings({ autoJob: false });
  a.library.close();
  const b = await initLibrary(join(dir, "l"));
  expect(b.created).toBe(false);
  expect(b.library.getDefaults().autoJob).toBe(false);
  b.library.close();
  expect(() => openLibrary(join(dir, "nothing"))).toThrow(InputError);
});

test("a new library runs every step without listen_positions or settings.notice", async () => {
  const { library } = await initLibrary(join(dir, "l"));
  try {
    expect(BASE_VERSION).toBe(9);
    expect(Number(library.db.get("PRAGMA user_version")!.user_version)).toBe(SCHEMA_VERSION);
    expect(library.db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'listen_positions'")).toBeUndefined();
    expect(library.db.all("PRAGMA table_info(settings)").map((c) => c.name)).not.toContain("notice");
  } finally {
    library.close();
  }
});

test.each([1, 5, 8])("a pre-phase-5 library (user_version %i) is refused before anything is written", async (v) => {
  const root = join(dir, "old");
  await mkdir(root);
  const path = join(root, "library.db");
  // node:sqlite may only be imported in store.ts: build the file through openDb, back to a rollback journal (no -wal),
  // with an old user_version. The same connection then holds the write lock (BEGIN IMMEDIATE): the refusal must not
  // need it nor wait for it.
  const other = openDb(path, true);
  other.exec("PRAGMA journal_mode = DELETE");
  other.exec(`PRAGMA user_version = ${v}`);
  other.exec("BEGIN IMMEDIATE");
  try {
    const before = await readFile(path);
    expect(() => openLibrary(root)).toThrow(LibraryTooOld);
    await expect(initLibrary(root)).rejects.toBeInstanceOf(LibraryTooOld);
    expect((await readFile(path)).equals(before)).toBe(true);
    expect(existsSync(`${path}-wal`)).toBe(false);
  } finally {
    other.exec("ROLLBACK");
    other.close();
  }
});

test("LibraryTooOld says the library is from an old n2a and asks for a new folder", () => {
  const e = new LibraryTooOld();
  expect(e.code).toBe("LibraryTooOld");
  expect(e.message).toBe("Thư viện này được tạo bởi bản n2a cũ và không mở được bằng bản này. Hãy chọn hoặc tạo một thư mục thư viện mới.");
});

test("migrate skips steps another process already applied (CB-04)", async () => {
  const path = join(dir, "m.db");
  const first = openDb(path, true);
  first.run("UPDATE settings SET voice = 'v-test' WHERE id = 1");
  first.close();
  const db = openDb(path, false);
  // this process read version 0 before the other one finished
  expect(() => migrate(db, 0)).not.toThrow();
  expect(Number(db.get("PRAGMA user_version")?.user_version)).toBe(SCHEMA_VERSION);
  expect(db.get("SELECT voice FROM settings WHERE id = 1")?.voice).toBe("v-test");
  expect(() => migrate(db, SCHEMA_VERSION)).not.toThrow();
  expect(Number(db.get("PRAGMA user_version")?.user_version)).toBe(SCHEMA_VERSION);
  db.close();
});

test.each([0, 8])(
  "migrate refuses a library an old n2a migrated to 1..8 after we read it (known %i), instead of a raw SQLite error",
  async (known) => {
    const path = join(dir, "race.db");
    const db = openDb(path, true);
    // an older build won the race: it created the tables and left user_version at 8 before we took the lock
    db.run("PRAGMA user_version = 8");
    expect(() => migrate(db, known)).toThrow(LibraryTooOld);
    expect(Number(db.get("PRAGMA user_version")?.user_version)).toBe(8);
    db.close();
  },
);

test.each(["delete", "wal"])("a phase-5 library is upgraded to 10 with its data intact (%s)", async (mode) => {
  const root = join(dir, "v9");
  await makeV9Library(
    root,
    (db) => {
      db.run("INSERT INTO stories (slug, name, source_url, thumbnail_file, thumbnail_auto, sort_order, created_at) VALUES ('t', 'Truyện', 'https://webnovel.vn/t/', 'thumbnail.png', 1, 1, 1)");
      db.run("INSERT INTO chapters (story_id, position, title, text_hash, created_at, updated_at, audio_file) VALUES (1, 1, 'Một', 'abc', 1, 1, '00001 - Một')");
      db.run("INSERT INTO jobs (kind, status, queue_order, created_at) VALUES ('manual', 'xong', 1, 1)");
      db.run("INSERT INTO job_items (job_id, chapter_id, status) VALUES (1, 1, 'xong')");
    },
    { wal: mode === "wal" },
  );
  const lib = openLibrary(root);
  try {
    expect(Number(lib.db.get("PRAGMA user_version")!.user_version)).toBe(SCHEMA_VERSION);
    expect(lib.db.get("SELECT slug, name, source_url, source, toc_done, fetch_error FROM stories")).toMatchObject({
      slug: "t", name: "Truyện", source_url: "https://webnovel.vn/t/", source: null, toc_done: 0, fetch_error: null,
    });
    expect(lib.db.get("SELECT title, text_hash, audio_file, fetch_state, fetch_error, fetched_at FROM chapters")).toMatchObject({
      title: "Một", text_hash: "abc", audio_file: "00001 - Một", fetch_state: null, fetch_error: null, fetched_at: null,
    });
    expect(lib.db.all("SELECT job_id, chapter_id, status FROM job_items")).toEqual([{ job_id: 1, chapter_id: 1, status: "xong" }]);
  } finally {
    lib.close();
  }
});

test.each([false, true])("a phase-6a library (schema 10) is lifted to the current schema with its data intact (wal %s)", async (wal) => {
  const root = join(dir, "v10");
  await makeV10Library(
    root,
    (db) => {
      db.run("INSERT INTO stories (slug, name, source_url, thumbnail_file, thumbnail_auto, sort_order, created_at, source, toc_done) VALUES ('t', 'Truyện', 'https://webnovel.vn/t/', 'thumbnail.png', 1, 1, 500, 'webnovel-vn', 1)");
      db.run("INSERT INTO chapters (story_id, position, title, text_hash, created_at, updated_at, source_url) VALUES (1, 1, 'Một', 'h1', 1, 1, 'https://webnovel.vn/t/1')");
      db.run("INSERT INTO chapters (story_id, position, title, text_hash, created_at, updated_at, source_url, fetch_state) VALUES (1, 2, 'Hai', '', 1, 1, 'https://webnovel.vn/t/2', 'bi-khoa')");
      db.run("INSERT INTO chapters (story_id, position, title, text_hash, created_at, updated_at, source_url) VALUES (1, 3, 'Ba', 'h3', 1, 1, NULL)");
    },
    { wal },
  );
  const lib = openLibrary(root);
  try {
    expect(Number(lib.db.get("PRAGMA user_version")!.user_version)).toBe(SCHEMA_VERSION);
    expect(lib.db.all("SELECT position, source_hash, source_title, gone_at, is_new, force_open, sync_wanted, auto_audio FROM chapters ORDER BY position")).toEqual([
      { position: 1, source_hash: "h1", source_title: "Một", gone_at: null, is_new: 0, force_open: 0, sync_wanted: 0, auto_audio: 0 },
      { position: 2, source_hash: null, source_title: "Hai", gone_at: null, is_new: 0, force_open: 0, sync_wanted: 0, auto_audio: 0 },
      { position: 3, source_hash: null, source_title: null, gone_at: null, is_new: 0, force_open: 0, sync_wanted: 0, auto_audio: 0 },
    ]);
    expect(lib.db.get("SELECT checked_at, auto_check, auto_audio, check_wanted, check_error FROM stories")).toEqual({
      checked_at: 500, auto_check: 1, auto_audio: 0, check_wanted: 0, check_error: null,
    });
    expect(lib.db.all("SELECT * FROM source_removed")).toEqual([]);
  } finally {
    lib.close();
  }
});

test.each([false, true])("a phase-6b library (schema 11) is lifted to 12 (wal=%s)", async (wal) => {
  const root = join(dir, "v11");
  await makeV11Library(
    root,
    (db) => {
      db.run("INSERT INTO stories (slug, name, thumbnail_file, thumbnail_auto, sort_order, created_at) VALUES ('t', 'Truyện', 'thumbnail.png', 1, 1, 500)");
    },
    { wal },
  );
  const lib = openLibrary(root);
  try {
    expect(Number(lib.db.get("PRAGMA user_version")!.user_version)).toBe(SCHEMA_VERSION);
    expect(lib.db.all("SELECT name, video_mix FROM stories")).toEqual([{ name: "Truyện", video_mix: null }]);
    for (const t of ["assets", "video_jobs", "videos"]) expect(lib.db.all(`SELECT * FROM ${t}`)).toEqual([]);
  } finally {
    lib.close();
  }
});

test.each([false, true])("step 16 -> 17 puts chapters lost to 429 back and keeps the rest (wal=%s)", async (wal) => {
  const root = join(dir, "v16");
  await makeV16Library(
    root,
    (db) => {
      db.run("INSERT INTO stories (slug, name, thumbnail_file, thumbnail_auto, sort_order, created_at, source, toc_done, fetch_error) VALUES ('t', 'Truyện', 'thumbnail.png', 1, 1, 500, 'truyenhh-com', 1, 'Lỗi giữ nguyên')");
      const ins = (pos: number, err: string) =>
        db.run("INSERT INTO chapters (story_id, position, title, text_hash, created_at, updated_at, source_url, fetch_state, fetch_error, fetched_at) VALUES (1, ?, 'c', '', 1, 1, ?, 'loi-tai', ?, 7)", pos, `https://x.test/c${pos}`, err);
      ins(1, "truyenhh.com tạm thời không phản hồi (HTTP 429).");
      ins(2, "Trang không có nội dung chương.");
      ins(3, "truyenhh.com không có trang này (HTTP 404).");
    },
    { wal },
  );
  const lib = openLibrary(root);
  try {
    expect(Number(lib.db.get("PRAGMA user_version")!.user_version)).toBe(SCHEMA_VERSION);
    expect(lib.db.all("SELECT position, fetch_state, fetch_error, fetched_at FROM chapters ORDER BY position")).toEqual([
      { position: 1, fetch_state: "chua-tai", fetch_error: null, fetched_at: null },
      { position: 2, fetch_state: "loi-tai", fetch_error: "Trang không có nội dung chương.", fetched_at: 7 },
      { position: 3, fetch_state: "loi-tai", fetch_error: "truyenhh.com không có trang này (HTTP 404).", fetched_at: 7 },
    ]);
    expect(lib.db.get("SELECT fetch_error, paused, toc_next, toc_pages FROM stories")).toEqual({ fetch_error: "Lỗi giữ nguyên", paused: 0, toc_next: null, toc_pages: null });
    expect(lib.db.get("SELECT daily_check FROM settings")).toEqual({ daily_check: null });
    expect(lib.db.all("SELECT * FROM source_stops")).toEqual([]);
  } finally {
    lib.close();
  }
});
