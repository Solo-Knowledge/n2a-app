// Discover with metruyenchu.com.vn (spec docs/superpowers/specs/2026-12-30-nguon-metruyenchu-design.md): its two suggestion
// rows, search, save into the library, the chapters download in the background without any audio job: the blank chapter 3
// becomes a download error, the last chapter (it asks for a code) is locked. Then the site gets two more chapters and
// "Kiểm tra chương mới" adds them, downloads the chapter that is no longer the last one and keeps the new last one locked.
// A small server (scripts/e2e/lib/metruyenchu-server.mjs) plays the site from its fixtures on 127.0.0.1.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nav, ok, run } from "../lib/harness.mjs";
import { startMetruyenchuServer, useMetruyenchuEnv } from "../lib/metruyenchu-server.mjs";

const { base, requests, setState, close } = await startMetruyenchuServer();
useMetruyenchuEnv(base);

const flow = async (h) => {
  const { page } = h;
  page.on("pageerror", (e) => console.error(`[pageerror] ${e.message}`));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const chapters = () => h.db((d) => d.prepare("SELECT c.id, c.position, c.fetch_state f, c.fetch_error e, s.slug FROM chapters c JOIN stories s ON s.id = c.story_id ORDER BY c.position").all());
  const settled = (n) => {
    const all = chapters();
    const done = h.db((d) => d.prepare("SELECT toc_done n FROM stories ORDER BY id DESC LIMIT 1").get()?.n);
    return done && all.length === n && all.every((c) => c.f !== "chua-tai") ? all : null;
  };
  const waitSettled = async (n, what) => {
    const t0 = Date.now();
    for (;;) {
      const all = settled(n);
      if (all) return all;
      if (Date.now() - t0 > 90_000) throw new Error(`${what}: chưa xong sau 90 giây (${JSON.stringify(chapters().map((c) => [c.position, c.f]))})`);
      await sleep(200);
    }
  };
  const textOf = (c) => readFileSync(join(h.lib, c.slug, "text", `${c.id}.txt`), "utf8");
  const at = (all, pos) => all.find((c) => c.position === pos);

  await nav(page, "Discover");
  await page.getByText("Truyện hot", { exact: false }).first().waitFor({ timeout: 30_000 });
  await page.getByText("Truyện đã hoàn thành", { exact: false }).first().waitFor({ timeout: 5000 });
  ok(true, "Discover hiện 'Truyện hot' và 'Truyện đã hoàn thành'");

  await page.getByLabel("Tìm truyện").fill("tuyết đầu mùa");
  await page.getByLabel("Tìm truyện").press("Enter");
  const hit = page.locator(".discover-card", { hasText: "Tuyết Đầu Mùa" }).first();
  await hit.waitFor({ timeout: 30_000 });
  ok(requests.some((r) => r.startsWith("/search?q=")), "tìm 'tuyết đầu mùa' gọi /search?q= và có 'Tuyết Đầu Mùa'");
  await hit.click();
  await page.getByRole("button", { name: "Lưu vào thư viện" }).click();
  await page.getByRole("dialog").waitFor({ state: "detached", timeout: 30_000 });
  await page.locator(".chapters").waitFor({ timeout: 30_000 });
  ok(true, "Lưu vào thư viện chuyển sang màn hình truyện");

  const first = await waitSettled(10, "lần tải đầu");
  const withText = first.filter((c) => c.f === null);
  ok(withText.length === 8 && withText.every((c) => textOf(c).startsWith("Đoạn giả số 1")), "8 chương có văn bản, mỗi chương bắt đầu bằng 'Đoạn giả số 1'");
  ok(at(first, 3).f === "loi-tai" && at(first, 3).e === "Trang không có nội dung chương.", "chương 3 (trang rỗng) lỗi tải: 'Trang không có nội dung chương.'");
  ok(at(first, 10).f === "bi-khoa", "chương 10 (trang đòi mã) bị khoá");

  setState({ chapters: 12 });
  await page.getByRole("button", { name: "Kiểm tra chương mới" }).click();
  const t1 = Date.now();
  let after;
  for (;;) {
    after = settled(12);
    if (after && at(after, 10).f === null && at(after, 11).f === null && at(after, 12).f === "bi-khoa") break;
    if (Date.now() - t1 > 90_000) throw new Error(`kiểm tra chương mới chưa xong sau 90 giây (${JSON.stringify(chapters().map((c) => [c.position, c.f]))})`);
    await sleep(200);
  }
  ok(after.length === 12, "kiểm tra chương mới: truyện có 12 chương");
  ok([10, 11].every((p) => textOf(at(after, p)).startsWith("Đoạn giả số 1")), "chương 10 và 11 đã có văn bản");
  ok(at(after, 12).f === "bi-khoa", "chương 12 (chương cuối mới) bị khoá");
  ok(at(after, 3).f === "loi-tai", "chương 3 vẫn lỗi tải");
  ok(h.db((d) => d.prepare("SELECT count(*) n FROM jobs").get().n) === 0, "không có job nào");
};
flow.opts = { withChapter: false };
try { await run("discover-metruyenchu", flow); } finally { await close(); }
