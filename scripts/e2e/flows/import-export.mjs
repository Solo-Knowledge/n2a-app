// export / import of settings (spec 2026-12-04-import-export-settings) with stubbed native dialogs.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { nav, ok, run } from "../lib/harness.mjs";
const tts = (o = {}) => ({ kind: "tts", label: "Nhà", baseUrl: "http://localhost:20128/v1", model: "tts-1", extra: {}, voices: ["alloy"], maxChunkChars: 4000, ...o });
await run("d2-import-export", async (h) => {
  const { page } = h;
  const cfgFile = join(h.cfg, "config.json");
  const conf = () => JSON.parse(readFileSync(cfgFile, "utf8"));
  const c0 = conf(); c0.providers = { "c-bbbbbb": { ...tts({ label: "Hai" }), apiKey: "SECRET-KEY-123" } }; writeFileSync(cfgFile, JSON.stringify(c0));
  await nav(page, "Cài đặt");
  await page.getByRole("heading", { name: "Sao lưu và chuyển máy" }).waitFor();

  // export: cancel does nothing; saving writes a file with no key
  await h.stubSave(null);
  await page.getByRole("button", { name: "Xuất cài đặt..." }).click();
  await page.waitForTimeout(500);
  ok((await page.locator(".toast").count()) === 0, "huỷ hộp thoại lưu: không có thông báo");
  const outFile = join(h.dir, "out.json");
  await h.stubSave(outFile);
  await page.getByRole("button", { name: "Xuất cài đặt..." }).click();
  await page.getByText(/Đã xuất 1 provider ra .*không kèm key/).waitFor();
  const text = readFileSync(outFile, "utf8");
  ok(!text.includes("SECRET-KEY-123") && JSON.parse(text).providers["c-bbbbbb"].hadKey === true, "file xuất không chứa key, hadKey = true");

  // import a garbage file: a toast, config.json untouched
  const before = readFileSync(cfgFile, "utf8");
  const bad = join(h.dir, "bad.json"); writeFileSync(bad, "{ không phải json", "utf8");
  await h.stubOpen([bad]);
  await page.getByRole("button", { name: "Nhập cài đặt..." }).click();
  await page.locator(".toast.error").first().waitFor();
  ok(readFileSync(cfgFile, "utf8") === before && (await page.getByRole("dialog").count()) === 0, "file hỏng: toast lỗi, không mở hộp, config.json giữ nguyên");
  await page.waitForFunction(() => document.querySelectorAll(".toast.error").length === 0, null, { timeout: 20_000 });

  // a real import: Hai (existing, baseUrl changes => key must be dropped), Ba (new)
  const file = join(h.dir, "in.json");
  writeFileSync(file, JSON.stringify({ format: "n2a-settings", version: 1, providers: { "c-bbbbbb": tts({ label: "Hai", baseUrl: "https://elsewhere.example/v1", hadKey: true }), "c-cccccc": tts({ label: "Ba", hadKey: true }) } }), "utf8");
  await h.stubOpen([file]);
  await page.getByRole("button", { name: "Nhập cài đặt..." }).click();
  const dlg = page.getByRole("dialog", { name: "Nhập cài đặt" });
  await dlg.waitFor();
  await dlg.getByText(/Key sẽ bị xóa vì địa chỉ đổi/).waitFor();
  await page.keyboard.press("Escape"); await dlg.waitFor({ state: "detached" });
  ok(readFileSync(cfgFile, "utf8") === before, "Esc đóng hộp xác nhận và không ghi gì");
  await page.getByRole("button", { name: "Nhập cài đặt..." }).click();
  await dlg.waitFor();
  await dlg.getByRole("checkbox", { name: /Ba/ }).uncheck();           // untick one provider
  await dlg.getByRole("button", { name: "Nhập", exact: true }).dblclick(); // double click
  await page.getByRole("dialog", { name: "Đã nhập cài đặt" }).waitFor();
  const c = conf();
  ok(!c.providers["c-cccccc"], "bỏ tick provider Ba: Ba không được nhập");
  ok(c.providers["c-bbbbbb"].baseUrl === "https://elsewhere.example/v1" && c.providers["c-bbbbbb"].apiKey === "", "đổi baseUrl: key cũ bị xoá, không gửi tới địa chỉ mới");
  await page.getByRole("dialog", { name: "Đã nhập cài đặt" }).getByText(/Cần nhập key: Hai/).waitFor();
  await page.getByRole("button", { name: "Đóng" }).click();
  await page.locator(".provider-row", { hasText: "Hai" }).waitFor();
  ok(c.library === c0.library, "khóa library vẫn còn sau khi nhập");
  // file changed between preview and apply is covered in controller.test.ts; a second apply of the spent token:
  ok((await page.locator(".toast.error").count()) === 0, "bấm đôi 'Nhập' không sinh thông báo lỗi");
});
