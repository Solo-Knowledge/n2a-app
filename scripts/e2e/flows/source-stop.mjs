// Stop and resume the downloads of a story (spec docs/superpowers/specs/2026-12-31-dieu-khien-tai-truyen-design.md):
// a site that answers 429 stops its source at once (no chapter marked as a download error, no request after that, not even
// after reopening the app), "Tiếp tục" goes on without fetching a chapter twice, "Dừng" then "Tải nội dung" downloads only
// the picked chapters of a paused story, and the daily check of a new day stopped by the site is resumed from the library
// with the notice's "Giữ nguyên, tiếp tục", reading only the end of the toc. A local server plays webnovel.vn (scripts/e2e/lib/fixture-server.mjs,
// `setLimit` makes it answer 429).
import { fileURLToPath } from "node:url";
import { startFixtureServer } from "../lib/fixture-server.mjs";
import { nav, ok, run } from "../lib/harness.mjs";

const server = await startFixtureServer(fileURLToPath(new URL("../../../src/core/sources/fixtures/webnovel-vn", import.meta.url)));
process.env.N2A_E2E = "1";
process.env.N2A_SOURCE_BASE_WEBNOVEL_VN = server.base;
const SLUG = "/huyen-giam-tien-toc/";
const isToc = (r) => r === SLUG || new RegExp(`^${SLUG}\\d+/$`).test(r);

