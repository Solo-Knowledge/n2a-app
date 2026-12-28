// Discover with truyenhh.com (spec docs/superpowers/specs/2026-12-28-nguon-truyenhh-design.md): its two suggestion rows,
// search, story detail, save into the library, and the 10 chapters download in the background without any audio job.
// A small server in this file plays truyenhh.com from src/core/sources/fixtures/truyenhh-com on 127.0.0.1.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { nav, ok, run } from "../lib/harness.mjs";

const DIR = fileURLToPath(new URL("../../../src/core/sources/fixtures/truyenhh-com", import.meta.url));
const SLUG = "/truyen/tien-nhiem-deu-la-alpha/";
const WEBP = Buffer.from("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==", "base64");

const requests = [];
let base = "";
const server = createServer((req, res) => {
  const u = new URL(req.url ?? "/", "http://x");
  requests.push(u.pathname + u.search);
  const send = (status, type, body) => { res.writeHead(status, { "content-type": type }); res.end(body); };
  const html = (n) => send(200, "text/html; charset=utf-8", readFileSync(join(DIR, n), "utf8").replaceAll("https://truyenhh.com/", base));
  const p = u.pathname;
  if (p === "/robots.txt") return send(200, "text/plain; charset=utf-8", readFileSync(join(DIR, "robots.txt"), "utf8"));
  if (p.startsWith("/wp-content/")) return send(200, "image/webp", WEBP);
  if (p === "/" && u.searchParams.has("s")) {
    const q = (u.searchParams.get("s") ?? "").normalize("NFC").toLowerCase();
    return html(q.includes("ngôn triều mộ") || q.includes("tiền nhiệm") ? "search.html" : "search-empty.html");
  }
  if (p === "/") return html("home.html");
  if (p === SLUG) return html("story.html");
  const chap = new RegExp(`^${SLUG}chuong-(\\d+)/$`).exec(p);
  if (chap && Number(chap[1]) >= 1 && Number(chap[1]) <= 10) return html("chapter-open.html");
  send(404, "text/plain", "not found");
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
base = `http://127.0.0.1:${server.address().port}/`;

// The harness copies process.env into the app's environment. Without N2A_SOURCE_BASE_WEBNOVEL_VN, webnovel.vn is left out.
process.env.N2A_E2E = "1";
process.env.N2A_SOURCE_BASE_TRUYENHH_COM = base;
process.env.N2A_SOURCE_MIN_GAP_MS = "20";
delete process.env.N2A_SOURCE_BASE_WEBNOVEL_VN;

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
try { await run("discover-truyenhh", flow); } finally { await new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }); }
