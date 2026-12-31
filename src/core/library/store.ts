// The only module that imports the SQLite package (node:sqlite, stable in the Node 24 used by Electron 45).
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { existsSync } from "node:fs";
import { InputError, LibraryTooNew, LibraryTooOld } from "./errors";

export type Param = SQLInputValue;
export type Row = Record<string, any>;

/**
 * Libraries made before phase 5 (`user_version` 1..8) are refused (`LibraryTooOld`); their steps were merged into the
 * first entry below, which builds the whole schema of version `BASE_VERSION`. Step `i` lifts `user_version` to
 * `BASE_VERSION + i`. Never edit an old entry.
 */
export const BASE_VERSION = 9;

/** Exported only so tests can build a library at an older version (`makeV9Library`). */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    voice TEXT NOT NULL,
    rate REAL NOT NULL,
    auto_job INTEGER NOT NULL DEFAULT 1,
    queue_paused INTEGER NOT NULL DEFAULT 0,
    pause_reason TEXT,
    provider TEXT NOT NULL DEFAULT 'edge',
    work_keep_hours INTEGER NOT NULL DEFAULT 48
  );
  INSERT INTO settings (id, voice, rate) VALUES (1, 'vi-VN-HoaiMyNeural', 1);
  CREATE TABLE stories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    source_url TEXT,
    thumbnail_file TEXT NOT NULL,
    thumbnail_auto INTEGER NOT NULL,
    voice TEXT,
    rate REAL,
    sort_order INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    provider TEXT,
    description TEXT
  );
  CREATE TABLE chapters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    title TEXT NOT NULL,
    source_url TEXT,
    text_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    audio_file TEXT,
    audio_text_hash TEXT,
    audio_provider TEXT,
    audio_voice TEXT,
    audio_rate REAL,
    audio_duration REAL,
    audio_at INTEGER,
    wanted_file TEXT,
    rename_pending INTEGER NOT NULL DEFAULT 0,
    work_text_hash TEXT,
    work_provider TEXT,
    work_voice TEXT,
    work_rate REAL,
    work_complete INTEGER NOT NULL DEFAULT 0,
    work_used_at INTEGER,
    work_cache_key TEXT
  );
  CREATE INDEX chapters_story ON chapters(story_id, position);
  CREATE UNIQUE INDEX chapters_url ON chapters(story_id, source_url) WHERE source_url IS NOT NULL;
  CREATE TABLE jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    status TEXT NOT NULL,
    queue_order INTEGER NOT NULL,
    closed INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    started_at INTEGER,
    finished_at INTEGER
  );
  CREATE TABLE job_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    chapter_id INTEGER REFERENCES chapters(id) ON DELETE SET NULL,
    status TEXT NOT NULL,
    progress_done INTEGER NOT NULL DEFAULT 0,
    progress_total INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    note TEXT
  );
  CREATE INDEX job_items_job ON job_items(job_id);
  CREATE INDEX job_items_chapter ON job_items(chapter_id);
  CREATE TABLE worker (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    token TEXT NOT NULL,
    pid INTEGER NOT NULL,
    start_id TEXT,
    name TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    heartbeat_at INTEGER NOT NULL
  );
  CREATE TABLE pending_deletes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    path TEXT NOT NULL UNIQUE
  );
  `,
  // Step 1 (9 -> 10): story sources and chapters that have no text yet (phase 6a, spec 4.1).
  // Invariant: fetch_state IS NULL <=> the chapter has text (text_hash is its hash); otherwise text_hash = '' and no file.
  `
  ALTER TABLE stories ADD COLUMN source TEXT;
  ALTER TABLE stories ADD COLUMN toc_done INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE stories ADD COLUMN fetch_error TEXT;
  CREATE UNIQUE INDEX stories_source ON stories(source, source_url) WHERE source IS NOT NULL;
  ALTER TABLE chapters ADD COLUMN fetch_state TEXT;
  ALTER TABLE chapters ADD COLUMN fetch_error TEXT;
  ALTER TABLE chapters ADD COLUMN fetched_at INTEGER;
  `,
  // Step 2 (10 -> 11): keeping sourced stories in step with their source (phase 6b, spec 4.1).
  // chapters.is_new replaces the spec's stories.new_chapters ("+N new" = COUNT(is_new)).
  `
  ALTER TABLE stories ADD COLUMN auto_check INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE stories ADD COLUMN auto_audio INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE stories ADD COLUMN check_wanted INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE stories ADD COLUMN checked_at INTEGER;
  ALTER TABLE stories ADD COLUMN check_error TEXT;
  ALTER TABLE chapters ADD COLUMN source_hash TEXT;
  ALTER TABLE chapters ADD COLUMN source_title TEXT;
  ALTER TABLE chapters ADD COLUMN gone_at INTEGER;
  ALTER TABLE chapters ADD COLUMN conflict_hash TEXT;
  ALTER TABLE chapters ADD COLUMN sync_wanted INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE chapters ADD COLUMN auto_audio INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE chapters ADD COLUMN is_new INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE chapters ADD COLUMN force_open INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE source_removed (
    story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    source_url TEXT NOT NULL,
    PRIMARY KEY (story_id, source_url)
  );
  UPDATE chapters SET source_hash = text_hash, source_title = title
    WHERE fetch_state IS NULL AND source_url IS NOT NULL
      AND story_id IN (SELECT id FROM stories WHERE source IS NOT NULL);
  UPDATE chapters SET source_title = title
    WHERE source_title IS NULL AND source_url IS NOT NULL
      AND story_id IN (SELECT id FROM stories WHERE source IS NOT NULL);
  UPDATE stories SET checked_at = created_at WHERE source IS NOT NULL AND toc_done = 1;
  `,
  // Step 3 (11 -> 12): asset store and composed videos (phase 7).
  `
  CREATE TABLE assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    state TEXT NOT NULL,
    src_path TEXT,
    file TEXT,
    duration REAL,
    error TEXT,
    added_at INTEGER NOT NULL
  );
  CREATE TABLE video_jobs (
    job_id INTEGER PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
    story_id INTEGER REFERENCES stories(id) ON DELETE SET NULL,
    from_pos INTEGER NOT NULL,
    to_pos INTEGER NOT NULL,
    chapter_ids TEXT NOT NULL,
    mix TEXT NOT NULL,
    progress_ms INTEGER NOT NULL DEFAULT 0,
    total_ms INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    video_id INTEGER
  );
  CREATE TABLE videos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    file TEXT NOT NULL,
    from_pos INTEGER NOT NULL,
    to_pos INTEGER NOT NULL,
    chapters INTEGER NOT NULL,
    duration REAL NOT NULL,
    created_at INTEGER NOT NULL
  );
  ALTER TABLE stories ADD COLUMN video_mix TEXT;
  `,
  // Step 4 (12 -> 13): the reading a user edited by hand (spec 2026-12-28-ban-doc-tts).
  // Invariant: chapters.speech_hash IS NOT NULL <=> the chapter has a chapter_speech row.
  `
  ALTER TABLE chapters ADD COLUMN speech_hash TEXT;
  CREATE TABLE chapter_speech (
    chapter_id INTEGER PRIMARY KEY REFERENCES chapters(id) ON DELETE CASCADE,
    base TEXT NOT NULL,
    text TEXT NOT NULL
  );
  `,
  // Step 5 (13 -> 14): cleaning rules at three levels, the issues found in each chapter's reading, and what each chapter's
  // text was scanned with (spec 2026-12-29-lam-sach-van-ban). rules_hash NULL = the rules change nothing in that chapter.
  `
  CREATE TABLE text_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    scope TEXT NOT NULL,
    scope_key TEXT NOT NULL,
    kind TEXT NOT NULL,
    pattern TEXT NOT NULL,
    replacement TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    UNIQUE (scope, scope_key, kind, pattern)
  );
  CREATE TABLE text_issues (
    chapter_id INTEGER NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    line INTEGER NOT NULL,
    kind TEXT NOT NULL,
    phrase TEXT NOT NULL,
    key TEXT NOT NULL,
    snippet TEXT NOT NULL,
    suggestions TEXT NOT NULL
  );
  CREATE INDEX text_issues_chapter ON text_issues(chapter_id);
  ALTER TABLE stories ADD COLUMN rules_off TEXT NOT NULL DEFAULT '';
  ALTER TABLE chapters ADD COLUMN rules_hash TEXT;
  ALTER TABLE chapters ADD COLUMN scan_key TEXT;
  `,
  // Step 6 (14 -> 15): shared rules (scope 'chung', scope_key ''), the five switches of the library and of each story
  // (JSON; a missing key = on for the library, = follow the library for a story), and the inherited phrases a story
  // turned off (spec 2026-12-29-cau-hinh-chung-normalize). The old rules_off becomes the story's "off" switches.
  `
  ALTER TABLE settings ADD COLUMN text_switches TEXT NOT NULL DEFAULT '{}';
  ALTER TABLE stories ADD COLUMN text_switches TEXT NOT NULL DEFAULT '{}';
  UPDATE stories SET text_switches = CASE
    WHEN instr(rules_off, 'cat') > 0 AND instr(rules_off, 'che') > 0 THEN '{"cat":false,"che":false}'
    WHEN instr(rules_off, 'cat') > 0 THEN '{"cat":false}'
    WHEN instr(rules_off, 'che') > 0 THEN '{"che":false}'
    ELSE '{}' END;
  ALTER TABLE stories DROP COLUMN rules_off;
  CREATE TABLE text_rules_off (
    story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    pattern TEXT NOT NULL,
    PRIMARY KEY (story_id, kind, pattern)
  );
  `,
  // Step 7 (15 -> 16): the phrases an AI looked at for a story, with its answer (spec 2026-12-30-ai-de-xuat-quy-tac).
  // action giu/doc/sua/cat; status cho (waiting for the user) / giu (nothing to do) / bo (dismissed). No rule, reading
  // or audio state changes.
  `
  CREATE TABLE text_proposals (
    story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    phrase TEXT NOT NULL,
    action TEXT NOT NULL,
    value TEXT NOT NULL,
    sure INTEGER NOT NULL,
    count INTEGER NOT NULL,
    chapters INTEGER NOT NULL,
    snippets TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (story_id, key)
  );
  `,
  // Step 8 (16 -> 17): control of the downloads (spec 2026-12-31-dieu-khien-tai-truyen). `stories.paused` = stopped by
  // the user; `toc_next`/`toc_pages` = where the toc download stands; `check_wanted` 1 = whole toc, 2 = tail only;
  // `settings.daily_check` = the local day (YYYY-MM-DD) the daily checks were last queued; `source_stops` = sources
  // the background work must leave alone. Chapters lost to a network error or a 429 (the generic
  // `SourceTransient` message) go back to `chua-tai`.
  `
  ALTER TABLE stories ADD COLUMN paused INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE stories ADD COLUMN toc_next INTEGER;
  ALTER TABLE stories ADD COLUMN toc_pages INTEGER;
  ALTER TABLE settings ADD COLUMN daily_check TEXT;
  CREATE TABLE source_stops (
    source TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    message TEXT NOT NULL,
    retry_at INTEGER,
    at INTEGER NOT NULL
  );
  UPDATE chapters SET fetch_state = 'chua-tai', fetch_error = NULL, fetched_at = NULL
    WHERE fetch_state = 'loi-tai' AND instr(fetch_error, 'tạm thời không phản hồi') > 0;
  `,
];

export const SCHEMA_VERSION = BASE_VERSION + MIGRATIONS.length - 1;

export class Db {
  private open = true;
  constructor(private readonly db: DatabaseSync) {}

  /** False once `close` ran. */
  get isOpen(): boolean {
    return this.open;
  }

  get(sql: string, ...params: Param[]): Row | undefined {
    return this.db.prepare(sql).get(...params) as Row | undefined;
  }

  all(sql: string, ...params: Param[]): Row[] {
    return this.db.prepare(sql).all(...params) as Row[];
  }

  /** Returns the id of the inserted row and the number of changed rows. */
  run(sql: string, ...params: Param[]): { id: number; changes: number } {
    const r = this.db.prepare(sql).run(...params);
    return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
  }

  /** Runs SQL that may hold several statements (migrations, PRAGMAs). */
  exec(sql: string): void {
    this.db.exec(sql);
  }

  /** A short write transaction that takes the write lock at once (BEGIN IMMEDIATE). Never await inside `fn`. */
  tx<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const r = fn();
      this.db.exec("COMMIT");
      return r;
    } catch (e) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        // already rolled back
      }
      throw e;
    }
  }

  /** Closing twice is a no-op. */
  close(): void {
    if (!this.open) return;
    this.open = false;
    this.db.close();
  }
}

function readVersion(path: string): number {
  const probe = new DatabaseSync(path, { readOnly: true });
  try {
    // another process may hold the write lock while it migrates: wait instead of failing at once (CB-04)
    probe.exec("PRAGMA busy_timeout = 5000");
    return Number((probe.prepare("PRAGMA user_version").get() as Row).user_version);
  } finally {
    probe.close();
  }
}

/**
 * Switches to WAL. Two processes doing it at once on a new library.db can get SQLITE_BUSY without the busy handler
 * being called (SQLite avoids the deadlock), so retry for up to 5 s like `busy_timeout` would.
 */
function enableWal(raw: DatabaseSync): void {
  const until = Date.now() + 5000;
  for (;;) {
    try {
      raw.exec("PRAGMA journal_mode = WAL");
      return;
    } catch (e) {
      const busy = (e as { errcode?: number }).errcode === 5 || /database is locked/.test((e as Error)?.message ?? "");
      if (!busy || Date.now() >= until) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
}

/**
 * Opens `<path>`; `create` makes it when missing. A database written by a newer n2a (`LibraryTooNew`) or by one
 * from before phase 5 (`LibraryTooOld`) is refused before anything is written to it.
 */
export function openDb(path: string, create: boolean): Db {
  const exists = existsSync(path);
  if (!exists && !create) throw new InputError(`Không tìm thấy library.db: ${path}`);
  if (exists) {
    const v = readVersion(path);
    if (v > SCHEMA_VERSION) throw new LibraryTooNew();
    if (v > 0 && v < BASE_VERSION) throw new LibraryTooOld();
  }
  const raw = new DatabaseSync(path);
  const db = new Db(raw);
  raw.exec("PRAGMA busy_timeout = 5000");
  enableWal(raw);
  raw.exec("PRAGMA foreign_keys = ON");
  try {
    migrate(db, Number((db.get("PRAGMA user_version") as Row).user_version));
  } catch (e) {
    db.close();
    throw e;
  }
  return db;
}

/**
 * Test helper: a database holding only the first `steps` migrations (1 = the phase-5 schema, version 9), as an older
 * n2a left it. Rollback journal unless `wal`. Lives here because only this module may import node:sqlite.
 */
export function createDbAtStep(path: string, steps: number, wal: boolean): Db {
  const raw = new DatabaseSync(path);
  const db = new Db(raw);
  raw.exec(`PRAGMA journal_mode = ${wal ? "WAL" : "DELETE"}`);
  raw.exec("PRAGMA foreign_keys = ON");
  for (let i = 0; i < steps; i++) raw.exec(MIGRATIONS[i]!);
  raw.exec(`PRAGMA user_version = ${BASE_VERSION + steps - 1}`);
  return db;
}

/**
 * Applies the migrations after `knownVersion`. Each step reads `user_version` again inside its write transaction:
 * another process may have applied it between our read and our lock (two first launches at once), and a second
 * `CREATE TABLE` would fail with a raw SQLite error. A new database (`knownVersion` 0) starts at the base step.
 * A version from before phase 5 (1..8) is refused with `LibraryTooOld`, also when an older n2a migrated the file
 * between `openDb`'s check and our lock.
 */
export function migrate(db: Db, knownVersion: number): void {
  if (knownVersion > 0 && knownVersion < BASE_VERSION) throw new LibraryTooOld();
  for (let v = Math.max(knownVersion, BASE_VERSION - 1); v < SCHEMA_VERSION; v++) {
    db.tx(() => {
      const now = Number((db.get("PRAGMA user_version") as Row).user_version);
      if (now > 0 && now < BASE_VERSION) throw new LibraryTooOld();
      if (now >= v + 1) return; // already applied by someone else
      db.exec(MIGRATIONS[v - (BASE_VERSION - 1)]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}
