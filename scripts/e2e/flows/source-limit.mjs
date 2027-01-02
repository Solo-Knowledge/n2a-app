// Source limits with the home IP (spec docs/superpowers/specs/2026-12-31-proxy-nguon-truyen-design.md), default limits:
// a site that blocks an address after 20 requests a minute stops the source; the notice and Settings show the same
// suggestion (16 calls a minute); nothing is asked of the site until the user acts, not even after reopening the app;
// "Áp dụng và tiếp tục" saves 16/minute and the download waits for it; raising the limit in Settings lets it go on at once.
// A local server plays webnovel.vn (scripts/e2e/lib/fixture-server.mjs, `setLimitPerIp`), with a story of 40 open chapters.
// Then the same site through fake proxies (scripts/e2e/lib/proxy-server.mjs, each one leaves from its own 127.0.0.(10+i)):
// five proxies at "Mỗi lượt gọi" fetch 60 chapters without a stop and without one request from this machine's own
// address; "Lần lượt" follows a source moved by hand to line 2, then to line 3 when proxy 2 dies; a line added to
// proxies.txt by hand shows up; "Cố định" with the default limits stops with the same 16/minute suggestion and offers
// "Chọn proxy khác"; a 500-line list keeps the text half typed in the paste box; the proxies' password is nowhere in the
// page or the log folder.
import { appendFileSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startFixtureServer } from "../lib/fixture-server.mjs";
import { nav, ok, run } from "../lib/harness.mjs";
import { startProxies } from "../lib/proxy-server.mjs";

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
  const inSettings = page.locator("#set-sources .blocked-notice");
  ok(!(await inSettings.innerText()).includes("Đề xuất") && (await inSettings.getByRole("button").allInnerTexts()).join().trim() === "Tiếp tục", "khung dừng trong Cài đặt không lặp lại đề xuất, chỉ có nút Tiếp tục");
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

const PASS = "e2e-Mk-7q2Zr9";
const proxies = await startProxies(6, { user: "e2e", pass: PASS });
process.env.N2A_PROXY_CHECK_URL = proxies.checkUrl;
// The id of a line (what `data-proxy` holds): the line without its password.
const ids = proxies.lines.map((l) => l.replace(/:[^:@/]*@/, "@"));
const exits = proxies.exits;

