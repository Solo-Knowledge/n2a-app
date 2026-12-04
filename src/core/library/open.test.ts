import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { readConfiguredLibrary, resolveLibraryPath, writeConfiguredLibrary } from "./config";
import { InputError, LibraryTooNew } from "./errors";
import { initLibrary, openLibrary } from "./library";
import { DatabaseSync } from "node:sqlite";
import { Db, migrate, openDb, SCHEMA_VERSION } from "./store";
import { dropWorkColumns, FONT } from "./test-helpers";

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

test("library choice: flag, then N2A_LIBRARY, then the config file; a missing folder is an error", async () => {
  const env = { N2A_CONFIG_DIR: join(dir, "cfg") };
  expect(() => resolveLibraryPath(undefined, dir, env)).toThrow(InputError);
  await writeConfiguredLibrary(join(dir, "fromcfg"), env);
  expect(readConfiguredLibrary(env)).toBe(join(dir, "fromcfg"));
  expect(() => resolveLibraryPath(undefined, dir, env)).toThrow(InputError); // folder gone
  const { library } = await initLibrary(join(dir, "fromcfg"));
  library.close();
  expect(resolveLibraryPath(undefined, dir, env)).toBe(join(dir, "fromcfg"));
  await initLibrary(join(dir, "fromenv")).then((r) => r.library.close());
  expect(resolveLibraryPath(undefined, dir, { ...env, N2A_LIBRARY: join(dir, "fromenv") })).toBe(join(dir, "fromenv"));
  expect(resolveLibraryPath(join(dir, "fromcfg"), dir, { ...env, N2A_LIBRARY: join(dir, "fromenv") })).toBe(join(dir, "fromcfg"));
});

