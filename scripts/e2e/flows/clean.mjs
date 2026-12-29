// Text cleaning (spec docs/superpowers/specs/2026-12-29-lam-sach-van-ban-design.md): a watermark is cut, a masked word is
// restored, a place to look at is fixed with a story rule, the old audio becomes "lệch" until it is remade, and the
// original text file is never touched. truyenhh.com is played by scripts/e2e/lib/truyenhh-server.mjs.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { nav, ok, run } from "../lib/harness.mjs";
import { startTruyenhhServer, useTruyenhhEnv } from "../lib/truyenhh-server.mjs";

const EXTRA = "<p>Đoạn giả A. Nguồn: http://truyenfull.vn</p><p>Tiếng th* d*c vang lên.</p><p>Đoạn giả nh*c nh*i thôi.</p>";
const { base, close } = await startTruyenhhServer({ chapterHtml: (n, html) => (n === 1 ? html.replace('<div class="chuong-content">', `<div class="chuong-content">${EXTRA}`) : html) });
useTruyenhhEnv(base);

const flow = async (h) => {
  const { page } = h;
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  await nav(page, "Discover");
  await page.getByLabel("Tìm truyện").fill("ngôn triều mộ");
  await page.getByLabel("Tìm truyện").press("Enter");
  await page.locator(".discover-card", { hasText: "Tiền Nhiệm Đều Là Alpha" }).first().click({ timeout: 30_000 });
  await page.getByRole("button", { name: "Lưu vào thư viện" }).click();
  await page.getByRole("dialog").waitFor({ state: "detached", timeout: 30_000 });
  await page.locator(".chapters").waitFor({ timeout: 30_000 });
  const t0 = Date.now();
  const have = () => h.db((d) => d.prepare("SELECT count(*) n FROM chapters WHERE fetch_state IS NULL AND source_url IS NOT NULL").get().n);
  while (have() < 10) {
    if (Date.now() - t0 > 60_000) throw new Error(`chỉ có ${have()}/10 chương có văn bản`);
    await new Promise((r) => setTimeout(r, 200));
  }
  const story = h.db((d) => d.prepare("SELECT slug FROM stories WHERE source IS NOT NULL").get()).slug;
  const ch1 = h.db((d) => d.prepare("SELECT id FROM chapters WHERE story_id = (SELECT id FROM stories WHERE slug = ?) ORDER BY position LIMIT 1").get(story)).id;
  const txt = join(h.lib, story, "text", `${ch1}.txt`);
  const cleanBtn = page.getByRole("button", { name: /^Làm sạch/ });
  await page.getByRole("button", { name: "Làm sạch (1)" }).waitFor({ timeout: 30_000 });
  ok(true, "đủ 10 chương, nút 'Làm sạch' hiện số 1");

  const state = async () => (await h.tools.status(h.lib, story, h.env)).stories[0].chapters.find((c) => c.id === ch1);
  // "" while there is none: publishing removes the old .srt before the new one is renamed into place.
  const srt = () => {
    const out = join(h.lib, story, "out");
    const f = readdirSync(out).filter((n) => n.endsWith(".srt") && !n.includes(".part")).sort()[0];
    if (!f) return "";
    try { return readFileSync(join(out, f), "utf8"); } catch (e) { if (e.code === "ENOENT") return ""; throw e; }
  };
  const waitAudio = (n) => page.waitForFunction((k) => document.querySelectorAll(".chapters .state.co-audio").length === k, n, { timeout: 90_000 });

  await h.tools.createJob(h.lib, { story, chapters: [ch1] }, h.env);
  await waitAudio(1);
  let s = srt();
  ok(s.includes("thở dốc") && !s.includes("truyenfull") && s.includes("nh*c nh*i"), ".srt có 'thở dốc', không có 'truyenfull', còn 'nh*c nh*i' chưa duyệt");
  ok(readFileSync(txt, "utf8").includes("truyenfull"), "file văn bản gốc vẫn còn 'truyenfull'");

  await cleanBtn.click();
  const d = page.getByRole("dialog", { name: /Làm sạch văn bản/ });
  await d.getByText("nh*c nh*i").first().waitFor();
  await d.getByLabel("Sửa thành").fill("nhức nhối");
  // A double click on a shared scope asks once, and "no" adds nothing. A second question would replace the first on
  // screen, so the calls that lead to a question are counted in the main process.
  await h.app.evaluate(({ ipcMain }) => {
    globalThis.__impacts = 0;
    for (const [ch, fn] of ipcMain._invokeHandlers) ipcMain._invokeHandlers.set(ch, (e, ...a) => {
      if (ch.includes("textImpact") || a[0] === "textImpact") globalThis.__impacts++;
      return fn(e, ...a);
    });
  });
  await d.getByLabel("Phạm vi").selectOption({ label: "Mọi truyện" });
  await d.getByRole("button", { name: "Sửa", exact: true }).evaluate((b) => { b.click(); b.click(); });
  const asked = page.getByRole("dialog").filter({ hasText: "Áp dụng cho 2 truyện" });
  await asked.first().waitFor();
  await new Promise((r) => setTimeout(r, 500));
  ok((await h.app.evaluate(() => globalThis.__impacts)) === 1, "bấm đúp 'Sửa' với phạm vi 'Mọi truyện': chỉ hỏi một lần");
  await page.keyboard.press("Escape");
  await asked.waitFor({ state: "detached" });
  await new Promise((r) => setTimeout(r, 300));
  ok((await page.getByRole("dialog").filter({ hasText: "Áp dụng cho" }).count()) === 0 && (await d.getByText("nh*c nh*i").count()) > 0, "không đồng ý: không thêm quy tắc, không hỏi lại");
  await d.getByLabel("Phạm vi").selectOption({ label: "Cả truyện" });
  await d.getByRole("button", { name: "Sửa", exact: true }).click();
  await d.getByText("Không còn chỗ nào cần xem.").waitFor();
  await d.getByText("1 chương có audio cũ khác bản đọc mới").waitFor();
  ok(true, "sửa với phạm vi 'Cả truyện': danh sách trống, '1 chương có audio cũ khác bản đọc mới'");

  await d.getByRole("button", { name: "Tạo lại audio" }).click();
  await page.getByRole("dialog").filter({ hasText: "Tạo lại audio cho 1 chương" }).getByRole("button", { name: "Tạo lại" }).click();
  await page.waitForFunction(() => !document.body.textContent.includes("chương có audio cũ khác bản đọc mới"), null, { timeout: 90_000 });
  const t1 = Date.now();
  while (!srt().includes("nhức nhối")) {
    if (Date.now() - t1 > 90_000) throw new Error(".srt không có 'nhức nhối' sau khi tạo lại");
    await new Promise((r) => setTimeout(r, 300));
  }
  while ((await state()).audio?.state !== "co-audio" && (await state()).state !== "co-audio") {
    if (Date.now() - t1 > 90_000) throw new Error(`chương không về co-audio: ${JSON.stringify(await state())}`);
    await new Promise((r) => setTimeout(r, 300));
  }
  ok(true, "tạo lại: .srt có 'nhức nhối', chương là co-audio");

  await d.getByRole("tab", { name: /Quy tắc/ }).click();
  const rule = d.locator(".clean-rule-list li", { hasText: "nhức nhối" }).first();
  await rule.waitFor();
  ok(true, "tab Quy tắc có quy tắc 'nhức nhối'");
  await rule.getByRole("button", { name: "Xoá quy tắc" }).click();
  await rule.waitFor({ state: "detached" });
  const t2 = Date.now();
  while (!(await d.getByText("1 chương có audio cũ khác bản đọc mới").isVisible())) {
    if (Date.now() - t2 > 30_000) throw new Error("xoá quy tắc không làm chương thành lệch");
    await new Promise((r) => setTimeout(r, 200));
  }
  await d.getByRole("button", { name: "Đóng" }).click();
  await page.getByRole("button", { name: "Làm sạch (1)" }).waitFor();
  ok(true, "xoá quy tắc: chương lệch, nút lại hiện 1");

  await page.locator(".chapters .title").first().click();
  await page.getByRole("button", { name: "So sánh và sửa bản đọc" }).click();
  const cmp = page.getByRole("main", { name: "So sánh và sửa bản đọc" });
  await cmp.getByRole("status").waitFor();
  const left = page.getByLabel("Văn bản gốc", { exact: true }), right = page.getByLabel("Bản gửi TTS", { exact: true });
  await left.getByText("truyenfull").first().waitFor();
  ok((await right.getByText("truyenfull").count()) === 0, "so sánh: bên trái có 'truyenfull', bên phải không");
  ok(errors.length === 0, `không có lỗi console (${errors.slice(0, 2).join("; ")})`);
};
flow.opts = { withChapter: false };
try { await run("clean", flow); } finally { await close(); }
