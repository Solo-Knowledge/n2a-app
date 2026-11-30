// End-to-end: opens the built Electron app (fake TTS provider), adds a story in the UI, adds a chapter from
// the CLI while the app is open (the app must notice it), and waits until the chapter shows "có video".
// Needs the Electron binary and a display (xvfb-run on Linux). Run after `npm run build:app` and `npm run build:cli`.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright-core";
import { outRoot, cliFile } from "../paths.mjs";

const dir = mkdtempSync(join(tmpdir(), "n2a-e2e-"));
const cfg = join(dir, "cfg");
const lib = join(dir, "lib");
const env = { ...process.env, N2A_CONFIG_DIR: cfg, N2A_PROVIDER: "fake" };
delete env.N2A_LIBRARY;
const cli = (...args) => execFileSync(process.execPath, [resolve(cliFile), ...args, "--json"], { env, cwd: dir }).toString("utf8").trim();

let app;
try {
  cli("library", "init", lib);
  app = await electron.launch({
    args: [...(process.platform === "linux" ? ["--no-sandbox"] : []), resolve(outRoot, "app", "main", "index.js")],
    env,
  });
  const page = await app.firstWindow();
  await page.getByRole("button", { name: "+ Truyện" }).click();
  await page.getByLabel("Tên truyện").fill("Truyện thử");
  await page.getByRole("button", { name: "Thêm truyện" }).click();
  await page.getByRole("button", { name: "Tiếp tục" }).click(); // "tự tạo ảnh tên truyện"
  await page.getByRole("heading", { name: "Truyện thử" }).waitFor();

  // Chapters added from a terminal while the app is open show up on their own.
  for (const n of [1, 2, 3, 10, 11]) {
    writeFileSync(join(dir, `${n}.txt`), `Chương ${n}: Tên\n\nĐây là chương số ${n}. Trời hôm nay rất đẹp.\n`, "utf8");
  }
  for (const n of [1, 2, 3, 10, 11]) cli("chapter", "add", "truyen-thu", join(dir, `${n}.txt`));
  await page.getByText("Chương 11: Tên").waitFor({ timeout: 15_000 });
  const titles = await page.locator(".chapters .title").allTextContents();
  const want = [1, 2, 3, 10, 11].map((n) => `Chương ${n}: Tên`);
  if (JSON.stringify(titles) !== JSON.stringify(want)) throw new Error(`thứ tự chương sai: ${titles.join(" | ")}`);

  // The auto job runs: every chapter ends up with a video.
  await page.waitForFunction(() => document.querySelectorAll(".chapters .state.co-video").length === 5, null, { timeout: 120_000 });

  // Player: "Nghe" plays the first chapter's video with its subtitle track, and the position is remembered.
  await page.getByRole("button", { name: "Nghe chương 1" }).click();
  await page.getByText("Đang nghe: Truyện thử · Chương 1").waitFor();
  await page.waitForFunction(() => {
    const v = document.querySelector("video");
    return v && v.duration > 0 && v.readyState >= 2 && v.textTracks.length === 1;
  }, null, { timeout: 30_000 });
  await page.evaluate(() => (document.querySelector("video").currentTime = 0.4));
  await page.getByRole("button", { name: "Tạm dừng" }).click().catch(() => {});
  await page.getByRole("button", { name: /Nghe tiếp/ }).waitFor({ timeout: 10_000 });
  console.log("app e2e OK");
} catch (e) {
  console.error(`app e2e FAIL: ${e.stack ?? e}`);
  process.exitCode = 1;
} finally {
  await app?.close().catch(() => {});
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
