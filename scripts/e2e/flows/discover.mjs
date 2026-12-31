// Discover (phase 6a): suggestions, search, story detail, save into the library, free chapters download in the background,
// locked ones are marked, an audio range job skips chapters without text, and a download cut by closing the app resumes
// without fetching the finished chapters again. A local server plays webnovel.vn (scripts/e2e/lib/fixture-server.mjs).
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";
import { outRoot } from "../../paths.mjs";
import { startFixtureServer } from "../lib/fixture-server.mjs";
import { nav, ok, run } from "../lib/harness.mjs";

const server = await startFixtureServer(fileURLToPath(new URL("../../../src/core/sources/fixtures/webnovel-vn", import.meta.url)));
// The harness copies process.env into the app's environment.
process.env.N2A_E2E = "1";
process.env.N2A_SOURCE_BASE_WEBNOVEL_VN = server.base;
process.env.N2A_SOURCE_MIN_GAP_MS = "20";
const chapterHits = (n) => server.requests.filter((r) => r === `/huyen-giam-tien-toc/chuong-${n}/`).length;

const flow = async (h) => {
  let { page } = h;
  const closeFirst = h.close; // the app is relaunched below: the harness must close the current one
  h.close = async () => { await h.app.close().catch(() => {}); await closeFirst(); };
  page.on("pageerror", (e) => console.error(`[pageerror] ${e.message}`));
  const texts = () => h.db((d) => d.prepare("SELECT count(*) n FROM chapters WHERE fetch_state IS NULL AND source_url IS NOT NULL").get().n);

  await nav(page, "Discover");
  await page.getByText("Bảng xếp hạng", { exact: false }).first().waitFor({ timeout: 30_000 });
  await page.getByText("Truyện mới ra mắt", { exact: false }).first().waitFor({ timeout: 5000 });
  ok((await page.locator(".discover-block").count()) === 2, "Discover có hai hàng đề xuất");

  await page.getByLabel("Tìm truyện").fill("huyền giám");
  await page.getByLabel("Tìm truyện").press("Enter");
  const hit = page.locator(".discover-card", { hasText: "Huyền Giám Tiên Tộc" }).first();
  await hit.waitFor({ timeout: 30_000 });
  ok(true, "tìm 'huyền giám' có kết quả");
  await hit.click();
  await page.getByText("Chỉ tải chương miễn phí", { exact: false }).waitFor({ timeout: 30_000 });
  ok(true, "chi tiết nói 'Chỉ tải chương miễn phí'");

  server.setDelay(300); // the first run is slow so the app can be closed in the middle of the downloads
  await page.getByRole("button", { name: "Lưu vào thư viện" }).click();
  await page.getByRole("dialog").waitFor({ state: "detached", timeout: 30_000 });
  await page.locator(".chapters").waitFor({ timeout: 30_000 });
  ok(true, "Lưu vào thư viện chuyển sang màn hình truyện");

  // Close in the middle of the downloads: some chapters have text, not all of the open ones.
  await page.waitForFunction(() => document.querySelectorAll(".chapters li").length >= 20, null, { timeout: 120_000 });
  const t0 = Date.now();
  while (texts() < 3) { if (Date.now() - t0 > 60_000) throw new Error("không có chương nào tải được"); await new Promise((r) => setTimeout(r, 100)); }
  await h.app.close();
  const doneAtClose = h.db((d) => d.prepare("SELECT source_url u FROM chapters WHERE fetch_state IS NULL AND source_url IS NOT NULL").all().map((r) => r.u));
  ok(doneAtClose.length >= 3 && doneAtClose.length < 20, `đóng app khi đang tải: ${doneAtClose.length}/20 chương đã có văn bản`);
  const hitsAtClose = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i + 1, chapterHits(i + 1)]));

  server.setDelay(0);
  server.setTocDelay(100); // the table of contents is still loading when the audio job is made below
  h.app = await electron.launch({ args: [...(process.platform === "linux" ? ["--no-sandbox"] : []), `--user-data-dir=${join(h.dir, "ud")}`, resolve(outRoot, "app", "main", "index.js")], env: h.env });
  page = await h.app.firstWindow();
  page.on("pageerror", (e) => console.error(`[pageerror] ${e.message}`));
  await nav(page, "Thư viện");
  await page.locator(".story-card", { hasText: "Huyền Giám Tiên Tộc" }).first().click();
  await page.waitForFunction(() => document.querySelectorAll(".chapters li").length >= 20, null, { timeout: 60_000 });
  const t1 = Date.now();
  while (texts() < 20) { if (Date.now() - t1 > 120_000) throw new Error(`chỉ có ${texts()}/20 chương sau khi mở lại`); await new Promise((r) => setTimeout(r, 200)); }
  ok(true, "mở lại thì tải tiếp: chương 1–20 đều có văn bản");
  await page.locator(".chapters .status-dot", { hasText: "Bị khoá" }).first().waitFor({ timeout: 60_000 });
  ok(h.db((d) => d.prepare("SELECT count(*) n FROM chapters WHERE fetch_state = 'bi-khoa'").get().n) >= 1, "có ít nhất một chương 'Bị khoá'");

  let again = 0;
  for (const u of doneAtClose) {
    const n = Number(/chuong-(\d+)\//.exec(u)?.[1]);
    if (chapterHits(n) !== hitsAtClose[n]) again++;
  }
  ok(again === 0, `chương đã tải trước khi đóng không bị tải lại (${doneAtClose.length} chương)`);
  ok(Array.from({ length: 20 }, (_, i) => chapterHits(i + 1)).every((n) => n >= 1 && n <= 2), "mỗi chương 1–20 được tải 1 lần (tối đa 2 với chương đang dở lúc đóng)");

  ok(h.db((d) => d.prepare("SELECT count(*) n FROM jobs").get().n) === 0, "chưa có job audio nào");

  const total = h.db((d) => d.prepare("SELECT count(*) n FROM chapters").get().n);
  await page.getByRole("button", { name: "Tạo audio", exact: true }).click();
  await page.getByLabel("Từ chương", { exact: true }).fill("1");
  await page.getByLabel("đến", { exact: true }).fill(String(total));
  // The total grows with every toc page: the button must stay usable, or a click that falls in between is lost.
  const make = page.getByRole("button", { name: /^Tạo audio \(/ });
  await make.waitFor();
  const watched = await make.evaluate(async (b) => {
    const max = () => Number(b.closest(".range-form").querySelector("input").max);
    let locked = 0, grown = 0, last = max();
    const seen = new MutationObserver(() => { if (b.disabled) locked++; });
    seen.observe(b, { attributes: true, attributeFilter: ["disabled"] });
    for (const t0 = performance.now(); grown < 3 && performance.now() - t0 < 15_000; ) {
      await new Promise((r) => setTimeout(r, 20));
      if (max() !== last) { last = max(); grown++; }
    }
    seen.disconnect();
    return { locked, grown };
  });
  ok(watched.grown === 3 && watched.locked === 0, `mục lục đang tải (tổng số chương tăng ${watched.grown} lần): nút 'Tạo audio' không bị khoá (${watched.locked} lần)`);
  await make.click();
  server.setTocDelay(0);
  await page.getByText(/Bỏ qua \d+ chương chưa có nội dung\./).waitFor({ timeout: 15_000 });
  ok(true, "tạo audio '1 đến hết': thông báo bỏ qua chương chưa có nội dung");
  const items = h.db((d) => d.prepare("SELECT count(*) n FROM job_items WHERE job_id = (SELECT max(id) FROM jobs)").get().n);
  ok(items === 20, `job audio chỉ gồm 20 chương có văn bản: ${items}`);

  await nav(page, "Discover");
  await page.getByLabel("Tìm truyện").fill("huyền giám");
  await page.getByRole("button", { name: "Tìm", exact: true }).click();
  const saved = page.locator(".discover-card", { hasText: "Huyền Giám Tiên Tộc" }).first();
  await saved.getByText("Đã lưu").waitFor({ timeout: 30_000 });
  ok(true, "thẻ truyện đã lưu có nhãn 'Đã lưu'");
  await saved.click();
  const drawer = page.getByRole("dialog", { name: "Huyền Giám Tiên Tộc" });
  await drawer.getByRole("button", { name: "Mở truyện" }).waitFor({ timeout: 30_000 });
  await page.keyboard.press("Escape");
  await drawer.waitFor({ state: "detached" });
  ok(true, "bấm thẻ mở ngăn chi tiết có 'Mở truyện', Esc đóng");
  // the detail drawer is as wide as the reader drawer: 40% of what the menu leaves (1920 -> 653)
  await page.setViewportSize({ width: 1920, height: 900 });
  if ((await page.evaluate(() => innerWidth)) === 1920) {
    await page.waitForTimeout(150);
    await saved.click();
    await drawer.waitFor();
    await page.waitForTimeout(250);
    const wd = await drawer.evaluate((d) => d.getBoundingClientRect().width);
    ok(Math.abs(wd - 653) <= 1, `1920: ngăn chi tiết ở Discover rộng ${wd} (cần 653)`);
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "detached" });
  } else console.log("skip 1920: màn hình ảo nhỏ hơn 1920");
  const chip = page.getByRole("button", { name: "webnovel.vn", exact: true });
  await chip.click();
  await page.locator(".discover-card").first().waitFor({ state: "detached" });
  ok((await chip.getAttribute("aria-pressed")) === "false", "tắt chip nguồn: kết quả của nguồn ẩn đi");
  await chip.click();
  await saved.waitFor({ timeout: 30_000 });
  ok(true, "bật lại chip: kết quả hiện lại");
};
flow.opts = { withChapter: false };
try { await run("d6-discover", flow); } finally { await server.close(); }
