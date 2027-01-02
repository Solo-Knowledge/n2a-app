// Speed limit of a TTS provider (spec 2027-01-02-gioi-han-tts): the boxes under Edge in Settings (the fake provider plays
// Edge), saved to config.json, kept after a restart, and the wait line of the sidebar when "lượt/phút" holds a chapter back;
// "Về mặc định" lets it go on at once.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { nav, ok, run } from "../lib/harness.mjs";

const flow = async (h) => {
  let { page } = h;
  const errors = [];
  const watch = (p) => p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  watch(page);
  const cfg = () => { try { return JSON.parse(readFileSync(join(h.cfg, "config.json"), "utf8")); } catch { return {}; } };
  const box = (n) => page.getByLabel(`Edge ${n}`, { exact: true });
  const row = () => page.locator('[data-tts-limit="edge"]');
  const save = () => row().getByRole("button", { name: "Lưu", exact: true });

  await nav(page, "Cài đặt");
  await box("đoạn cùng lúc").waitFor();
  ok((await box("đoạn cùng lúc").inputValue()) === "2", "bước 1: ô đoạn cùng lúc mặc định là 2");
  await box("đoạn cùng lúc").fill("9");
  await row().getByText("Từ 1 đến 8").waitFor({ timeout: 5000 });
  ok(await save().isDisabled(), "bước 1: '9' báo 'Từ 1 đến 8' và nút Lưu tắt");

  await box("đoạn cùng lúc").fill("4");
  await box("lượt/phút").fill("1");
  await save().click();
  const t0 = Date.now();
  for (;;) {
    const l = cfg().ttsLimits?.edge;
    if (l && l.parallel === 4 && l.perMinute === 1) break;
    if (Date.now() - t0 > 15_000) throw new Error(`config.json chưa có ttsLimits.edge: ${JSON.stringify(cfg().ttsLimits)}`);
    await page.waitForTimeout(200);
  }
  ok(true, "bước 2: config.json có ttsLimits.edge = 4 đoạn, 1 lượt/phút");

  await h.app.close();
  page = await h.relaunch();
  watch(page);
  await nav(page, "Cài đặt");
  await box("đoạn cùng lúc").waitFor();
  ok((await box("đoạn cùng lúc").inputValue()) === "4" && (await box("lượt/phút").inputValue()) === "1", "bước 3: mở lại app, hai ô vẫn là 4 và 1");

  // About 4,000 characters: four or more chunks of the Edge size, so the second call has to wait for the minute.
  const file = join(h.dir, "dai.txt");
  const para = (i) => `Đây là đoạn số ${i}. Trời hôm nay rất đẹp, gió nhẹ thổi qua cánh đồng xanh và mọi người cùng nhau đi dạo.`;
  writeFileSync(file, `Chương 2: Dài\n\n${Array.from({ length: 36 }, (_, i) => para(i)).join("\n\n")}\n`, "utf8");
  await h.tools.addChapter(h.lib, "truyen-thu", file, h.env);
  await page.locator(".queue").getByText(/^Đã đạt giới hạn của Edge, tiếp tục lúc \d{1,2}:\d{2}\.$/).waitFor({ timeout: 60_000 });
  ok(true, "bước 4: thanh bên hiện 'Đã đạt giới hạn của Edge, tiếp tục lúc …'");

  await nav(page, "Cài đặt");
  await row().getByRole("button", { name: "Về mặc định" }).click();
  const t1 = Date.now();
  for (;;) {
    const n = h.db((d) => d.prepare("SELECT count(*) n FROM chapters WHERE position = 1 AND audio_file IS NOT NULL").get().n);
    if (n === 1) break;
    if (Date.now() - t1 > 20_000) throw new Error("chương chưa có audio sau 20 giây về mặc định");
    await page.waitForTimeout(300);
  }
  ok(Date.now() - t1 < 20_000, "bước 5: chương xong trong 20 giây, không đợi hết phút");
  await page.locator(".queue").getByText(/^Đã đạt giới hạn/).waitFor({ state: "detached", timeout: 10_000 });
  ok(true, "bước 5: dòng chờ biến mất");
  ok(!("ttsLimits" in cfg()), "bước 5: config.json không còn ttsLimits");
  ok(errors.length === 0, `bước 6: không có lỗi console (${errors.slice(0, 2).join("; ")})`);
};
flow.opts = { withChapter: false };
await run("tts-limit", flow);
