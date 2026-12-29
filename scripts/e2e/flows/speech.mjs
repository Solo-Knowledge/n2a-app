// Compare screen (spec 2026-12-28-ban-doc-tts): both sides shown whole and in line, both editable, hand edits survive a
// change of the text, conflicts are offered, and what is saved is what the audio is made from.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { nav, ok, run } from "../lib/harness.mjs";

const filler = Array.from({ length: 40 }, (_, i) => `Đoạn đệm số ${i + 1}, ${"kể tiếp câu chuyện dài trên đường núi quanh co, ".repeat((i % 4) + 1)}rồi dừng lại.`);
const TEXT = ["Chương 2: Lên đường", "Trời đã tối.", "...", "Người lữ khách thở dài:", "“Đi thôi.”", ...filler, "Người lạ nói:", "“Chờ đã.”", "Hết chương."].join("\n\n") + "\n";

const body = async (h) => {
  const { page } = h;
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const file = join(h.dir, "c.txt");
  writeFileSync(file, TEXT, "utf8");
  const { id } = await h.tools.addChapter(h.lib, "truyen-thu", file, h.env);
  const status = async () => (await h.tools.status(h.lib, "truyen-thu", h.env)).stories[0].chapters.find((c) => c.id === id);
  await nav(page, "Thư viện");
  await page.locator(".story-card").first().click();
  await page.locator(".chapters .title", { hasText: "Lên đường" }).click({ timeout: 10_000 });
  const open = async () => {
    await page.getByRole("button", { name: "So sánh và sửa bản đọc" }).click({ timeout: 8000 });
    const d = page.getByRole("main", { name: "So sánh và sửa bản đọc" });
    await d.getByRole("status").waitFor();
    return d;
  };
  const summary = (d) => d.getByRole("status").textContent();
  const waitSummary = (d, text) => d.getByRole("status").getByText(text).waitFor({ timeout: 8000 });
  const left = page.getByLabel("Văn bản gốc", { exact: true }), right = page.getByLabel("Bản gửi TTS", { exact: true });
  const lineOf = (side, text) => side.locator(".cm-line").filter({ hasText: text }).first();
  /** Lines with the same number must sit at the same height, at every scroll position. Returns the pairs seen and the bad ones. */
  const aligned = () => page.evaluate(async () => {
    const host = document.querySelector(".speech-host");
    const wait = () => new Promise((r) => { let n = 14; const f = () => (--n ? requestAnimationFrame(f) : r()); f(); });
    const rows = (side) => {
      const m = new Map();
      for (const g of host.shadowRoot.querySelectorAll(`.cm-merge-${side} .cm-lineNumbers .cm-gutterElement`)) {
        const r = g.getBoundingClientRect(), n = g.textContent;
        if (/^\d+$/.test(n) && r.height > 0 && g.style.visibility !== "hidden") m.set(n, r.top);
      }
      return m;
    };
    let seen = 0; const bad = [];
    for (let y = 0; y <= host.scrollHeight; y += 400) {
      host.scrollTop = y;
      await wait();
      const a = rows("a"), b = rows("b"), box = host.getBoundingClientRect();
      for (const [n, top] of a) if (b.has(n) && top > box.top && top < box.bottom) { seen++; if (Math.abs(b.get(n) - top) > 1.5) bad.push(`${n}: ${b.get(n) - top}`); }
    }
    host.scrollTop = 0;
    await wait();
    return { seen, bad };
  });

  let d = await open();
  ok((await summary(d)).startsWith("3 chỗ khác nhau, 0 chỗ sửa tay"), "mở màn hình: 3 chỗ khác nhau (dòng ... và hai chỗ nối sau dấu hai chấm)");
  ok((await lineOf(right, "Người lữ khách thở dài").textContent()) === "Người lữ khách thở dài: “Đi thôi.”", "bên phải hiện dòng đã nối");
  ok((await d.locator(".cm-mergeSpacer").count()) > 0 && (await d.locator(".cm-merge-a .cm-changedText").count()) > 0, "dòng bị bỏ được tô màu, bên kia có vùng giữ chỗ");
  if (process.env.N2A_SHOT) await page.screenshot({ path: join(process.env.N2A_SHOT, "app1.png") });
  let a = await aligned();
  ok(a.seen > 80 && a.bad.length === 0, `hai bên thẳng hàng (${a.seen} dòng, lệch: ${a.bad.slice(0, 3).join("; ") || "không"})`);
  ok(await d.getByRole("button", { name: "Lưu", exact: true }).isDisabled(), "chưa sửa gì thì nút Lưu bị tắt");

  // split the joined line by hand on the right
  await lineOf(right, "Người lữ khách thở dài").click();
  await page.keyboard.press("Home");
  for (let i = 0; i < "Người lữ khách thở dài:".length; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await waitSummary(d, /1 chỗ sửa tay/);
  ok((await d.locator(".hand").count()) === 2, "hai dòng vừa tách được đánh dấu sửa tay");

  // add a paragraph on the left
  await lineOf(left, "Trời đã tối.").click();
  await page.keyboard.press("End");
  await page.keyboard.type("\nMột người đi tới, nói:\nJk mới tới đây.");
  await lineOf(right, "Một người đi tới, nói: Jk mới tới đây.").waitFor({ timeout: 8000 });
  ok((await lineOf(right, "Người lữ khách thở dài").textContent()).trim() === "Người lữ khách thở dài:", "đoạn mới được chuẩn hoá, chỗ ngắt tay vẫn còn");
  a = await aligned();
  ok(a.bad.length === 0, `sau khi sửa hai bên vẫn thẳng hàng (lệch: ${a.bad.slice(0, 3).join("; ") || "không"})`);

  // change the hand-edited paragraph on the left: a conflict
  await lineOf(left, "Người lữ khách thở dài").click();
  await page.keyboard.press("Home");
  await page.keyboard.type("Lúc này, ");
  const conflicts = d.getByRole("list", { name: "Đoạn thay đổi ở cả hai bên" }).getByRole("listitem");
  await conflicts.first().waitFor({ timeout: 8000 });
  ok((await conflicts.count()) === 1, "sửa bản gốc đúng đoạn đã sửa tay: hiện một xung đột");
  if (process.env.N2A_SHOT) await page.screenshot({ path: join(process.env.N2A_SHOT, "app2.png") });
  await conflicts.first().getByRole("button", { name: "Giữ bản sửa tay" }).click();
  await conflicts.first().waitFor({ state: "detached" });

  // Esc asks first, then save
  await page.keyboard.press("Escape");
  const ask = page.getByRole("dialog", { name: "Xác nhận" });
  await ask.getByRole("button", { name: "Huỷ" }).click();
  ok(await d.isVisible(), "Esc khi có thay đổi: hỏi trước, Huỷ thì ở lại");
  ok(!(await page.locator(".drawer").count()), "đang so sánh: không còn ngăn đọc nào trong trang");
  ok(await page.evaluate(() => [...document.querySelectorAll("main")].every((m) => m.matches(".compare") || m.hidden)), "trang truyện phía sau bị ẩn");
  ok(await page.evaluate(() => { const f = [...document.querySelectorAll("a[href], button, input, [tabindex]")].filter((e) => e.closest("main.story") && !e.disabled && e.tabIndex >= 0); return f.every((e) => e.getClientRects().length === 0); }), "trang truyện phía sau không nhận Tab");
  // 1366 wide: the menu stays; 1100: it hides and "Hiện menu" appears, Esc closes only the menu
  const width = async (w) => {
    await page.setViewportSize({ width: w, height: 900 });
    if ((await page.evaluate(() => innerWidth)) !== w) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: w, height: 900, deviceScaleFactor: 1, mobile: false });
    }
    await page.waitForTimeout(200);
  };
  const menuShown = () => page.evaluate(() => { const e = document.querySelector(".sidebar"); return !!e && getComputedStyle(e).display !== "none"; });
  await width(1366);
  // every way out asks first, and staying keeps the typed text
  const stays = async (how, label) => {
    await how();
    await ask.waitFor({ timeout: 5000 });
    await ask.getByRole("button", { name: "Huỷ" }).click();
    await ask.waitFor({ state: "detached" });
    ok((await d.isVisible()) && (await d.getByRole("button", { name: "Lưu", exact: true }).isEnabled()), `${label}: hỏi trước, ở lại thì chữ còn`);
  };
  await stays(() => page.getByRole("button", { name: "Thư viện" }).click(), "bấm Thư viện");
  await stays(() => d.getByRole("button", { name: "Huỷ", exact: true }).click(), "nút Huỷ");
  await stays(() => d.getByRole("button", { name: "Quay lại chương" }).click(), "nút ←");
  const queueJob = page.locator(".queue button.queue-text");
  if (await queueJob.count()) await stays(() => queueJob.click(), "bấm job trong hàng chờ");
  await width(1366);
  ok(await menuShown(), "1366px: menu còn hiện khi so sánh");
  await width(1100);
  ok(!(await menuShown()), "1100px: menu ẩn khi so sánh");
  await page.getByRole("button", { name: /^Hiện menu/ }).click();
  ok(await menuShown(), "bấm Hiện menu: menu nổi lên");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  ok(!(await menuShown()) && (await d.isVisible()) && !(await ask.count()), "Esc khi menu mở chỉ đóng menu");
  await width(1366);
  await d.getByRole("button", { name: "Lưu", exact: true }).click();
  await d.waitFor({ state: "detached", timeout: 8000 });
  ok(readFileSync(join(h.lib, "truyen-thu", "text", `${id}.txt`), "utf8").includes("Lúc này, Người lữ khách thở dài:"), "văn bản gốc được lưu");
  ok((await status()).speechEdited === true, "chương được ghi nhận có bản đọc sửa tay");

  // the audio is made from the right side
  for (const until = Date.now() + 45_000; (await status()).state !== "co-audio"; await page.waitForTimeout(500)) {
    if (Date.now() > until) throw new Error(`audio chưa xong: ${(await status()).state}`);
    const again = page.getByRole("button", { name: "Tạo lại audio" });
    if ((await status()).state === "lech" && (await again.isVisible())) await again.click();
  }
  const srt = readFileSync(join(h.lib, "truyen-thu", "out", `${(await status()).audioFile}.srt`), "utf8");
  ok(!srt.includes("Lúc này, Người lữ khách"), "audio dùng bản sửa tay đã giữ, không phải bản tự động");
  ok(srt.includes("Jk mới tới đây."), "audio có đoạn vừa thêm");

  // closing the compare page leaves the list as it was: page, filter, ticks, scroll and the chapter in the drawer
  await h.tools.setSettings(h.lib, { autoJob: false }, h.env);
  for (let i = 2; i <= 60; i++) {
    const f = join(h.dir, `n${i}.txt`);
    writeFileSync(f, `Chương ${i}: Thử ${i}\n\nNội dung chương ${i}.\n`, "utf8");
    await h.tools.addChapter(h.lib, "truyen-thu", f, h.env);
  }
  await page.setViewportSize({ width: 1366, height: 460 });
  await nav(page, "Thư viện");
  await page.locator(".story-card").first().click();
  await page.locator("main.story").waitFor();
  await page.locator(".toasts > *").first().waitFor({ state: "detached", timeout: 20_000 }).catch(() => {});
  await page.getByRole("tab", { name: /^Chưa có audio/ }).click();
  await page.getByRole("navigation", { name: "Trang" }).getByText(/\/ 59$/).waitFor({ timeout: 20_000 });
  await page.getByRole("navigation", { name: "Trang" }).getByRole("button", { name: "2", exact: true }).click();
  const boxes = page.locator('.chapters input[type="checkbox"][aria-label^="Chọn chương"]');
  await boxes.nth(1).waitFor();
  await boxes.nth(1).check();
  await boxes.nth(2).check();
  const body = page.locator(".chapters-body");
  const scrolled = await body.evaluate((e) => (e.scrollTop = 60, e.scrollTop));
  await page.locator(".chapters .title").nth(3).click();
  const snap = () => page.evaluate(() => ({
    tab: document.querySelector('.filter-tabs [aria-selected="true"]')?.textContent,
    page: document.querySelector('.pager [aria-current="page"]')?.textContent,
    checked: [...document.querySelectorAll('.chapters input[type="checkbox"][aria-label^="Chọn chương"]')].map((e) => e.checked).join(),
    scroll: document.querySelector(".chapters-body").scrollTop,
    drawer: document.querySelector(".drawer h2")?.textContent,
  }));
  await page.locator(".drawer h2").waitFor();
  const before = await snap();
  await page.getByRole("button", { name: "So sánh và sửa bản đọc" }).click();
  const cmp = page.getByRole("main", { name: "So sánh và sửa bản đọc" });
  await cmp.getByRole("status").waitFor();
  await cmp.getByRole("button", { name: "Quay lại chương" }).click();
  await page.locator(".drawer h2").waitFor();
  const after = await snap();
  ok(before.page === "2" && before.checked.includes("true") && (scrolled === 0 || before.scroll > 0), `trạng thái trước khi so sánh có trang 2, hai ô chọn${scrolled ? ", đã cuộn" : ""} (${JSON.stringify(before)})`);
  ok(JSON.stringify(before) === JSON.stringify(after) && !!after.drawer, `đóng so sánh: trang, bộ lọc, ô chọn, cuộn và ngăn còn nguyên (${JSON.stringify(after)})`);
  ok(errors.length === 0, `không có lỗi trong cửa sổ (${errors.slice(0, 2).join(" | ") || "không"})`);
};
await run("speech", body);
