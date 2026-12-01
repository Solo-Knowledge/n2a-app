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
  await page.getByRole("button", { name: "Truyện", exact: true }).click();
  await page.getByLabel("Tên truyện").fill("Truyện thử");
  await page.getByRole("dialog").getByRole("button", { name: "Thêm truyện", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Tiếp tục" }).click(); // "tự tạo ảnh tên truyện"
  await page.getByRole("heading", { name: "Truyện thử" }).waitFor();

  // Chapters added from a terminal while the app is open show up on their own.
  const nums = [1, 2, 3, 10, 11, 99];
  const longTitle = "Một tiêu đề rất dài ".repeat(12).trim(); // thử tràn chữ (Review Focus 1)
  const titleOf = (n) => (n === 99 ? `Chương 99: ${longTitle}` : `Chương ${n}: Tên`);
  for (const n of nums) {
    writeFileSync(join(dir, `${n}.txt`), `${titleOf(n)}\n\nĐây là chương số ${n}. Trời hôm nay rất đẹp.\n`, "utf8");
  }
  for (const n of nums) cli("chapter", "add", "truyen-thu", join(dir, `${n}.txt`));
  await page.getByText("Chương 11: Tên").waitFor({ timeout: 15_000 });
  const titles = await page.locator(".chapters .title").allTextContents();
  const want = nums.map(titleOf);
  // Tiêu đề quá dài bị core cắt bớt: chỉ so phần đầu của chương 99.
  const norm = (ts) => ts.map((t) => (t.startsWith("Chương 99:") ? "Chương 99: Một tiêu đề" : t));
  if (JSON.stringify(norm(titles)) !== JSON.stringify(norm(want))) throw new Error(`thứ tự chương sai: ${titles.join(" | ")}`);

  // The auto job runs: every chapter ends up with a video.
  await page.waitForFunction(() => document.querySelectorAll(".chapters .state.co-video").length === 6, null, { timeout: 120_000 });

  // No in-app player any more: the story screen offers its video folder instead (spec 2026-12-01-bo-trinh-phat).
  await page.getByRole("button", { name: "Mở thư mục video" }).waitFor();
  if (await page.evaluate(() => document.querySelector("video") !== null)) throw new Error("vẫn còn thẻ <video> của trình phát");

  // Font đóng gói, không rơi về font hệ thống (offline).
  if (!(await page.evaluate(() => document.fonts.check('600 14px "Be Vietnam Pro"')))) throw new Error("thiếu font Be Vietnam Pro");
  // Nút chỉ có icon phải có tên.
  const unnamed = await page.evaluate(() => [...document.querySelectorAll("button")].filter((b) => !b.textContent.trim() && !b.getAttribute("aria-label")).length);
  if (unnamed) throw new Error(`${unnamed} nút không có chữ và không có aria-label`);
  // Cửa sổ tối thiểu: không cuộn ngang ở Truyện, Thư viện, Job.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(960, 600));
  const noHScroll = async (where) => {
    const over = await page.evaluate(() => {
      const c = document.querySelector(".content");
      return Math.max(c.scrollWidth - c.clientWidth, document.documentElement.scrollWidth - document.documentElement.clientWidth);
    });
    if (over > 1) throw new Error(`${where}: cuộn ngang ${over}px ở 960×600`);
  };
  await noHScroll("Truyện");
  const nav = page.getByRole("navigation");
  await nav.getByRole("button", { name: /^Thư viện/ }).click();
  await page.getByRole("heading", { name: "Thư viện" }).waitFor();
  await noHScroll("Thư viện");
  await nav.getByRole("button", { name: /^Job/ }).click();
  await page.getByRole("heading", { name: "Job", exact: true }).waitFor();
  await noHScroll("Job");
  console.log("app e2e OK");
} catch (e) {
  console.error(`app e2e FAIL: ${e.stack ?? e}`);
  process.exitCode = 1;
} finally {
  await app?.close().catch(() => {});
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