const proxyFlow = async (h) => {
  const { page } = h;
  page.on("pageerror", (e) => console.error(`[pageerror] ${e.message}`));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const texts = () => h.db((d) => d.prepare("SELECT count(*) n FROM chapters WHERE fetch_state IS NULL AND source_url IS NOT NULL").get().n);
  const until = async (cond, what, ms = 60_000) => {
    const t0 = Date.now();
    while (!(await cond())) {
      if (Date.now() - t0 > ms) throw new Error(`${what}: chưa xong sau ${ms / 1000} giây`);
      await sleep(100);
    }
    return Date.now() - t0;
  };
  const config = () => JSON.parse(readFileSync(join(h.cfg, "config.json"), "utf8"));
  const rowOf = (i) => page.locator(`.proxy-row[data-proxy="${ids[i]}"]`);
  const bound = page.locator('.proxy-row [data-bound="webnovel-vn"]');
  const usable = (i) => rowOf(i).filter({ hasText: "khả dụng · VN" }).waitFor({ timeout: 30_000 });
  const since = (n) => server.from.slice(n);
  const notice = () => page.locator(".blocked-notice", { hasText: "Đã dừng tải từ webnovel.vn" }).first();
  // Lần lượt: puts the source on line i through "+ Nguồn" (a line it is already on has no such choice).
  const assign = async (i) => {
    await rowOf(i).getByRole("button", { name: "Nguồn", exact: true }).click();
    await rowOf(i).getByRole("button", { name: "webnovel.vn", exact: true }).click();
    await rowOf(i).locator('[data-bound="webnovel-vn"]').waitFor({ timeout: 15_000 });
  };

  // Five proxies pasted in Settings, all checked through the fake check page; webnovel.vn goes through them.
  await nav(page, "Cài đặt");
  await page.getByLabel("Dán proxy").fill(proxies.lines.slice(0, 5).join("\n"));
  await page.locator(".proxy-add").getByRole("button", { name: "Thêm" }).click();
  for (let i = 0; i < 5; i++) await usable(i);
  ok(true, "dán 5 proxy: cả 5 dòng 'khả dụng · VN' (kiểm qua trang kiểm giả)");
  await page.getByLabel("webnovel.vn dùng proxy").click(); // controlled: shows the new state once it is saved
  await until(() => config().sources?.["webnovel-vn"]?.proxy === true, "config.json có proxy: true", 15_000);
  const useOf = (name) => page.getByLabel(`Dùng proxy cho ${name}`, { exact: true });
  ok((await useOf("Tải chương").isChecked()) && !(await useOf("Discover").isChecked()) && !(await useOf("Tải mục lục").isChecked()), "mặc định chỉ Tải chương đi qua proxy");
  const nSearch = server.requests.length;
  await page.evaluate(() => window.n2a.invoke("discoverSuggestions", ["webnovel-vn", true]));
  ok(since(nSearch).length > 0 && since(nSearch).every((ip) => ip === "127.0.0.1"), "Discover đang tắt proxy: gọi thẳng từ 127.0.0.1");
  for (const name of ["Discover", "Tải mục lục"]) await useOf(name).click();
  await until(() => config().proxy?.use?.discover === true && config().proxy.use.toc === true, "config.json có proxy.use", 15_000);
  await page.getByText("Qua proxy: Discover, tải mục lục, tải chương.").waitFor({ state: "attached", timeout: 15_000 });
  ok(true, "bật thêm Discover và Tải mục lục: dòng dưới Dùng proxy của nguồn đổi theo");
  ok(config().proxy?.mode === undefined || config().proxy.mode === "perRequest", "chế độ mặc định: Mỗi lượt gọi");

  // 1. Mỗi lượt gọi, the site blocks an address after 20 requests a minute: 60 chapters within a minute, no stop, and
  //    nothing comes from 127.0.0.1.
  server.setState({ lastChapter: 60, openUpTo: 60, lastPage: 3 });
  server.setLimitPerIp({ calls: 20, retryAfter: 300 });
  const n1 = server.requests.length;
  const l1 = server.limited.length;
  const t1 = Date.now();
  const saved = await page.evaluate((u) => window.n2a.invoke("discoverSave", ["webnovel-vn", u]), `${server.base}huyen-giam-tien-toc/`);
  ok(saved.ok, `lưu truyện 60 chương qua proxy (${saved.ok ? saved.value.slug : saved.error.message})`);
  const slug = saved.value.slug;
  await until(() => texts() === 60, "tải 60 chương qua 5 proxy", 60_000);
  const took1 = Date.now() - t1;
  ok(took1 < 60_000, `60 chương xong sau ${(took1 / 1000).toFixed(1)} giây (dưới một phút)`);
  const ips1 = new Set(since(n1));
  ok(!ips1.has("127.0.0.1"), `không lượt nào tới từ 127.0.0.1 (IP thấy: ${[...ips1].sort().join(", ")})`);
  ok(exits.slice(0, 5).every((ip) => ips1.has(ip)), "cả 5 IP ra đều được dùng");
  ok(server.limited.length === l1, `trang không phải chặn lượt nào (${server.limited.length - l1})`);
  await nav(page, "Thư viện");
  await sleep(1000);
  ok((await page.locator(".blocked-notice").count()) === 0, "không có thông báo dừng");

  // 2. Lần lượt: the source moved to line 2 calls from that IP; proxy 2 dies, the source moves to line 3 and goes on.
  server.setLimitPerIp(null);
  await nav(page, "Cài đặt");
  await page.getByRole("radiogroup", { name: "Cách dùng proxy" }).getByRole("radio", { name: "Lần lượt" }).click();
  await until(() => config().proxy?.mode === "sequential", "config.json có mode sequential", 15_000);
  if ((await rowOf(1).locator('[data-bound="webnovel-vn"]').count()) > 0) await assign(0);
  await assign(1);
  ok((await bound.count()) === 1, "Lần lượt: nhãn webnovel.vn chỉ ở dòng 2");
  server.setDelay(400);
  server.setState({ lastChapter: 70, openUpTo: 70, lastPage: 4 });
  const n2 = server.requests.length;
  await page.evaluate((s) => window.n2a.invoke("checkSource", [s]), slug);
  await until(() => since(n2).length >= 3, "các lượt kế tiếp sau khi gán", 30_000);
  const ips2 = new Set(since(n2));
  ok(ips2.size === 1 && ips2.has(exits[1]), `lượt kế tiếp đến từ IP của dòng 2 (${[...ips2].join(", ")})`);
  proxies.kill(1);
  const nKill = server.requests.length;
  await rowOf(2).locator('[data-bound="webnovel-vn"]').waitFor({ timeout: 30_000 });
  ok((await bound.count()) === 1, "proxy 2 chết: nhãn webnovel.vn sang dòng 3");
  const line = page.locator(".source-ip-line", { hasText: `Không kết nối được qua ${exits[1]}, chuyển sang ${exits[2]}` });
  await line.waitFor({ timeout: 15_000 });
  ok(true, `dòng báo nhỏ: '${await line.innerText()}'`);
  await until(() => texts() === 70, "tải tiếp tới 70 chương", 60_000);
  const ips2b = new Set(since(nKill));
  ok(ips2b.size === 1 && ips2b.has(exits[2]), `tải tiếp qua IP của dòng 3 (${[...ips2b].join(", ")}), đủ 70 chương`);
  server.setDelay(0);

  // 4. A line added to proxies.txt by hand while the app runs shows up (and is checked).
  appendFileSync(join(h.cfg, "proxies.txt"), `# thêm tay\n${proxies.lines[5]}\n`, "utf8");
  await rowOf(5).waitFor({ timeout: 15_000 });
  await usable(5);
  ok(true, "sửa proxies.txt bằng tay: dòng 6 hiện ra và 'khả dụng'");

  // 3. Cố định on line 6, default limits (5 a second): stopped; the notice and Settings both say 16 a minute, and the
  //    notice offers "Chọn proxy khác".
  await page.getByRole("radiogroup", { name: "Cách dùng proxy" }).getByRole("radio", { name: "Cố định một proxy" }).click();
  await rowOf(5).getByRole("radio").click();
  await until(() => config().proxy?.mode === "fixed" && config().proxy?.fixed === ids[5], "config.json có proxy cố định dòng 6", 15_000);
  const limitRow = page.locator('[data-source-limit="webnovel-vn"]');
  await limitRow.getByRole("button", { name: "Về mặc định" }).click();
  await until(() => config().sources?.["webnovel-vn"]?.limit === undefined, "config.json không còn giới hạn riêng", 15_000);
  server.setLimitPerIp({ calls: 20, retryAfter: 300 });
  server.setState({ lastChapter: 110, openUpTo: 110, lastPage: 6 });
  const n3 = server.requests.length;
  await page.evaluate((s) => window.n2a.invoke("checkSource", [s]), slug);
  await notice().waitFor({ timeout: 60_000 });
  await limitRow.filter({ hasText: "Đề xuất: 16 lượt/phút" }).waitFor({ timeout: 15_000 });
  ok(true, "Cài đặt ghi cùng đề xuất 16 lượt/phút");
  const ips3 = new Set(since(n3));
  ok(ips3.size === 1 && ips3.has(exits[5]), `Cố định: mọi lượt đi qua IP của dòng 6 (${[...ips3].join(", ")})`);
  ok(texts() < 110, `đã dừng ở ${texts()}/110 chương`);
  await nav(page, "Thư viện");
  await notice().filter({ hasText: "Đề xuất: 16 lượt/phút" }).waitFor({ timeout: 15_000 });
  ok(true, "Cố định: thông báo dừng ở Thư viện ghi đề xuất 16 lượt/phút");
  const pick = notice().getByRole("button", { name: "Chọn proxy khác" });
  await pick.waitFor({ timeout: 15_000 });
  await pick.click();
  await page.locator("#set-proxy").waitFor({ timeout: 15_000 });
  ok(await page.locator("#set-sources").isHidden(), "'Chọn proxy khác' mở mục Proxy của Cài đặt");

  // 5. A 500-line list: a check run reloads the list many times, the text half typed in the paste box stays.
  await nav(page, "Cài đặt");
  const box = page.getByLabel("Dán proxy");
  const typed = "http://127.0.0.1:1";
  await box.click();
  await box.pressSequentially(typed);
  const fake = Array.from({ length: 494 }, (_x, i) => `http://127.1.${(i >> 8) + 1}.${(i & 255) + 1}:9`);
  writeFileSync(join(h.cfg, "proxies.txt"), `${proxies.lines.join("\n")}\n${fake.join("\n")}\n`, "utf8");
  await until(async () => (await page.locator(".proxy-row").count()) === 500, "danh sách 500 dòng", 30_000);
  await until(async () => (await page.locator(".proxy-row", { hasText: "không khả dụng" }).count()) >= 100, "kiểm xong phần lớn dòng giả", 60_000);
  ok((await box.inputValue()) === typed, `500 dòng, danh sách cập nhật khi kiểm: chữ đang gõ còn nguyên ('${await box.inputValue()}')`);

  // 6. The proxies' password is in no page and no log file.
  const dom = () => page.evaluate(() => document.documentElement.outerHTML + [...document.querySelectorAll("input, textarea")].map((e) => e.value).join("\n"));
  ok(!(await dom()).includes(PASS), "mật khẩu proxy không có trong DOM của Cài đặt");
  await nav(page, "Thư viện");
  await notice().waitFor({ timeout: 15_000 });
  ok(!(await dom()).includes(PASS), "mật khẩu proxy không có trong DOM của Thư viện");
  const logDir = join(h.cfg, "logs");
  const logs = readdirSync(logDir).map((f) => readFileSync(join(logDir, f), "utf8"));
  ok(logs.join("").length > 0 && !logs.some((t) => t.includes(PASS)), `mật khẩu proxy không có trong ${logs.length} file log`);
};
proxyFlow.opts = { withChapter: false };

try {
  await run("source-limit", flow);
  await run("source-limit-proxy", proxyFlow);
} finally {
  await server.close();
  await proxies.close();
}
