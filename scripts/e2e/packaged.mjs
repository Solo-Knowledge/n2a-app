// Packaged-build e2e (UX-17): runs a REAL packaged app (isPackaged = true), which `electron <file>` never is.
//   Linux: npm run build:app && npm run build:e2e-tools && xvfb-run -a npm run test:e2e:packaged   (not part of CI: it is for when the packaging changes)
// Checks what only a packaged build decides: no DevTools (F12 and Ctrl+Shift+I included), no Reload/DevTools menu items,
// a Vietnamese menu with Trợ giúp, and an About box without a link. Also that a chapter downloads through a fake proxy
// (scripts/e2e/lib/proxy-server.mjs), which needs `undici` inside the package.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ffmpegStatic from "ffmpeg-static";
import ffprobeStatic from "ffprobe-static";
import { _electron as electron } from "playwright-core";
import { libToolsFile } from "../paths.mjs";
import { fastSources } from "./lib/harness.mjs";
import { startFixtureServer } from "./lib/fixture-server.mjs";
import { startProxies } from "./lib/proxy-server.mjs";

const exe = process.argv[2] ?? resolve("dist/packaged-linux/linux-unpacked/n2a");
const dir = mkdtempSync(join(tmpdir(), "n2a-pk-"));
// A local server plays webnovel.vn so the packaged app can parse a real-structure page (node-html-parser must be in the package).
const fixtures = await startFixtureServer(fileURLToPath(new URL("../../src/core/sources/fixtures/webnovel-vn", import.meta.url)));
const proxies = await startProxies(1);
const env = {
  ...process.env, N2A_CONFIG_DIR: join(dir, "cfg"), N2A_PROVIDER: "fake", N2A_FFMPEG: ffmpegStatic, N2A_FFPROBE: ffprobeStatic.path,
  N2A_E2E: "1", N2A_LOOPBACK_ONLY: "1", N2A_SOURCE_BASE_WEBNOVEL_VN: fixtures.base, N2A_PROXY_CHECK_URL: proxies.checkUrl,
};
delete env.N2A_LIBRARY;
const t = await import(pathToFileURL(resolve(libToolsFile)).href);
const lib = join(dir, "lib");
await t.initLibrary(lib, env);
fastSources(join(dir, "cfg"));
writeFileSync(join(dir, "cfg", "proxies.txt"), `${proxies.lines[0]}\n`, "utf8");
const story = await t.addStory(lib, { name: "Truyện đóng gói" }, env);
const chapterFile = join(dir, "1.txt");
writeFileSync(chapterFile, "Chương 1: Tên\n\nĐây là chương thử. Trời hôm nay rất đẹp.\n", "utf8");
await t.addChapter(lib, story.slug, chapterFile, env);

