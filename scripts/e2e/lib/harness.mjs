// Shared setup for the e2e flows (scripts/e2e/flows): temp config + library, userData isolated with --user-data-dir (E2E-02),
// fake provider, helpers to stub native dialogs and to fast-forward cache time in library.db.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { _electron as electron } from "playwright-core";
import { libToolsFile, outRoot } from "../../paths.mjs";
/** Every story source of the app: `fastSources` lifts their limit. */
const SOURCE_IDS = ["webnovel-vn", "truyenhh-com", "metruyenchu-com-vn"];
/**
 * Writes `perSecond: 100` for every source into `<cfgDir>/config.json` (other keys kept), so a flow against a local fake
 * site does not wait for the default 5 calls a second. The minute and hour fields stay empty.
 */
export function fastSources(cfgDir) {
  const file = join(cfgDir, "config.json");
  const cur = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const sources = cur.sources ?? {};
  for (const id of SOURCE_IDS) sources[id] = { ...sources[id], limit: { ...sources[id]?.limit, perSecond: 100 } };
  mkdirSync(cfgDir, { recursive: true });
  writeFileSync(file, JSON.stringify({ ...cur, sources }, null, 2), "utf8");
}
/**
 * Starts the built app on a throw-away config + library. Needs `npm run build:e2e-tools && npm run build:app` and a display.
 * The sources run at `fastSources` speed unless `defaultLimits` (a flow about the limits themselves).
 */
export async function start({ withChapter = true, defaultLimits = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "n2a-d-"));
  const cfg = join(dir, "cfg"), lib = join(dir, "lib");
  const env = { ...process.env, N2A_CONFIG_DIR: cfg, N2A_PROVIDER: "fake", N2A_LOOPBACK_ONLY: "1" };
  delete env.N2A_LIBRARY;
  const tools = await import(pathToFileURL(resolve(libToolsFile)).href);
  await tools.initLibrary(lib, env);
  await tools.addStory(lib, { name: "Truyện thử" }, env);
  const chap = (n) => { const f = join(dir, `${n}.txt`); writeFileSync(f, `Chương ${n}: Tên\n\nĐây là chương số ${n}. Trời hôm nay rất đẹp.\n`, "utf8"); return f; };
  if (withChapter) await tools.addChapter(lib, "truyen-thu", chap(1), env);
  if (!defaultLimits) fastSources(cfg);
  const launch = (extra = []) => electron.launch({ args: [...(process.platform === "linux" ? ["--no-sandbox"] : []), `--user-data-dir=${join(dir, "ud")}`, resolve(outRoot, "app", "main", "index.js"), ...extra], env });
  let app = await launch();
  let page = await app.firstWindow();
  const db = (fn) => { const d = new DatabaseSync(join(lib, "library.db")); try { d.exec("PRAGMA busy_timeout = 5000"); return fn(d); } finally { d.close(); } };
  // Native dialogs: the next call answers with `paths` (null = cancel). `save` the same for showSaveDialog.
  const stubOpen = (paths) => app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async (...a) => { globalThis.__lastOpen = a; return p ? { canceled: false, filePaths: p } : { canceled: true, filePaths: [] }; }; }, paths);
  const stubSave = (path) => app.evaluate(({ dialog }, p) => { dialog.showSaveDialog = async () => (p ? { canceled: false, filePath: p } : { canceled: true }); }, path);
  const h = {};
  // Opens the app again on the same config, library and user data (after the old one was closed or killed).
  const relaunch = async (extra) => { app = await launch(extra); page = await app.firstWindow(); h.app = app; h.page = page; return page; };
  const close = async () => { await app.close().catch(() => {}); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); };
  return Object.assign(h, { dir, cfg, lib, env, tools, app, page, db, stubOpen, stubSave, chap, close, relaunch, existsSync });
}
// A hidden menu (narrow window or the user's choice) is shown first with "Hiện menu".
export async function nav(page, name) {
  const item = page.getByRole("navigation", { name: "Điều hướng" }).getByRole("button", { name: new RegExp(`^${name}`) });
  const show = page.getByRole("button", { name: /^Hiện menu/ });
  await item.or(show).first().waitFor();
  if (!(await item.isVisible())) await show.click();
  await item.click();
}
export const ok = (c, m) => { if (!c) throw new Error(m); console.log("ok  ", m); };
export async function run(name, body) {
  let h; const t0 = Date.now();
  try { h = await start(body.opts); await body(h); console.log(`${name} OK (${Date.now() - t0} ms)`); }
  catch (e) { console.error(`${name} FAIL: ${e.stack ?? e}`); process.exitCode = 1; }
  finally { await h?.close(); }
}
