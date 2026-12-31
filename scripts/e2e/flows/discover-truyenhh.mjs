// Discover with truyenhh.com (spec docs/superpowers/specs/2026-12-28-nguon-truyenhh-design.md): its two suggestion rows,
// search, story detail, save into the library, and the 10 chapters download in the background without any audio job.
// A small server (scripts/e2e/lib/truyenhh-server.mjs) plays truyenhh.com from src/core/sources/fixtures/truyenhh-com on 127.0.0.1.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nav, ok, run } from "../lib/harness.mjs";
import { startTruyenhhServer, useTruyenhhEnv } from "../lib/truyenhh-server.mjs";

const { base, requests, close } = await startTruyenhhServer();
useTruyenhhEnv(base);

const flow = async (h) => {
  const { page } = h;
  page.on("pageerror", (e) => console.error(`[pageerror] ${e.message}`));

  await nav(page, "Discover");
  await page.getByText("Đề cử hôm nay", { exact: false }).first().waitFor({ timeout: 30_000 });
  await page.getByText("Truyện hot", { exact: false }).first().waitFor({ timeout: 5000 });
  ok(true, "Discover hiện 'Đề cử hôm nay' và 'Truyện hot'");

  await page.getByLabel("Tìm truyện").fill("ngôn triều mộ");
  await page.getByLabel("Tìm truyện").press("Enter");
  const hit = page.locator(".discover-card", { hasText: "Tiền Nhiệm Đều Là Alpha" }).first();
  await hit.waitFor({ timeout: 30_000 });
  ok(requests.some((r) => r.startsWith("/?s=")), "tìm 'ngôn triều mộ' gọi /?s= và có 'Tiền Nhiệm Đều Là Alpha'");
  await hit.click();
  await page.getByRole("button", { name: "Lưu vào thư viện" }).waitFor({ timeout: 30_000 });
  ok((await page.getByText("Chỉ tải chương miễn phí", { exact: false }).count()) === 0, "chi tiết không nói 'Chỉ tải chương miễn phí' (chỉ webnovel.vn có)");
  await page.getByRole("button", { name: "Lưu vào thư viện" }).click();
  await page.getByRole("dialog").waitFor({ state: "detached", timeout: 30_000 });
  await page.locator(".chapters").waitFor({ timeout: 30_000 });
  ok(true, "Lưu vào thư viện chuyển sang màn hình truyện");

  const rows = () => h.db((d) => d.prepare("SELECT c.id, s.slug FROM chapters c JOIN stories s ON s.id = c.story_id WHERE c.fetch_state IS NULL AND c.source_url IS NOT NULL").all());
  const t0 = Date.now();
  while (rows().length < 10) {
    if (Date.now() - t0 > 60_000) throw new Error(`chỉ có ${rows().length}/10 chương có văn bản sau 60 giây`);
    await new Promise((r) => setTimeout(r, 200));
  }
  const all = rows();
  ok(h.db((d) => d.prepare("SELECT count(*) n FROM chapters").get().n) === 10, "truyện có đúng 10 chương, cả 10 đã có văn bản");
  ok(all.every((r) => readFileSync(join(h.lib, r.slug, "text", `${r.id}.txt`), "utf8").startsWith("Đoạn giả số 1")), "văn bản mỗi chương bắt đầu bằng 'Đoạn giả số 1'");
  ok(h.db((d) => d.prepare("SELECT count(*) n FROM jobs").get().n) === 0, "không có job nào");
};
flow.opts = { withChapter: false };
try { await run("discover-truyenhh", flow); } finally { await close(); }
