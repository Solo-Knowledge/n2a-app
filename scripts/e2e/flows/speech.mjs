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
    // Only lines that are the same on both sides are compared (inside a changed block rows may differ); the key is the text.
    const rows = (side) => {
      const m = new Map(), dup = new Set();
      for (const l of host.shadowRoot.querySelectorAll(`.cm-merge-${side} .cm-line`)) {
        if (l.classList.contains("cm-changedLine")) continue;
        const c = l.cloneNode(true); c.querySelectorAll(".speech-note, .cm-widgetBuffer").forEach((e) => e.remove());
        const t = c.textContent.trim(), r = l.getBoundingClientRect();
        if (t === "" || r.height === 0) continue;
        if (m.has(t)) dup.add(t);
        m.set(t, r.top);
      }
      for (const t of dup) m.delete(t);
      return m;
    };
    const hasText = (line) => { const c = line.cloneNode(true); c.querySelectorAll(".speech-note, .cm-widgetBuffer").forEach((e) => e.remove()); return c.textContent.trim() !== ""; };
    let seen = 0; const bad = [], over = [], notes = new Map();
    for (let y = 0; y <= host.scrollHeight; y += 400) {
      host.scrollTop = y;
      await wait();
      const a = rows("a"), b = rows("b"), box = host.getBoundingClientRect();
      for (const [n, top] of a) if (b.has(n) && top > box.top && top < box.bottom) { seen++; if (Math.abs(b.get(n) - top) > 1.5) bad.push(`${n}: ${b.get(n) - top}`); }
      // a note must not sit on a line that has text (more than 3px)
      const lines = [...host.shadowRoot.querySelectorAll(".cm-merge-b .cm-line")].filter(hasText);
      for (const note of host.shadowRoot.querySelectorAll(".cm-merge-b .speech-note")) {
        const r = note.getBoundingClientRect();
        notes.set(`${note.textContent}@${(note.closest(".cm-line") ?? note.previousElementSibling ?? note).textContent.slice(0, 30)}`, note.textContent);
        for (const l of lines) {
          const t = l.getBoundingClientRect(), v = Math.min(r.bottom, t.bottom) - Math.max(r.top, t.top), h = Math.min(r.right, t.right) - Math.max(r.left, t.left);
          if (v > 3 && h > 3) over.push(`${note.textContent.slice(0, 24)} / ${l.textContent.slice(0, 16)}: ${v.toFixed(1)}`);
        }
      }
    }
    host.scrollTop = 0;
    await wait();
    return { seen, bad, over, notes: [...notes.values()] };
  });

  /** Sets the window's inner width (a virtual display may be smaller, so the CDP override is the fallback). */
  const width = async (w) => {
    await page.setViewportSize({ width: w, height: 900 });
    if ((await page.evaluate(() => innerWidth)) !== w) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: w, height: 900, deviceScaleFactor: 1, mobile: false });
    }
    await page.waitForTimeout(250);
  };
  const straight = async (what, min = 0) => {
    const r = await aligned();
    ok(r.seen >= min && r.bad.length === 0 && r.over.length === 0, `${what}: thẳng hàng và chú thích không đè chữ (${r.seen} dòng, lệch: ${r.bad.slice(0, 3).join("; ") || "không"}, đè: ${r.over.slice(0, 2).join("; ") || "không"})`);
    return r;
  };
  const NOTES = ["Không đọc đoạn này · Bỏ dòng chỉ có dấu chấm", "Nối câu sau dấu hai chấm", "Thêm dấu chấm cuối câu"];
  const note = (cls, text) => page.locator(`.speech-note.${cls}`, text ? { hasText: text } : {});

  let d = await open();
  ok((await d.getByRole("heading", { level: 1 }).textContent()) === "Chương 2: Lên đường", "tiêu đề không lặp số chương");
  ok((await summary(d)).startsWith("4 tự chuẩn hoá · 0 sửa tay"), `mở màn hình: 4 tự chuẩn hoá, 0 sửa tay (${await summary(d)})`);
  ok((await lineOf(right, "Người lữ khách thở dài").textContent()) === "Người lữ khách thở dài: “Đi thôi.”", "bên phải hiện dòng đã nối");
  ok((await d.locator(".cm-mergeSpacer").count()) > 0, "dòng bị bỏ: bên phải có vùng giữ chỗ cho chú thích");
  if (process.env.N2A_SHOT) await page.screenshot({ path: join(process.env.N2A_SHOT, "app1.png") });
  let a = await straight("lúc mở", 30);
  ok(NOTES.every((t) => a.notes.some((n) => n.includes(t))) && a.notes.filter((n) => n.includes("Nối câu sau dấu hai chấm")).length === 2 && a.notes.length === 4, `bốn chú thích đúng chữ (${JSON.stringify(a.notes)})`);
  await width(1100);
  await straight("ở 1100px", 15);
  await width(2560);
  await straight("ở 2560px", 15);
  await width(1366);
  ok(await d.getByRole("button", { name: "Lưu", exact: true }).isDisabled(), "chưa sửa gì thì nút Lưu bị tắt");

  // fold the lines that are the same: every note stays, the rows stay straight, a click opens a fold
  const only = d.getByRole("button", { name: "Chỉ hiện chỗ khác" });
  const folds = () => page.locator(".cm-collapsedLines");
  await only.click();
  await folds().first().waitFor();
  ok((await only.getAttribute("aria-pressed")) === "true" && /^\d+ dòng giống nhau$/.test((await folds().first().textContent()).trim()), `gập đoạn: hiện "N dòng giống nhau" (${await folds().first().textContent()})`);
  a = await straight("khi gập đoạn");
  ok(NOTES.every((t) => a.notes.some((n) => n.includes(t))) && a.notes.length === 4, `khi gập đoạn mọi chú thích còn khi cuộn hết (${a.notes.length})`);
  const bar = await folds().first().evaluate((e) => {
    // Any CSS color to its lightness 0..255, transparent = 0 (the page behind is dark).
    const light = (c) => { const x = document.createElement("canvas").getContext("2d"); x.fillStyle = c; x.fillRect(0, 0, 1, 1); const [r, g, b] = x.getImageData(0, 0, 1, 1).data; return (r + g + b) / 3; };
    const s = getComputedStyle(e);
    return { image: s.backgroundImage, bg: light(s.backgroundColor), fg: light(s.color), icon: getComputedStyle(e, "::before").content };
  });
  ok(bar.image === "none" && bar.bg < 80 && bar.fg - bar.bg > 80 && !bar.icon.includes("⦚"), `thanh gập nền tối, chữ đọc được (${JSON.stringify(bar)})`);
  const folded = await folds().count();
  await folds().first().click();
  await page.waitForTimeout(300);
  ok((await folds().count()) < folded, "bấm vào chỗ gập thì mở ra");
  await straight("sau khi mở một chỗ gập");
  await only.click();
  await page.waitForTimeout(300);
  ok((await folds().count()) === 0 && (await only.getAttribute("aria-pressed")) === "false", "tắt Chỉ hiện chỗ khác: hiện lại đủ");
  await straight("sau khi tắt gập", 30);

  // split the joined line by hand on the right
  await lineOf(right, "Người lữ khách thở dài").click();
  await page.keyboard.press("Home");
  for (let i = 0; i < "Người lữ khách thở dài:".length; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await waitSummary(d, /1 sửa tay/);
  ok((await d.locator(".cm-gutterElement .hand").count()) === 2, "hai dòng vừa tách được đánh dấu sửa tay");
  ok((await note("hand", "Sửa tay").count()) === 1 && (await summary(d)).startsWith("3 tự chuẩn hoá · 1 sửa tay"), `dòng sửa tay chỉ có chú thích Sửa tay, không còn chú thích tự động (${await summary(d)})`);
  await straight("khi có chú thích sửa tay");
  // back to the automatic reading, and Ctrl+Z in the right column takes that back
  await note("hand").getByRole("button", { name: "Về bản tự động" }).click();
  await waitSummary(d, /0 sửa tay/);
  ok((await lineOf(right, "Người lữ khách thở dài").textContent()) === "Người lữ khách thở dài: “Đi thôi.”", "Về bản tự động: dòng nối lại");
  await lineOf(right, "Người lữ khách thở dài").click();
  await page.keyboard.press("Control+z");
  await waitSummary(d, /1 sửa tay/);
  ok((await note("hand").count()) === 1, "Ctrl+Z ở cột phải: trở lại một chỗ sửa tay");

  // delete a whole line on the right: the note says it is not read, and can bring it back
  await page.evaluate(() => { document.querySelector(".speech-host").scrollTop = 1e6; });
  await lineOf(right, "Hết chương.").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Shift+Home");
  await page.keyboard.press("Backspace");
  await waitSummary(d, /2 sửa tay/);
  ok((await note("cut", "Không đọc đoạn này · Sửa tay").count()) === 1, "xoá một dòng bên phải: có chú thích Không đọc đoạn này · Sửa tay");
  await straight("khi xoá một dòng");
  await page.evaluate(() => { document.querySelector(".speech-host").scrollTop = 1e6; });
  await note("cut", "Sửa tay").getByRole("button", { name: "Lấy lại" }).click();
  await waitSummary(d, /1 sửa tay/);
  ok((await lineOf(right, "Hết chương.").count()) === 1 && (await note("cut", "Sửa tay").count()) === 0, "Lấy lại: dòng trở về");

  // add a paragraph on the left
  await page.evaluate(() => { document.querySelector(".speech-host").scrollTop = 0; });
  await lineOf(left, "Trời đã tối.").click();
  await page.keyboard.press("End");
  await page.keyboard.type("\nMột người đi tới, nói:\nJk mới tới đây.");
  await lineOf(right, "Một người đi tới, nói: Jk mới tới đây.").waitFor({ timeout: 8000 });
  ok((await lineOf(right, "Người lữ khách thở dài").textContent()).trim() === "Người lữ khách thở dài:", "đoạn mới được chuẩn hoá, chỗ ngắt tay vẫn còn");
  await straight("sau khi sửa hai bên");

  // change the hand-edited paragraph on the left: a conflict box right under that paragraph
  const conflict = page.locator(".speech-note.conflict");
  const editHandParagraph = async (prefix, from) => {
    await lineOf(left, from).click();
    await page.keyboard.press("Home");
    await page.keyboard.type(prefix);
    await conflict.first().waitFor({ timeout: 8000 });
  };
  await editHandParagraph("Lúc này, ", "Người lữ khách thở dài");
  ok((await conflict.count()) === 1 && (await summary(d)).includes("1 chỗ cần chọn"), `sửa bản gốc đúng đoạn đã sửa tay: một khung xung đột, trạng thái ghi 1 chỗ cần chọn (${await summary(d)})`);
  const under = await page.evaluate(() => {
    const host = document.querySelector(".speech-host"), c = host.shadowRoot.querySelector(".cm-merge-b .speech-note.conflict");
    const r = c.getBoundingClientRect();
    const lines = [...host.shadowRoot.querySelectorAll(".cm-merge-b .cm-line")].filter((l) => l.getBoundingClientRect().bottom <= r.top + 2);
    return lines.at(-1)?.textContent ?? "";
  });
  ok(under.includes("Đi thôi"), `khung xung đột nằm ngay dưới đoạn liên quan (dòng ngay trên: ${under})`);
  await straight("khi có khung xung đột");
  if (process.env.N2A_SHOT) await page.screenshot({ path: join(process.env.N2A_SHOT, "app2.png") });
  // the status link brings the box into view, from far away
  await page.evaluate(() => { document.querySelector(".speech-host").scrollTop = 1e6; });
  await page.waitForTimeout(300);
  await d.getByRole("button", { name: "1 chỗ cần chọn" }).click();
  await page.waitForTimeout(600);
  const visible = await page.evaluate(() => {
    const host = document.querySelector(".speech-host"), c = host.shadowRoot.querySelector(".speech-note.conflict");
    if (!c) return false;
    const r = c.getBoundingClientRect(), b = host.getBoundingClientRect();
    return r.top >= b.top - 1 && r.bottom <= b.bottom + 1;
  });
  ok(visible, "bấm 1 chỗ cần chọn: khung xung đột nằm trong tầm nhìn");
  // "Dùng bản mới": the new reading replaces the hand edit
  await conflict.first().getByRole("button", { name: "Dùng bản mới" }).click();
  await conflict.first().waitFor({ state: "detached" });
  ok((await lineOf(right, "Lúc này, Người lữ khách thở dài").textContent()).trim() === "Lúc này, Người lữ khách thở dài: “Đi thôi.”", "Dùng bản mới: bên phải là bản tự động mới");
  // the same again, and this time keep the hand edit
  await lineOf(right, "Lúc này, Người lữ khách thở dài").click();
  await page.keyboard.press("Home");
  for (let i = 0; i < "Lúc này, Người lữ khách thở dài:".length; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await waitSummary(d, /sửa tay/);
  await editHandParagraph("Rồi ", "Lúc này, Người lữ khách thở dài");
  await conflict.first().getByRole("button", { name: "Giữ bản sửa tay" }).click();
  await conflict.first().waitFor({ state: "detached" });
  ok((await lineOf(right, "Lúc này, Người lữ khách thở dài").textContent()).trim() === "Lúc này, Người lữ khách thở dài:", "Giữ bản sửa tay: chỗ ngắt tay còn nguyên");
  await straight("sau khi chọn xong");

  // Esc asks first, then save
  await page.keyboard.press("Escape");
  const ask = page.getByRole("dialog", { name: "Xác nhận" });
  await ask.getByRole("button", { name: "Huỷ" }).click();
  ok(await d.isVisible(), "Esc khi có thay đổi: hỏi trước, Huỷ thì ở lại");
  ok(!(await page.locator(".drawer").count()), "đang so sánh: không còn ngăn đọc nào trong trang");
  ok(await page.evaluate(() => [...document.querySelectorAll("main")].every((m) => m.matches(".compare") || m.hidden)), "trang truyện phía sau bị ẩn");
  ok(await page.evaluate(() => { const f = [...document.querySelectorAll("a[href], button, input, [tabindex]")].filter((e) => e.closest("main.story") && !e.disabled && e.tabIndex >= 0); return f.every((e) => e.getClientRects().length === 0); }), "trang truyện phía sau không nhận Tab");
  // 1366 wide: the menu stays; 1100: it hides and "Hiện menu" appears, Esc closes only the menu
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
  ok(readFileSync(join(h.lib, "truyen-thu", "text", `${id}.txt`), "utf8").includes("Rồi Lúc này, Người lữ khách thở dài:"), "văn bản gốc được lưu");
  ok((await status()).speechEdited === true, "chương được ghi nhận có bản đọc sửa tay");

  // the audio is made from the right side
  for (const until = Date.now() + 45_000; (await status()).state !== "co-audio"; await page.waitForTimeout(500)) {
    if (Date.now() > until) throw new Error(`audio chưa xong: ${(await status()).state}`);
    const again = page.getByRole("button", { name: "Tạo lại audio" });
    if ((await status()).state === "lech" && (await again.isVisible())) await again.click();
  }
  const srt = readFileSync(join(h.lib, "truyen-thu", "out", `${(await status()).audioFile}.srt`), "utf8");
  ok(!srt.includes("Rồi "), "audio dùng bản sửa tay đã giữ, không phải bản tự động");
  ok(!/Không đọc|Sửa tay|Về bản tự động|Nối câu|Thêm dấu chấm|tự chuẩn hoá/.test(srt + readFileSync(join(h.lib, "truyen-thu", "text", `${id}.txt`), "utf8")), "chữ của chú thích không lọt vào văn bản lưu ra");
  ok(srt.includes("Jk mới tới đây."), "audio có đoạn vừa thêm");

  // closing the compare page leaves the list as it was: page, filter, ticks, scroll and the chapter in the drawer
  await h.tools.setSettings(h.lib, { autoJob: false }, h.env);
  // a chapter saved with single newlines (no blank lines), "..." in the middle and at the end: rows stay straight, notes stay off the text
  const file2 = join(h.dir, "c2.txt");
  writeFileSync(file2, ["Chương 61: Một dòng", "Trời đã tối.", "...", "Người lữ khách thở dài:", "“Đi thôi.”", ...filler.slice(0, 12).flatMap((l, i) => (i % 5 === 3 ? ["Hắn đi mãi, đi mãi,", "rồi dừng lại."] : [l])), "...", "Hết chương.", "..."].join("\n") + "\n", "utf8");
  await h.tools.addChapter(h.lib, "truyen-thu", file2, h.env);
  await nav(page, "Thư viện");
  await page.locator(".story-card").first().click();
  await page.locator(".chapters .title", { hasText: "Một dòng" }).click({ timeout: 10_000 });
  d = await open();
  ok(/^\d+ tự chuẩn hoá · 0 sửa tay/.test(await summary(d)), `chương nối bằng một dấu xuống dòng: mở được (${await summary(d)})`);
  a = await straight("chương một dòng", 8);
  ok(a.notes.filter((n) => n.includes("Không đọc đoạn này · Bỏ dòng chỉ có dấu chấm")).length >= 2, `chương một dòng: chú thích ... ở giữa và ở cuối (${a.notes.length} chú thích)`);
  // the first line goes away on the left: a note in front of the first line, nothing throws
  await lineOf(left, "Chương 61").click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+End");
  await page.keyboard.type("...");
  await page.waitForTimeout(900);
  await straight("khi dòng đầu bị cắt");
  ok((await note("cut", "Bỏ dòng chỉ có dấu chấm").count()) >= 1, "dòng đầu bị cắt: chú thích vẫn hiện");
  await lineOf(left, "...").first().click();
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(900);
  await d.getByRole("button", { name: "Quay lại chương" }).click();
  await page.locator(".drawer h2").waitFor({ timeout: 8000 }).catch(() => {});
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
  await page.getByRole("navigation", { name: "Trang" }).getByText(/\/ 60$/).waitFor({ timeout: 20_000 });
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
