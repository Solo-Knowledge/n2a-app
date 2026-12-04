// Shared setup for the e2e flows (scripts/e2e/flows): temp config + library, userData isolated with --user-data-dir (E2E-02),
// fake provider, helpers to stub native dialogs and to fast-forward cache time in library.db.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright-core";
import { cliFile, outRoot } from "../../paths.mjs";
/** Starts the built app on a throw-away config + library. Needs `npm run build:cli && npm run build:app` and a display. */
export async function start({ withChapter = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "n2a-d-"));
  const cfg = join(dir, "cfg"), lib = join(dir, "lib");
  const env = { ...process.env, N2A_CONFIG_DIR: cfg, N2A_PROVIDER: "fake" };
  delete env.N2A_LIBRARY;
  const cli = (...a) => execFileSync(process.execPath, [resolve(cliFile), ...a, "--json"], { env, cwd: dir }).toString("utf8").trim();
  cli("library", "init", lib);
  cli("story", "add", "--name", "Truyện thử");
  const chap = (n) => { const f = join(dir, `${n}.txt`); writeFileSync(f, `Chương ${n}: Tên\n\nĐây là chương số ${n}. Trời hôm nay rất đẹp.\n`, "utf8"); return f; };
  if (withChapter) cli("chapter", "add", "truyen-thu", chap(1));
  const app = await electron.launch({ args: [...(process.platform === "linux" ? ["--no-sandbox"] : []), `--user-data-dir=${join(dir, "ud")}`, resolve(outRoot, "app", "main", "index.js")], env });
  const page = await app.firstWindow();
  const db = (fn) => { const d = new DatabaseSync(join(lib, "library.db")); try { d.exec("PRAGMA busy_timeout = 5000"); return fn(d); } finally { d.close(); } };
  // Native dialogs: the next call answers with `paths` (null = cancel). `save` the same for showSaveDialog.
  const stubOpen = (paths) => app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async (...a) => { globalThis.__lastOpen = a; return p ? { canceled: false, filePaths: p } : { canceled: true, filePaths: [] }; }; }, paths);
  const stubSave = (path) => app.evaluate(({ dialog }, p) => { dialog.showSaveDialog = async () => (p ? { canceled: false, filePath: p } : { canceled: true }); }, path);
  const close = async () => { await app.close().catch(() => {}); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); };
  return { dir, cfg, lib, cli, app, page, db, stubOpen, stubSave, chap, close, existsSync };
}
export const nav = (page, name) => page.getByRole("navigation").getByRole("button", { name: new RegExp(`^${name}`) }).click();
export const ok = (c, m) => { if (!c) throw new Error(m); console.log("ok  ", m); };
export async function run(name, body) {
  let h; const t0 = Date.now();
  try { h = await start(body.opts); await body(h); console.log(`${name} OK (${Date.now() - t0} ms)`); }
  catch (e) { console.error(`${name} FAIL: ${e.stack ?? e}`); process.exitCode = 1; }
  finally { await h?.close(); }
}
