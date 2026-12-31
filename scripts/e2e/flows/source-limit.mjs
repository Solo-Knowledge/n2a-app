// Source limits with the home IP (spec docs/superpowers/specs/2026-12-31-proxy-nguon-truyen-design.md), default limits:
// a site that blocks an address after 20 requests a minute stops the source; the notice and Settings show the same
// suggestion (16 calls a minute); nothing is asked of the site until the user acts, not even after reopening the app;
// "Áp dụng và tiếp tục" saves 16/minute and the download waits for it; raising the limit in Settings lets it go on at once.
// A local server plays webnovel.vn (scripts/e2e/lib/fixture-server.mjs, `setLimitPerIp`), with a story of 40 open chapters.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startFixtureServer } from "../lib/fixture-server.mjs";
import { nav, ok, run } from "../lib/harness.mjs";

const server = await startFixtureServer(fileURLToPath(new URL("../../../src/core/sources/fixtures/webnovel-vn", import.meta.url)));
process.env.N2A_E2E = "1";
process.env.N2A_SOURCE_BASE_WEBNOVEL_VN = server.base;
server.setState({ lastChapter: 40, openUpTo: 40, lastPage: 2 });

const flow = async (h) => {
  let { page } = h;
  const watch = (p) => p.on("pageerror", (e) => console.error(`[pageerror] ${e.message}`));
  watch(page);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const texts = () => h.db((d) => d.prepare("SELECT count(*) n FROM chapters WHERE fetch_state IS NULL AND source_url IS NOT NULL").get().n);
  const until = async (cond, what, ms = 60_000) => {
    const t0 = Date.now();
    while (!cond()) {
      if (Date.now() - t0 > ms) throw new Error(`${what}: chưa xong sau ${ms / 1000} giây`);
      await sleep(100);
    }
    return Date.now() - t0;
  };
  const notice = () => page.locator(".blocked-notice", { hasText: "Đã dừng tải từ webnovel.vn: IP nhà bị chặn" }).first();
  const row = () => page.locator('[data-source-limit="webnovel-vn"]');
  const config = () => JSON.parse(readFileSync(join(h.cfg, "config.json"), "utf8"));
  const openStory = async () => {
    await nav(page, "Thư viện");
    await page.locator(".story-card", { hasText: "Huyền Giám Tiên Tộc" }).first().click();
    await page.locator(".chapters").waitFor({ timeout: 30_000 });
  };

  // 1. The site blocks an address after 20 requests a minute; the story is saved through the app's own command (no
  //    Discover page, so every request of the minute belongs to this story).
  server.setLimitPerIp({ calls: 20, retryAfter: 300 });
  await page.getByRole("button", { name: "Truyện", exact: true }).waitFor();
  const saved = await page.evaluate((u) => window.n2a.invoke("discoverSave", ["webnovel-vn", u]), `${server.base}huyen-giam-tien-toc/`);
  ok(saved.ok, `lưu truyện 40 chương (${saved.ok ? saved.value.slug : saved.error.message})`);
  await nav(page, "Thư viện");
  await notice().waitFor({ timeout: 60_000 });
  const said = (await notice().innerText()).match(/Đề xuất: ([\d.]+ lượt\/phút)/)?.[1];
  ok(said === "16 lượt/phút", `thông báo dừng ghi đề xuất '${said}'`);
  await nav(page, "Cài đặt");
  await row().filter({ hasText: "Đề xuất: 16 lượt/phút" }).waitFor({ timeout: 15_000 });
  ok(true, "Cài đặt ghi cùng đề xuất 16 lượt/phút");
  const seen1 = server.requests.length;
  await sleep(3000);
  ok(server.requests.length === seen1, `3 giây sau: không có yêu cầu nào tới trang (${seen1})`);
  const got1 = texts();
  ok(got1 < 40, `đã có ${got1}/40 chương khi bị chặn`);

  // 2. Reopen the app: still stopped, the notice is still there.
  await h.app.close();
  page = await h.relaunch();
  watch(page);
  await nav(page, "Thư viện");
  await notice().waitFor({ timeout: 30_000 });
  await sleep(2000);
  ok(server.requests.length === seen1, `mở lại app: vẫn dừng, thông báo còn, không có yêu cầu nào (${server.requests.length})`);

  // 3. The site lets the address in again; "Áp dụng và tiếp tục" saves 16/minute and the download waits for that limit.
  server.setLimitPerIp(null);
  await notice().getByRole("button", { name: "Áp dụng và tiếp tục" }).click();
  await until(() => config().sources?.["webnovel-vn"]?.limit?.perMinute === 16, "config.json có perMinute 16", 15_000);
  ok(true, "'Áp dụng và tiếp tục': config.json có perMinute: 16");
  await openStory();
  await page.locator(".fetch-state", { hasText: /Đã đạt giới hạn tải, tiếp tục lúc \d{1,2}:\d{2}/ }).waitFor({ timeout: 60_000 });
  ok(true, "hiện 'Đã đạt giới hạn tải, tiếp tục lúc HH:MM'");

  // 4. 6000 a minute in Settings: the download goes on within 5 seconds, without reopening the app, and ends.
  await nav(page, "Cài đặt");
  const box = page.getByLabel("webnovel.vn lượt/phút");
  await box.fill("6000");
  const before = texts();
  await row().getByRole("button", { name: "Lưu", exact: true }).click();
  const took = await until(() => texts() > before, "tải tiếp sau khi nâng giới hạn", 5_000);
  ok(true, `nâng lên 6000 lượt/phút: tải tiếp sau ${took} ms (${before} -> ${texts()})`);
  ok(config().sources["webnovel-vn"].limit.perMinute === 6000, "config.json có perMinute: 6000");
  await until(() => texts() === 40, "tải xong 40 chương", 60_000);
  ok(true, "tải xong 40 chương");
};
flow.opts = { withChapter: false, defaultLimits: true };
try { await run("source-limit", flow); } finally { await server.close(); }
