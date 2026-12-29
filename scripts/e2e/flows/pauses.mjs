// Pause levels (spec 2026-12-29-khoang-nghi): shortening long silences of the Edge provider through Settings > Khoảng nghỉ.
// Uses the fake provider's tone mode, which leaves a 300 ms gap after a colon, so a long gap exists to be shortened.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { nav, ok, run } from "../lib/harness.mjs";
process.env.N2A_FAKE_TONE = "1";
const flow = async (h) => {
  const { page, tools, lib, env } = h;
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const cfgFile = join(h.cfg, "config.json");
  const cfg = () => { try { return JSON.parse(readFileSync(cfgFile, "utf8")); } catch { return {}; } };

  // Six sentences in three paragraphs, with colons so the fake voice leaves clause gaps.
  const file = join(h.dir, "pauses.txt");
  writeFileSync(file, "Chương 1: Khoảng nghỉ\n\nAnh nói: đi thôi. Cô đáp: được rồi.\n\nTrời tối: đèn sáng. Gió thổi: lá rơi.\n\nĐêm xuống: yên lặng. Mọi người: ngủ say.\n", "utf8");
  await tools.addChapter(lib, "truyen-thu", file, env);
  const state = () => h.db((d) => d.prepare("SELECT audio_file f, audio_duration t, audio_at at FROM chapters WHERE position = 1").get());
  // Waits until the chapter's audio_at differs from `prev` (a new render finished); returns { t, at }.
  const waitAudio = async (prev) => {
    const t0 = Date.now();
    for (;;) {
      const r = state();
      if (r.f != null && r.t != null && r.at !== prev) return r;
      if (Date.now() - t0 > 120_000) throw new Error(`hết giờ chờ audio: ${JSON.stringify(r)}`);
      await page.waitForTimeout(300);
    }
  };

  await nav(page, "Thư viện");
  await page.locator(".story-card").first().click();
  await page.waitForFunction(() => document.querySelectorAll(".chapters .state.co-audio").length === 1, null, { timeout: 120_000 })
    .catch((e) => { throw new Error(`${e.message}; job_items: ${JSON.stringify(h.db((d) => d.prepare("SELECT status, error FROM job_items").all()))}`); });
  const first = await waitAudio(null);
  const a = first.t;
  ok(a > 0, `bước 1: có audio, dài A = ${a} giây`);

  await nav(page, "Cài đặt");
  const row = page.locator('li.provider-row[data-provider="edge"]');
  await row.getByRole("button", { name: "Khoảng nghỉ" }).click();
  const dlg = page.getByRole("dialog");
  const val = (n) => dlg.getByLabel(n, { exact: true }).inputValue();
  await dlg.getByLabel("Hết câu", { exact: true }).waitFor();
  const vals = [await val("Hết câu"), await val("Hết đoạn"), await val("Ngắt cảnh")];
  ok(JSON.stringify(vals) === JSON.stringify(["0,45", "0,65", "1,2"]), `bước 2: ba ô mặc định ${vals.join(" / ")}`);

  await dlg.getByLabel("Hết câu", { exact: true }).fill("9");
  await dlg.getByText("Nhập từ 0,1 đến 3 giây.").waitFor({ timeout: 5000 });
  ok(await dlg.getByRole("button", { name: "Lưu", exact: true }).isDisabled(), "bước 3: '9' báo lỗi tại ô và nút Lưu tắt");

  await dlg.getByLabel("Giữ nguyên như provider đọc").check();
  await dlg.getByRole("button", { name: "Lưu", exact: true }).click();
  await dlg.waitFor({ state: "detached", timeout: 10_000 });
  ok(cfg().pauses && cfg().pauses.edge === null, "bước 4: config.json có pauses.edge = null");
  await nav(page, "Thư viện");
  await page.locator(".story-card").first().click();
  await page.locator(".chapters .state.co-audio").first().waitFor({ timeout: 10_000 });
  ok(state().f !== null && (await page.locator(".chapters .state.co-audio").count()) === 1, "bước 4: chương vẫn 'co-audio' trên giao diện");

  const rerun = async () => {
    await nav(page, "Thư viện");
    await page.locator(".story-card").first().click();
    await page.getByLabel("Chọn chương 1", { exact: true }).check();
    await page.locator(".chapters-head").getByRole("button", { name: "Tạo audio", exact: true }).click();
    await page.getByRole("dialog", { name: "Xác nhận" }).getByRole("button", { name: "Tạo audio" }).click();
  };
  await rerun();
  const second = await waitAudio(first.at);
  const b = second.t;
  ok(b > a, `bước 5: giữ nguyên thì B = ${b} > A = ${a}`);

  await nav(page, "Cài đặt");
  await row.getByRole("button", { name: "Khoảng nghỉ" }).click();
  await dlg.getByLabel("Hết câu", { exact: true }).waitFor();
  await dlg.getByRole("button", { name: "Về mặc định" }).click();
  await dlg.getByRole("button", { name: "Lưu", exact: true }).click();
  await dlg.waitFor({ state: "detached", timeout: 10_000 });
  ok(!("pauses" in cfg()), "bước 6: config.json không còn khoá pauses");
  await rerun();
  const c = (await waitAudio(second.at)).t;
  ok(Math.abs(c - a) <= 0.05, `bước 6: về mặc định, độ dài ${c} ≈ A ${a}`);

  ok(errors.length === 0, `bước 7: không có lỗi console (${errors.slice(0, 2).join("; ")})`);
};
flow.opts = { withChapter: false }; // the six-sentence chapter is added in the flow
await run("pauses", flow);
