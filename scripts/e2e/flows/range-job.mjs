// Chapter range job (phase 5, spec 2026-12-13-giai-doan-5-audio-theo-chuong 3.5): "Từ chương / đến" skips chapters that
// already have audio, and shift+click on a chapter checkbox selects a run of chapters.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { nav, ok, run } from "../lib/harness.mjs";
const flow = async (h) => {
  const { page, tools, lib, env } = h;
  // No auto job: chapter 2 alone is rendered first, through a manual job made outside the app (the app picks it up).
  await tools.setSettings(lib, { autoJob: false }, env);
  for (const n of [1, 2, 3, 4]) await tools.addChapter(lib, "truyen-thu", h.chap(n), env);
  const ids = h.db((d) => d.prepare("SELECT id FROM chapters ORDER BY position").all().map((r) => r.id));
  await tools.createJob(lib, { story: "truyen-thu", chapters: [ids[1]] }, env);

  await nav(page, "Thư viện");
  await page.locator(".story-card").first().click();
  await page.getByText("Chương 4: Tên").waitFor({ timeout: 15_000 });
  await page.waitForFunction(() => document.querySelectorAll(".chapters .state.co-audio").length === 1, null, { timeout: 90_000 });
  ok(h.db((d) => d.prepare("SELECT audio_file f FROM chapters WHERE id = ?").get(ids[1]).f) !== null, "chương 2 có audio trước");

  await page.getByRole("button", { name: "Tạo audio", exact: true }).click();
  await page.getByLabel("Từ chương", { exact: true }).fill("1");
  await page.getByLabel("đến", { exact: true }).fill("4");
  const rangeBtn = page.getByRole("button", { name: "Tạo audio (3 chương) (bỏ qua 1 đã có)" });
  await rangeBtn.waitFor({ timeout: 5000 });
  ok(await rangeBtn.isEnabled(), "khoảng 1–4: nút ghi 'Tạo audio (3 chương) (bỏ qua 1 đã có)'");
  await rangeBtn.click();
  await page.getByText(/Đã tạo job #\d+ với 3 chương \(chương 1–4\)\. Bỏ qua 1 chương đã có audio\./).waitFor({ timeout: 10_000 });
  const items = h.db((d) => d.prepare("SELECT chapter_id c FROM job_items WHERE job_id = (SELECT max(id) FROM jobs) ORDER BY chapter_id").all().map((r) => r.c));
  ok(JSON.stringify(items) === JSON.stringify([ids[0], ids[2], ids[3]]), `job khoảng chương gồm chương 1, 3, 4: ${items.join(",")}`);

  await nav(page, "Thư viện");
  await page.locator(".story-card").first().click();
  await page.waitForFunction(() => document.querySelectorAll(".chapters .state.co-audio").length === 4, null, { timeout: 120_000 });
  ok(true, "cả 4 chương 'Có audio'");
  const out = readdirSync(join(lib, "truyen-thu", "out"));
  ok(out.filter((n) => n.endsWith(".mp3")).length === 4 && out.filter((n) => n.endsWith(".srt")).length === 4, `out/ có 4 .mp3 và 4 .srt: ${out.join(", ")}`);
  ok(out.some((n) => /^00001 - .*\.mp3$/.test(n)) && out.some((n) => /^00001 - .*\.srt$/.test(n)), "chương 1 ra 00001 - <tiêu đề>.mp3 và .srt cạnh nó");

  // Shift+click: chapter 1 then shift+chapter 3 selects 1, 2, 3.
  await page.getByLabel("Chọn chương 1", { exact: true }).click();
  await page.getByLabel("Chọn chương 3", { exact: true }).click({ modifiers: ["Shift"] });
  await page.locator(".chapters-head").getByText("3 chương đã chọn").waitFor({ timeout: 5000 });
  const checked = await page.evaluate(() => [...document.querySelectorAll('.chapters input[type="checkbox"]')].map((c) => c.checked));
  ok(JSON.stringify(checked) === JSON.stringify([true, true, true, false]), `shift+click chọn liền chương 1–3: ${checked.join(",")}`);

  // A selection holding finished chapters says so before rendering them again (the voice may be a paid one).
  const head = page.locator(".chapters-head");
  const jobs = () => h.db((d) => d.prepare("SELECT count(*) n FROM jobs").get().n);
  const before = jobs();
  await head.getByRole("button", { name: "Tạo audio", exact: true }).click();
  const ask = page.getByRole("dialog", { name: "Xác nhận" });
  await ask.getByText("3 chương đã chọn đã có audio", { exact: false }).waitFor({ timeout: 5000 });
  await ask.getByRole("button", { name: "Huỷ" }).click();
  await head.getByText("3 chương đã chọn").waitFor();
  ok(jobs() === before, "chọn chương đã có audio: hỏi trước; Huỷ thì không tạo job, còn nguyên lựa chọn");
  await head.getByRole("button", { name: "Tạo audio", exact: true }).click();
  await ask.getByRole("button", { name: "Tạo audio" }).click();
  await page.getByText(/Đã tạo job #\d+ với 3 chương\./).waitFor({ timeout: 10_000 });
  ok(jobs() === before + 1, "đồng ý thì tạo job làm lại 3 chương");

  // Changing the default speed names the stories and the chapter ranges it puts out of date.
  const savedRate = () => h.db((d) => d.prepare("SELECT rate r FROM settings").get().r);
  const rateBefore = savedRate();
  await nav(page, "Cài đặt");
  const rate = page.getByLabel("Tốc độ", { exact: true });
  await page.waitForFunction(() => document.querySelector('[aria-label="Tốc độ"]')?.disabled === false);
  await rate.fill("1.5");
  await page.locator(".set-row", { has: rate }).getByRole("button", { name: "Lưu", exact: true }).click();
  await ask.getByText("4 chương ở 1 truyện", { exact: false }).waitFor({ timeout: 5000 });
  const row = await ask.locator(".affected li").innerText();
  ok(row.includes("Truyện thử") && row.includes("Chương 1–4"), `cảnh báo đổi tốc độ ghi truyện và khoảng chương: ${row.replaceAll("\n", " | ")}`);
  if (process.env.N2A_SHOT) await page.screenshot({ path: join(process.env.N2A_SHOT, "range-job.png") });
  await ask.getByRole("button", { name: "Huỷ" }).click();
  await ask.waitFor({ state: "detached" });
  ok(savedRate() === rateBefore, "Huỷ thì tốc độ đã lưu không đổi");
};
flow.opts = { withChapter: false }; // the 4 chapters are added below, after the auto job is turned off
await run("d4-khoang-chuong", flow);
