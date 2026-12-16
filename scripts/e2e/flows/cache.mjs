// temp files (spec 2026-12-04-file-tam-giu-lai) through the real UI: badge, keep-hours validation, "Dọn cache", expiry sweep.
import { join } from "node:path";
import { nav, ok, run } from "../lib/harness.mjs";
await run("d1-file-tam", async (h) => {
  const { page } = h;
  await nav(page, "Thư viện");
  await page.locator(".story-card").first().click();
  await page.waitForFunction(() => document.querySelectorAll(".chapters .state.co-audio").length === 1, null, { timeout: 90_000 });
  await page.locator(".chapters .title").first().click();
  await page.getByRole("dialog").getByText(/Đã lưu giọng đọc · còn ~48 giờ/).waitFor({ timeout: 15_000 });
  await page.keyboard.press("Escape");
  const id = h.db((d) => d.prepare("SELECT id FROM chapters").get().id);
  ok(h.existsSync(join(h.lib, ".work", String(id))), "badge 'còn ~48 giờ' và .work/<id> còn trên đĩa sau khi render");

  // Slow "settings" answer: what is typed before it arrives must not be overwritten by it.
  await h.app.evaluate(({ ipcMain }) => {
    const original = ipcMain._invokeHandlers.get("n2a:invoke");
    ipcMain.removeHandler("n2a:invoke");
    ipcMain.handle("n2a:invoke", async (e, name, args) => {
      if (name === "settings") await new Promise((r) => setTimeout(r, 1000));
      return original(e, name, args);
    });
  });
  await nav(page, "Cài đặt");
  const keep = page.getByLabel("Giữ file tạm (giờ)");
  const rate = page.getByLabel("Tốc độ", { exact: true });
  await keep.fill("7"); await rate.fill("1.3");
  await page.waitForTimeout(1500);
  ok((await keep.inputValue()) === "7" && (await rate.inputValue()) === "1.3", "cài đặt tải chậm: chữ vừa gõ ở hai ô số không bị ghi đè");
  const save = page.locator("section", { has: keep }).getByRole("button", { name: "Lưu", exact: true });
  for (const bad of ["abc", "", "999", "-1", "1.5"]) {
    await keep.fill(bad); await save.click();
    await page.locator(".toast.error").first().waitFor({ timeout: 5000 });
    ok(true, `giờ giữ '${bad}' bị từ chối bằng toast lỗi`);
    await page.waitForFunction(() => document.querySelectorAll(".toast.error").length === 0, null, { timeout: 20_000 });
  }
  await keep.fill("24"); await save.click();
  await page.getByText("Đã lưu thời gian giữ file tạm.").waitFor();
  ok(h.db((d) => d.prepare("SELECT work_keep_hours v FROM settings").get().v) === 24, "24 giờ được ghi vào DB");

  // time passes without waiting: make the cache look 3 days old, then reopen the library (= sweep)
  h.db((d) => d.exec("UPDATE chapters SET work_used_at = work_used_at - 3*86400000"));
  await h.stubOpen([h.lib]);
  await page.getByRole("button", { name: "Đổi thư viện" }).click();
  await page.getByText("Đã đổi thư viện.").waitFor();
  for (let i = 0; i < 50 && h.existsSync(join(h.lib, ".work", String(id))); i++) await page.waitForTimeout(100);
  ok(!h.existsSync(join(h.lib, ".work", String(id))), "quá hạn 24 giờ: mở lại thư viện dọn .work/<id>");

  // "Dọn cache": a second chapter renders, then the manual clean
  await h.tools.addChapter(h.lib, "truyen-thu", h.chap(2), h.env);
  await nav(page, "Thư viện"); await page.locator(".story-card").first().click();
  await page.waitForFunction(() => document.querySelectorAll(".chapters .state.co-audio").length === 2, null, { timeout: 90_000 });
  await nav(page, "Cài đặt");
  await page.getByRole("button", { name: /^Dọn \d/ }).click(); // "Dọn <size>"
  const ask = page.getByRole("dialog", { name: "Xác nhận" });
  await ask.getByText(/\(1 chương\)/).waitFor();
  await ask.getByRole("button", { name: "Dọn cache" }).click();
  await page.getByText(/Đã dọn 1 chương/).waitFor();
  ok(!h.existsSync(join(h.lib, ".work", String(id + 1))), "Dọn cache xoá .work của chương 2");
  ok(await page.getByRole("button", { name: "Dọn cache" }).isDisabled(), "nút Dọn cache tắt khi hết gì để dọn");
  const mp3s = h.db((d) => d.prepare("SELECT count(*) c FROM chapters WHERE audio_file IS NOT NULL").get().c);
  ok(mp3s === 2, "audio của 2 chương vẫn còn (dọn không đụng out/)");
});
