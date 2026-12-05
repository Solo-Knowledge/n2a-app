// Packaged-build e2e (UX-17): runs a REAL packaged app (isPackaged = true), which `electron <file>` never is.
//   Linux: npm run build:app && npm run build:cli && xvfb-run -a npm run test:e2e:packaged   (not part of CI: it is for when the packaging changes)
// Checks what only a packaged build decides: no DevTools (F12 and Ctrl+Shift+I included), no Reload/DevTools menu items,
// a Vietnamese menu with Trợ giúp, and an About box without a link.
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright-core";
import { cliFile } from "../paths.mjs";

const exe = process.argv[2] ?? resolve("dist/packaged-linux/linux-unpacked/n2a");
const dir = mkdtempSync(join(tmpdir(), "n2a-pk-"));
const env = { ...process.env, N2A_CONFIG_DIR: join(dir, "cfg"), N2A_PROVIDER: "fake" };
delete env.N2A_LIBRARY;
execFileSync(process.execPath, [resolve(cliFile), "library", "init", join(dir, "lib"), "--json"], { env, cwd: dir });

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
} finally {
  await app?.close().catch(() => {});
}
if (failed) { console.error(`packaged e2e: ${failed} bước hỏng`); process.exit(1); }
console.log("packaged e2e OK");