const flow = async (h) => {
  let { page } = h;
  const watch = (p) => p.on("pageerror", (e) => console.error(`[pageerror] ${e.message}`));
  watch(page);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const count = (where = "1") => h.db((d) => d.prepare(`SELECT count(*) n FROM chapters WHERE ${where}`).get().n);
  const story = () => h.db((d) => d.prepare("SELECT id, paused, toc_done, check_wanted FROM stories WHERE source IS NOT NULL ORDER BY id DESC LIMIT 1").get());
  const texts = () => count("fetch_state IS NULL AND source_url IS NOT NULL");
  const until = async (cond, what, ms = 120_000) => {
    const t0 = Date.now();
    while (!cond()) {
      if (Date.now() - t0 > ms) throw new Error(`${what}: chưa xong sau ${ms / 1000} giây`);
      await sleep(200);
    }
  };
  const state = () => page.locator(".fetch-state:not(.blocked-notice)"); // the story's own line, not the stop notice
  const openStory = async () => {
    await nav(page, "Thư viện");
    await page.locator(".story-card", { hasText: "Huyền Giám Tiên Tộc" }).first().click();
    await page.locator(".chapters").waitFor({ timeout: 30_000 });
  };
  const reopen = async () => {
    await h.app.close();
    page = await h.relaunch();
    watch(page);
  };
  // A chapter page that really answered (a 429 is not a download).
  const served = (n) => {
    const p = `${SLUG}chuong-${n}/`;
    return server.requests.filter((r) => r === p).length - server.limited.filter((r) => r === p).length;
  };

  // 1. Save the story while the site allows 8 more requests: the source stops at the first 429.
  await nav(page, "Discover");
  await page.getByLabel("Tìm truyện").fill("huyền giám");
  await page.getByLabel("Tìm truyện").press("Enter");
  await page.locator(".discover-card", { hasText: "Huyền Giám Tiên Tộc" }).first().click();
  const save = page.getByRole("button", { name: "Lưu vào thư viện" });
  await save.waitFor({ timeout: 30_000 });
  server.setLimit({ after: 8, retryAfter: 300 });
  await save.click();
  await page.locator(".chapters").waitFor({ timeout: 30_000 });
  await state().filter({ hasText: /giới hạn lượt tải · nên thử lại sau \d{1,2}:\d{2}/ }).waitFor({ timeout: 60_000 });
  ok(true, "trang trả 429: hiện 'giới hạn lượt tải · nên thử lại sau HH:MM'");
  ok(server.limited.length === 3, `429: một lần gọi và 2 lần thử lại ngay, rồi dừng (${server.limited.length})`);
  ok(count("fetch_state = 'loi-tai'") === 0, "không có chương 'loi-tai'");
  const got1 = texts();
  ok(got1 > 0 && got1 < 20, `đã có ${got1} chương trước khi bị giới hạn`);
  const seen1 = server.requests.length;
  await sleep(3000);
  ok(server.requests.length === seen1, `3 giây sau: không có yêu cầu nào tới trang (${seen1})`);

  // 2. Reopen the app: still stopped, no request.
  await reopen();
  await openStory();
  await state().filter({ hasText: /giới hạn lượt tải/ }).waitFor({ timeout: 30_000 });
  await sleep(3000);
  ok(server.requests.length === seen1, `mở lại app: vẫn dừng, không có yêu cầu nào (${server.requests.length})`);
  ok(texts() === got1, "mở lại app: số chương có chữ không đổi");

  // 3. The site lets n2a in again; "Tiếp tục" downloads more, no chapter twice.
  server.setLimit(null);
  server.setDelay(300); // slow enough to press "Dừng" in step 4 while chapters still wait
  await state().getByRole("button", { name: "Tiếp tục" }).click();
  await until(() => texts() >= got1 + 3, "tải tiếp sau 'Tiếp tục'", 60_000);
  const withText = h.db((d) => d.prepare("SELECT position FROM chapters WHERE fetch_state IS NULL AND source_url IS NOT NULL").all().map((r) => r.position));
  const twice = withText.filter((n) => served(n) !== 1);
  ok(twice.length === 0, `'Tiếp tục' tải thêm chương (${got1} -> ${withText.length}), không chương nào tải hai lần${twice.length ? ` (${twice.join(", ")})` : ""}`);

  // 4. "Dừng" while chapters wait, then "Tải nội dung" of two picked chapters, then "Tiếp tục".
  server.setDelay(10_000);
  await state().getByRole("button", { name: "Dừng" }).click();
  await state().filter({ hasText: /^Đã dừng/ }).waitFor({ timeout: 15_000 });
  ok(story().paused === 1, "bấm 'Dừng': hiện 'Đã dừng', truyện ở trạng thái dừng");
  server.setDelay(0);
  await sleep(1000);
  const waiting = h.db((d) => d.prepare("SELECT position FROM chapters WHERE fetch_state = 'chua-tai' AND position <= 20 ORDER BY position").all().map((r) => r.position));
  ok(waiting.length >= 3, `còn ${waiting.length} chương mở chưa tải`);
  const picked = waiting.slice(-2);
  const textsBefore = texts();
  for (const n of picked) await page.getByLabel(`Chọn chương ${n}`, { exact: true }).check();
  await page.getByRole("button", { name: "Tải nội dung" }).click();
  await page.getByText("Đã đưa 2 chương vào hàng chờ tải.").waitFor({ timeout: 15_000 });
  await until(() => count(`position IN (${picked.join(", ")}) AND fetch_state IS NULL`) === 2, "tải 2 chương đã chọn", 60_000);
  await sleep(1500);
  ok(texts() === textsBefore + 2, `'Tải nội dung': đúng 2 chương đã chọn (${picked.join(", ")}) có chữ, không chương nào khác`);
  ok(story().paused === 1, "truyện vẫn dừng sau 'Tải nội dung'");
  await state().filter({ hasText: /^Đã dừng/ }).waitFor({ timeout: 15_000 });
  await state().getByRole("button", { name: "Tiếp tục" }).click();
  await until(() => story().toc_done === 1 && count("fetch_state = 'chua-tai' AND gone_at IS NULL") === 0, "tải xong sau 'Tiếp tục'", 180_000);
  ok(count("position <= 20 AND fetch_state IS NULL") === 20 && count("fetch_state = 'loi-tai'") === 0, "'Tiếp tục': mục lục xong, chương 1–20 có chữ, không chương lỗi");

  // 5. The next day the daily check is stopped by the site; the library shows the notice with "Giữ nguyên, tiếp tục".
  await h.app.close();
  const yesterday = new Date(Date.now() - 86_400_000);
  const pad = (n) => String(n).padStart(2, "0");
  const day = `${yesterday.getFullYear()}-${pad(yesterday.getMonth() + 1)}-${pad(yesterday.getDate())}`;
  h.db((d) => {
    d.prepare("UPDATE settings SET daily_check = ?").run(day);
    d.prepare("UPDATE stories SET checked_at = ? WHERE source IS NOT NULL").run(yesterday.getTime());
  });
  const total = count();
  server.setState({ lastChapter: 3637 });
  server.setLimit({ after: 1, retryAfter: 300 });
  page = await h.relaunch();
  watch(page);
  await nav(page, "Thư viện");
  const notice = page.locator(".blocked-notice", { hasText: "Đã dừng tải từ webnovel.vn: IP nhà bị chặn" });
  const resume = notice.getByRole("button", { name: "Giữ nguyên, tiếp tục" });
  await resume.waitFor({ timeout: 60_000 });
  await notice.filter({ hasText: "Còn 1 truyện chưa kiểm." }).waitFor({ timeout: 15_000 });
  ok(count() === total, "tự kiểm bị giới hạn: thư viện hiện thông báo dừng với 'Còn 1 truyện chưa kiểm.', chưa thêm chương");
  server.setLimit(null);
  const from = server.requests.length;
  await resume.click();
  await until(() => count() === total + 2 && story().check_wanted === 0, "kiểm tra sau 'Giữ nguyên, tiếp tục'", 60_000);
  const tocReads = server.requests.slice(from).filter(isToc).length;
  ok(tocReads <= 3, `'Giữ nguyên, tiếp tục': thêm 2 chương, đọc ${tocReads} trang mục lục (tối đa 3)`);
  await notice.waitFor({ state: "detached", timeout: 15_000 });
  ok(true, "thông báo dừng mất khi kiểm xong");
};
flow.opts = { withChapter: false };
try { await run("source-stop", flow); } finally { await server.close(); }