let failed = 0;
const ok = (c, m) => { console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) failed++; };
let app;
try {
  app = await electron.launch({
    executablePath: exe,
    args: [...(process.platform === "linux" ? ["--no-sandbox"] : []), `--user-data-dir=${join(dir, "userdata")}`],
    env,
  });
  const page = await app.firstWindow();
  await page.getByRole("button", { name: "Truyện", exact: true }).waitFor();
  ok(await app.evaluate(({ app: a }) => a.isPackaged), "app.isPackaged = true (đây là bản đóng gói thật)");

  const labels = await app.evaluate(({ Menu }) => {
    const all = [];
    const walk = (items) => items.forEach((i) => { all.push(i.label); if (i.submenu) walk(i.submenu.items); });
    walk(Menu.getApplicationMenu().items);
    return all;
  });
  const top = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map((i) => i.label));
  ok(JSON.stringify(top) === JSON.stringify(["Tệp", "Chỉnh sửa", "Xem", "Cửa sổ", "Trợ giúp"]), `menu tiếng Việt: ${top.join(", ")}`);
  ok(!labels.some((l) => /Công cụ nhà phát triển|Tải lại/.test(l)), "menu không có Tải lại / Công cụ nhà phát triển");

  // Electron has no F12 handler of its own, so the keys prove little: what decides is whether DevTools CAN open.
  // openDevTools() opens asynchronously, hence the wait; with `devTools: true` this opens and the check below fails.
  const devtoolsOpen = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.webContents.isDevToolsOpened()));
  await page.keyboard.press("F12");
  await page.keyboard.press("Control+Shift+I");
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.openDevTools({ mode: "detach" }));
  await page.waitForTimeout(2500);
  ok(!(await devtoolsOpen()), "DevTools không mở được (phím tắt và openDevTools() từ main)");

  const deadline = Date.now() + 60_000;
  let state;
  while (Date.now() < deadline) {
    state = (await t.status(lib, undefined, env)).stories[0].chapters[0].state;
    if (state === "co-audio") break;
    await new Promise((r) => setTimeout(r, 500));
  }
  ok(state === "co-audio", `tiến trình nền của bản đóng gói chạy xong một chương (runAsNode tắt): ${state}`);
  const thumb = (await t.showStory(lib, story.slug, env)).thumbnail;
  ok(existsSync(join(lib, story.slug, thumb)), "thumbnail tự tạo có file (truyện tạo bằng lib-tools ở tiến trình test)");

  // A story added in the UI: the packaged app draws the thumbnail with its own font (<resources>/fonts).
  await page.getByRole("button", { name: "Truyện", exact: true }).click();
  await page.getByLabel("Tên truyện").fill("Truyện giao diện");
  await page.getByRole("dialog").getByRole("button", { name: "Thêm truyện", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Tiếp tục" }).click(); // "tự tạo ảnh tên truyện"
  await page.getByRole("heading", { name: "Truyện giao diện" }).waitFor();
  const uiSlug = (await t.status(lib, undefined, env)).stories.find((s) => s.name === "Truyện giao diện")?.slug;
  const uiThumb = uiSlug && (await t.showStory(lib, uiSlug, env)).thumbnail;
  ok(!!uiThumb && existsSync(join(lib, uiSlug, uiThumb)), `truyện tạo trong app đóng gói có thumbnail tự tạo bằng font của app: ${uiThumb}`);

  // Discover: the packaged app reads the source's page (suggestions) through its bundled HTML parser.
  await page.getByRole("navigation").getByRole("button", { name: /^Discover/ }).click();
  const rows = await page.getByText("Bảng xếp hạng", { exact: false }).first().waitFor({ timeout: 30_000 }).then(() => true, () => false);
  ok(rows, "Discover trong bản đóng gói đọc được đề xuất từ nguồn (node-html-parser có trong gói)");

  // Through a fake proxy: the source is switched on in config.json (read at every call), a one-chapter story is saved.
  const cfgFile = join(dir, "cfg", "config.json");
  const cfg = JSON.parse(readFileSync(cfgFile, "utf8"));
  cfg.sources["webnovel-vn"] = { ...cfg.sources["webnovel-vn"], proxy: true };
  cfg.proxy = { ...cfg.proxy, use: { discover: true, toc: true, chapters: true } };
  writeFileSync(cfgFile, JSON.stringify(cfg, null, 2), "utf8");
  fixtures.setState({ lastChapter: 1, openUpTo: 1, lastPage: 1 });
  const n0 = fixtures.requests.length;
  const saved = await page.evaluate((u) => window.n2a.invoke("discoverSave", ["webnovel-vn", u]), `${fixtures.base}huyen-giam-tien-toc/`);
  const texts = () => {
    const d = new DatabaseSync(join(lib, "library.db"));
    try { return d.prepare("SELECT count(*) n FROM chapters WHERE fetch_state IS NULL AND source_url IS NOT NULL").get().n; } finally { d.close(); }
  };
  const until = Date.now() + 60_000;
  while (saved.ok && texts() < 1 && Date.now() < until) await new Promise((r) => setTimeout(r, 300));
  const ips = [...new Set(fixtures.from.slice(n0))];
  ok(saved.ok && texts() === 1, `bản đóng gói tải được một chương qua proxy giả (undici có trong gói): ${saved.ok ? texts() : saved.error.message}`);
  ok(ips.length === 1 && ips[0] === proxies.exits[0], `mọi lượt tới trang đi qua proxy (${ips.join(", ")})`);
} finally {
  await app?.close().catch(() => {});
  await fixtures.close();
  await proxies.close();
}
if (failed) { console.error(`packaged e2e: ${failed} bước hỏng`); process.exit(1); }
console.log("packaged e2e OK");