test("a library from before the player was removed loses listen_positions and keeps its other data", async () => {
  const { library } = await initLibrary(join(dir, "l"));
  library.setSettings({ autoJob: false });
  library.close();
  // rebuild the state of the previous schema version: the table exists and holds a spot
  const db = openDb(join(dir, "l", "library.db"), false);
  db.run("DROP TABLE IF EXISTS listen_positions");
  db.run("CREATE TABLE listen_positions (story_id INTEGER PRIMARY KEY, chapter_id INTEGER NOT NULL, seconds REAL NOT NULL, updated_at INTEGER NOT NULL)");
  db.run("INSERT INTO listen_positions VALUES (1, 1, 12.5, 0)");
  // schema version 2: before the provider columns (migration 4) existed
  db.run("ALTER TABLE settings DROP COLUMN provider");
  db.run("ALTER TABLE stories DROP COLUMN provider");
  db.run("ALTER TABLE stories DROP COLUMN description");
  db.run("ALTER TABLE settings DROP COLUMN notice");
  dropWorkColumns(db);
  db.run("PRAGMA user_version = 2");
  db.close();
  const lib = openLibrary(join(dir, "l"));
  expect(lib.db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'listen_positions'")).toBeUndefined();
  expect(lib.getDefaults().autoJob).toBe(false);
  lib.close();
});

test("a library from before story descriptions opens with every description null", async () => {
  const { library } = await initLibrary(join(dir, "l"), { fontPath: FONT });
  const s = await library.addStory({ name: "Truyện cũ" });
  library.close();
  const db = openDb(join(dir, "l", "library.db"), false);
  db.run("ALTER TABLE stories DROP COLUMN description");
  db.run("ALTER TABLE settings DROP COLUMN notice");
  dropWorkColumns(db);
  db.run("PRAGMA user_version = 4");
  db.close();
  const lib = openLibrary(join(dir, "l"));
  try {
    expect(await lib.showStory(s.slug)).toMatchObject({ name: "Truyện cũ", description: null });
    expect(Number(lib.db.get("PRAGMA user_version")!.user_version)).toBe(SCHEMA_VERSION);
  } finally {
    lib.close();
  }
});

/** A library as n2a left it before the Azure/Google/OpenAI removal (schema version 5), with `sql` run on it. */
async function legacyLibrary(sql: string[]): Promise<string> {
  const root = join(dir, "old");
  const { library } = await initLibrary(root);
  library.close();
  const db = openDb(join(root, "library.db"), false);
  db.run("ALTER TABLE settings DROP COLUMN notice");
  dropWorkColumns(db);
  db.run("PRAGMA user_version = 5");
  const at = Date.now();
  for (const [i, s] of ["a", "b", "c", "d"].entries()) {
    db.run(
      "INSERT INTO stories (slug, name, thumbnail_file, thumbnail_auto, bg_file, bg_hash, bg_from_thumbnail, sort_order, created_at) VALUES (?, ?, 't.png', 1, 'b.png', 'h', 1, ?, ?)",
      s,
      s.toUpperCase(),
      i,
      at,
    );
  }
  for (const s of sql) db.run(s);
  db.close();
  return root;
}

test("stories on azure/google/openai go back to the default, keep their rate, and leave a notice", async () => {
  const root = await legacyLibrary([
    "UPDATE stories SET provider = 'azure', voice = 'vi-VN-HoaiMyNeural', rate = 1.3 WHERE slug = 'a'",
    "UPDATE stories SET provider = 'openai', voice = 'tts-1-hd/nova' WHERE slug = 'b'",
    "UPDATE stories SET provider = 'edge', voice = 'vi-VN-NamMinhNeural' WHERE slug = 'c'",
  ]);
  const lib = openLibrary(root);
  try {
    const rows = lib.db.all("SELECT slug, provider, voice, rate FROM stories ORDER BY slug");
    expect(rows).toEqual([
      { slug: "a", provider: null, voice: null, rate: 1.3 },
      { slug: "b", provider: null, voice: null, rate: null },
      { slug: "c", provider: "edge", voice: "vi-VN-NamMinhNeural", rate: null },
      { slug: "d", provider: null, voice: null, rate: null },
    ]);
    expect(lib.getDefaults()).toMatchObject({ provider: "edge", voice: "vi-VN-HoaiMyNeural" });
    expect(lib.takeNotice()).toBe("2 truyện dùng Azure/Google/OpenAI đã chuyển về giọng mặc định.");
    expect(lib.takeNotice()).toBeNull();
  } finally {
    lib.close();
  }
});

test("a default on openai becomes Edge HoaiMy and the notice counts the stories on the default", async () => {
  const root = await legacyLibrary([
    "UPDATE settings SET provider = 'openai', voice = 'gpt-4o-mini-tts/nova'",
    "UPDATE stories SET provider = 'google', voice = 'vi-VN-Neural2-A' WHERE slug = 'a'",
    "UPDATE stories SET provider = 'edge', voice = 'vi-VN-NamMinhNeural' WHERE slug = 'b'",
  ]);
  const lib = openLibrary(root);
  try {
    expect(lib.getDefaults()).toMatchObject({ provider: "edge", voice: "vi-VN-HoaiMyNeural" });
    expect(lib.takeNotice()).toBe(
      "1 truyện dùng Azure/Google/OpenAI đã chuyển về giọng mặc định. Giọng mặc định (Azure/Google/OpenAI) đã đổi về Edge · vi-VN-HoaiMyNeural; 3 truyện theo mặc định sẽ đọc bằng giọng này.",
    );
  } finally {
    lib.close();
  }
});

test("only the default moved: the notice is that one sentence", async () => {
  const root = await legacyLibrary(["UPDATE settings SET provider = 'azure', voice = 'x'"]);
  const lib = openLibrary(root);
  expect(lib.takeNotice()).toBe("Giọng mặc định (Azure/Google/OpenAI) đã đổi về Edge · vi-VN-HoaiMyNeural; 4 truyện theo mặc định sẽ đọc bằng giọng này.");
  lib.close();
});

test("nothing to move leaves no notice, and a new library has none", async () => {
  const lib = openLibrary(await legacyLibrary([]));
  expect(lib.takeNotice()).toBeNull();
  lib.close();
  const { library } = await initLibrary(join(dir, "new"));
  expect(library.takeNotice()).toBeNull();
  library.close();
});

test("a new library has no listen_positions table", async () => {
  const { library } = await initLibrary(join(dir, "l"));
  expect(library.db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'listen_positions'")).toBeUndefined();
  library.close();
});

test("opening a library one schema back adds work_cache_key and keeps the data", async () => {
  const { library } = await initLibrary(join(dir, "k"), { fontPath: FONT });
  const s = await library.addStory({ name: "Truyện cũ" });
  library.close();
  const db = openDb(join(dir, "k", "library.db"), false);
  db.run("ALTER TABLE chapters DROP COLUMN work_cache_key");
  db.run(`PRAGMA user_version = ${SCHEMA_VERSION - 1}`);
  db.close();
  const lib = openLibrary(join(dir, "k"));
  try {
    expect(lib.db.all("PRAGMA table_info(chapters)").map((c) => c.name)).toContain("work_cache_key");
    expect(await lib.showStory(s.slug)).toMatchObject({ name: "Truyện cũ" });
    expect(Number(lib.db.get("PRAGMA user_version")!.user_version)).toBe(SCHEMA_VERSION);
  } finally {
    lib.close();
  }
});

test("opening a library from the previous schema adds the work columns and keeps the data", async () => {
  const { library } = await initLibrary(join(dir, "w"), { fontPath: FONT });
  const s = await library.addStory({ name: "Truyện cũ" });
  library.close();
  const db = openDb(join(dir, "w", "library.db"), false);
  dropWorkColumns(db);
  db.run(`PRAGMA user_version = ${SCHEMA_VERSION - 2}`);
  db.close();
  const lib = openLibrary(join(dir, "w"));
  try {
    expect(lib.getDefaults().workKeepHours).toBe(48);
    expect(await lib.showStory(s.slug)).toMatchObject({ name: "Truyện cũ" });
    expect(Number(lib.db.get("PRAGMA user_version")!.user_version)).toBe(SCHEMA_VERSION);
  } finally {
    lib.close();
  }
});

test("migrate skips steps another process already applied (CB-04)", async () => {
  const path = join(dir, "m.db");
  const first = openDb(path, true);
  first.run("UPDATE settings SET voice = 'v-test' WHERE id = 1");
  first.close();
  const raw = new DatabaseSync(path);
  raw.exec("PRAGMA busy_timeout = 5000");
  const db = new Db(raw);
  // this process read version 0 before the other one finished
  expect(() => migrate(db, raw, 0)).not.toThrow();
  expect(Number((raw.prepare("PRAGMA user_version").get() as any).user_version)).toBe(SCHEMA_VERSION);
  expect(db.get("SELECT voice FROM settings WHERE id = 1")?.voice).toBe("v-test");
  expect(() => migrate(db, raw, SCHEMA_VERSION - 1)).not.toThrow();
  db.close();
});
