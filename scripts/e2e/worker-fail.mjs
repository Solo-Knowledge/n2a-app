// End-to-end: a background process that fails every time (UX-01, spec 2026-12-04-dot2-popup-worker-bi-mat).
// N2A_PROVIDER names a provider that does not exist, so the worker throws as soon as it starts. The app must show the error
// on each failure and stop the queue by itself after three, with the reason "loi-worker", instead of relaunching forever.
// Run after `npm run build:app` and `npm run build:cli` (xvfb-run -a on Linux).
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright-core";
import { outRoot, cliFile } from "../paths.mjs";

const dir = mkdtempSync(join(tmpdir(), "n2a-e2e-wf-"));
const cfg = join(dir, "cfg");
const lib = join(dir, "lib");
const cliEnv = { ...process.env, N2A_CONFIG_DIR: cfg, N2A_PROVIDER: "fake" };
delete cliEnv.N2A_LIBRARY;
const appEnv = { ...cliEnv, N2A_PROVIDER: "khong-co-provider-nay" };
const cli = (...args) => execFileSync(process.execPath, [resolve(cliFile), ...args, "--json"], { env: cliEnv, cwd: dir }).toString("utf8").trim();

let app;
try {
  cli("library", "init", lib);
  app = await electron.launch({
    args: [
      ...(process.platform === "linux" ? ["--no-sandbox"] : []),
      `--user-data-dir=${join(dir, "userdata")}`,
      resolve(outRoot, "app", "main", "index.js"),
    ],
    env: appEnv,
  });
  const page = await app.firstWindow();
  await page.getByRole("button", { name: "Truyện", exact: true }).click();
  await page.getByLabel("Tên truyện").fill("Truyện thử");
  await page.getByRole("dialog").getByRole("button", { name: "Thêm truyện", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Tiếp tục" }).click();
  await page.getByRole("heading", { name: "Truyện thử" }).waitFor();

  writeFileSync(join(dir, "1.txt"), "Chương 1: Tên\n\nĐây là chương số 1. Trời hôm nay rất đẹp.\n", "utf8");
  cli("chapter", "add", "truyen-thu", join(dir, "1.txt"));

  // The worker polls every 4 s: three failures take about 12 s.
  await page.getByText(/Hàng chờ đã tự dừng sau 3 lần lỗi/).waitFor({ timeout: 60_000 });
  // The error text the worker sent (it names the unknown provider) reached the toast: the message was not lost on exit.
  const toast = (await page.locator(".toast.error").allTextContents()).join(" | ");
  if (!toast.includes("khong-co-provider-nay")) throw new Error(`thông báo lỗi không mang nội dung lỗi của worker: ${toast}`);
  const reason = JSON.parse(cli("status")).queue.pauseReason;
  if (reason !== "loi-worker") throw new Error(`pauseReason = ${reason}, mong đợi loi-worker`);
  await page.getByText("Hàng chờ đã dừng").first().waitFor({ timeout: 10_000 });

  // No relaunch while paused: the count stays at three.
  await page.waitForTimeout(6_000);
  const status = JSON.parse(cli("status")).queue;
  if (!status.paused || status.worker) throw new Error(`hàng chờ phải đứng yên, có: ${JSON.stringify(status)}`);
  console.log("worker-fail e2e OK");
} catch (e) {
  console.error(`worker-fail e2e FAIL: ${e.stack ?? e}`);
  process.exitCode = 1;
} finally {
  await app?.close().catch(() => {});
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
