// Check and sync with the source (phase 6b): new chapters, a chapter gone from the source, a chapter that opened, content sync
// with a conflict ("Khác nguồn") resolved by the user, and a check cut by closing the app that leaves nothing half done.
// A local server plays webnovel.vn and changes between checks (scripts/e2e/lib/fixture-server.mjs, `setState`).
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";
import { outRoot } from "../../paths.mjs";
import { startFixtureServer } from "../lib/fixture-server.mjs";
import { nav, ok, run } from "../lib/harness.mjs";

const server = await startFixtureServer(fileURLToPath(new URL("../../../src/core/sources/fixtures/webnovel-vn", import.meta.url)));
process.env.N2A_E2E = "1";
process.env.N2A_SOURCE_BASE_WEBNOVEL_VN = server.base;
process.env.N2A_SOURCE_MIN_GAP_MS = "20";

const flow = async (h) => {
  let { page } = h;
  const closeFirst = h.close;
  h.close = async () => { await h.app.close().catch(() => {}); await closeFirst(); };
  const watch = (p) => p.on("pageerror", (e) => console.error(`[pageerror] ${e.message}`));
  watch(page);
  const count = (where = "1") => h.db((d) => d.prepare(`SELECT count(*) n FROM chapters WHERE ${where}`).get().n);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const row = (pos) => page.locator(".chapters li").filter({ has: page.locator(".pos", { hasText: new RegExp(`^${pos}$`) }) });
  const openStory = async () => {
    await nav(page, "Thư viện");
    await page.locator(".story-card", { hasText: "Huyền Giám Tiên Tộc" }).first().click();
    await page.locator(".chapters").waitFor({ timeout: 30_000 });
  };

  // 1. Save the story and wait for the 20 open chapters.
  await nav(page, "Discover");
  await page.getByLabel("Tìm truyện").fill("huyền giám");
  await page.getByLabel("Tìm truyện").press("Enter");
  await page.locator(".discover-card", { hasText: "Huyền Giám Tiên Tộc" }).first().click();
  await page.getByRole("button", { name: "Lưu vào thư viện" }).click();
  await page.locator(".chapters").waitFor({ timeout: 30_000 });
  const t0 = Date.now();
  const tocDone = () => h.db((d) => d.prepare("SELECT toc_done n FROM stories ORDER BY id DESC LIMIT 1").get().n);
  while (!tocDone() || count("fetch_state IS NULL AND source_url IS NOT NULL") < 20 || count("fetch_state = 'chua-tai'") > 0) {
    if (Date.now() - t0 > 180_000) throw new Error("truyện chưa tải xong mục lục và 20 chương đầu");
    await sleep(200);
  }
  ok(true, "đã lưu truyện: mục lục đủ, 20 chương đầu có văn bản");
  const total0 = count();

  // 2-3. The site changes; check for new chapters.
  server.setState({ lastChapter: 3637, openUpTo: 22, gone: [5], changed: [1, 2] });
  await page.getByRole("button", { name: "Kiểm tra chương mới" }).click();
  await page.locator(".source-line", { hasText: /Đã kiểm .*\+2 chương mới/ }).waitFor({ timeout: 120_000 });
  ok(true, "dòng 'Đã kiểm' báo +2 chương mới");

  // 4. What the check did.
  ok(count() === total0 + 2, `thêm đúng 2 chương (${total0} -> ${count()})`);
  ok(count("position IN (21, 22) AND fetch_state IS NULL") === 2, "chương 21-22 đã mở khoá và có văn bản");
  await row(5).getByText("Không còn ở nguồn").waitFor({ timeout: 15_000 });
  ok(true, "chương 5 có nhãn 'Không còn ở nguồn'");
  await nav(page, "Thư viện");
  await page.locator(".story-card", { hasText: "Huyền Giám Tiên Tộc" }).locator(".story-badge.new", { hasText: /^\+\d+ mới$/ }).waitFor({ timeout: 15_000 });
  ok(true, "thẻ thư viện có nhãn '+N mới'");

  // 5. Edit chapter 1 by hand, sync everything: chapter 1 differs from the source, chapter 2 takes the new text.
  await openStory();
  await row(1).locator("button.title").click();
  const drawer = page.getByRole("dialog", { name: "Chương 1" });
  await drawer.getByRole("tab", { name: "Sửa" }).click();
  await drawer.getByLabel("Nội dung").fill("Bản sửa tay của tôi.");
  await drawer.getByRole("button", { name: "Lưu", exact: true }).click();
  await drawer.getByRole("tab", { name: "Đọc" }).waitFor({ timeout: 15_000 });
  await drawer.getByRole("button", { name: "Đóng" }).click();
  await drawer.waitFor({ state: "detached", timeout: 15_000 });
  await page.getByRole("button", { name: "Đồng bộ nội dung" }).click();
  await page.getByRole("button", { name: "Tất cả chương" }).click();
  await page.getByRole("dialog", { name: "Xác nhận" }).getByRole("button", { name: "Đồng bộ", exact: true }).click();
  await page.getByRole("dialog", { name: "Xác nhận" }).waitFor({ state: "detached" });
  await row(1).getByText("Khác nguồn").waitFor({ timeout: 120_000 });
  ok(true, "chương 1 (sửa tay, nguồn cũng đổi) có nhãn 'Khác nguồn'");
  await row(2).locator("button.title").click();
  await page.getByRole("dialog", { name: "Chương 2" }).locator(".drawer-text", { hasText: "Đoạn giả mới số" }).waitFor({ timeout: 30_000 });
  ok(true, "chương 2 đã lấy văn bản mới từ nguồn");
  await page.getByRole("dialog", { name: "Chương 2" }).getByRole("button", { name: "Đóng" }).click();
  await page.getByRole("dialog", { name: "Chương 2" }).waitFor({ state: "detached" });
  await row(1).locator("button.title").click();
  await page.getByRole("dialog", { name: "Chương 1" }).getByRole("button", { name: "Giữ bản của tôi" }).click();
  await page.getByRole("dialog", { name: "Chương 1" }).getByRole("button", { name: "Giữ bản của tôi" }).waitFor({ state: "detached", timeout: 15_000 });
  await page.getByRole("dialog", { name: "Chương 1" }).getByRole("button", { name: "Đóng" }).click();
  await page.getByRole("dialog", { name: "Chương 1" }).waitFor({ state: "detached" });
  await page.waitForFunction(() => ![...document.querySelectorAll(".chapters li")].some((li) => li.textContent?.includes("Khác nguồn")), null, { timeout: 15_000 });
  ok(true, "'Giữ bản của tôi': nhãn 'Khác nguồn' mất");

  // 6. Close the app in the middle of a check: nothing half done, and the check finishes after reopening.
  server.setState({ lastChapter: 3639 });
  server.setDelay(300);
  server.setTocDelay(150); // 182 pages: the 'Kiểm mục lục' line stays for about half a minute
  const before = count();
  await page.getByRole("button", { name: "Kiểm tra chương mới" }).click();
  await page.locator(".source-line", { hasText: /kiểm mục lục/i }).waitFor({ timeout: 30_000 });
  await h.app.close();
  server.setDelay(0);
  server.setTocDelay(0);
  ok(count() === before, `đóng app khi đang 'Kiểm mục lục': số chương không đổi (${before})`);
  h.app = await electron.launch({ args: [...(process.platform === "linux" ? ["--no-sandbox"] : []), `--user-data-dir=${join(h.dir, "ud")}`, resolve(outRoot, "app", "main", "index.js")], env: h.env });
  page = await h.app.firstWindow();
  watch(page);
  await openStory();
  const check = page.getByRole("button", { name: "Kiểm tra chương mới" });
  await sleep(2000);
  if (await check.isEnabled()) await check.click(); // not resumed by itself: ask again
  const t1 = Date.now();
  while (count() < before + 2) {
    if (Date.now() - t1 > 120_000) throw new Error(`lần kiểm sau khi mở lại không xong (${count()}/${before + 2})`);
    await sleep(200);
  }
  await page.locator(".source-line", { hasText: /^Đã kiểm/ }).waitFor({ timeout: 60_000 });
  ok(count() === before + 2, `mở lại: lần kiểm chạy tới 'Đã kiểm', thêm 2 chương (${before} -> ${count()})`);
};
flow.opts = { withChapter: false };
try { await run("d6b-source-check", flow); } finally { await server.close(); }
