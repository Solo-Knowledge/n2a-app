// AI rule proposals (spec docs/superpowers/specs/2026-12-30-ai-de-xuat-quy-tac-design.md) with the fake text provider:
// find, review (edit one, untick one), add, audio follows the new reading, the rest waits after reopening, a second run
// sends nothing already reviewed, a skipped item never comes back, the text files never change. Then a story of 61
// phrases: two calls, "Huỷ" after the first one keeps what it answered and the next run sends only the last phrase.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { nav, ok, run } from "../lib/harness.mjs";

// Dummy text, no real story. Every chapter has the two names in different sentences, "HP" and the same repeated line.
const chapterText = (n) =>
  [`Chương ${n}: Lên đường`, `Ngày thứ ${n}, Arthur rút kiếm ra khỏi vỏ.`, `Bên kia sông, Merlin đứng nhìn ${n} canh giờ.`, `Máu của hắn còn ${n * 10}, HP chỉ còn một nửa.`, "Mời bạn ghé đọc truyện mỗi ngày."].join("\n\n") + "\n";
const LINE = "Mời bạn ghé đọc truyện mỗi ngày.";
// 61 lowercase made-up words that are not Vietnamese syllables: 61 phrases, so 2 calls of at most 60.
const WORDS = Array.from({ length: 61 }, (_, i) => `zq${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + (i % 26))}`);

const flow = async (h) => {
  const { page } = h;
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  await h.tools.setSettings(h.lib, { autoJob: false }, h.env);
  const A = "truyen-thu";
  const ids = [];
  for (let n = 1; n <= 5; n++) {
    const f = join(h.dir, `a${n}.txt`);
    writeFileSync(f, chapterText(n), "utf8");
    ids.push((await h.tools.addChapter(h.lib, A, f, h.env)).id);
  }
  const txt = (slug, id) => join(h.lib, slug, "text", `${id}.txt`);
  const before = ids.map((id) => readFileSync(txt(A, id)));

  const toast = (text) => page.locator(".toasts .toast", { hasText: text }).first().waitFor();
  const openClean = async (name) => {
    await nav(page, "Thư viện");
    await page.locator(".story-card", { hasText: name }).first().click();
    await page.getByRole("button", { name: /^Làm sạch/ }).click();
    const d = page.getByRole("dialog", { name: /Làm sạch văn bản/ });
    await d.getByRole("tab", { name: /AI đề xuất/ }).click();
    return d;
  };
  const closeClean = async (d) => {
    await d.getByRole("button", { name: "Đóng" }).click();
    await d.waitFor({ state: "detached" });
  };
  const ask = () => page.getByRole("dialog", { name: "Xác nhận" });
  const item = (d, phrase) => d.locator(".ai-item", { hasText: `“${phrase}”` });
  const pendingPhrases = async (d) => (await d.locator(".ai-item .ai-phrase").allTextContents()).map((s) => s.replace(/[“”]/g, "")).sort();
  const shot = async (d, name) => {
    if (!process.env.N2A_SHOT) return;
    await d.screenshot({ path: join(process.env.N2A_SHOT, `${name}.png`) });
  };
  const overflow = (d) => d.evaluate((el) => {
    const m = el.closest(".modal") ?? el;
    return m.scrollWidth - m.clientWidth;
  });

  // 1. "Tìm đề xuất": the question names 4 phrases and 1 call.
  let d = await openClean("Truyện thử");
  await d.getByRole("button", { name: "Tìm đề xuất" }).click();
  await ask().waitFor();
  const q = await ask().textContent();
  ok(q.includes("Gửi 4 cụm") && q.includes("1 lượt gọi"), `câu hỏi ghi 4 cụm và 1 lượt gọi (${q})`);
  await ask().getByRole("button", { name: "Gửi" }).click();

  // 2. Four items; "HP" not ticked and "AI không chắc".
  await d.locator(".ai-item").nth(3).waitFor();
  ok((await d.locator(".ai-item").count()) === 4, "bốn mục đề xuất");
  ok(JSON.stringify(await pendingPhrases(d)) === JSON.stringify(["Arthur", "HP", "Merlin", LINE].sort()), "bốn mục là Arthur, Merlin, HP và dòng lặp");
  ok(!(await item(d, "HP").getByRole("checkbox").isChecked()), "'HP' không được chọn sẵn");
  ok((await item(d, "HP").textContent()).includes("AI không chắc"), "'HP' ghi 'AI không chắc'");
  ok(await item(d, "Arthur").getByRole("checkbox").isChecked(), "'Arthur' được chọn sẵn");
  ok((await d.getByRole("tab", { name: /AI đề xuất/ }).textContent()).includes("4"), "tab ghi số 4");
  await shot(d, "proposals-default");
  ok((await overflow(d)) <= 0, "hộp thoại không tràn ngang ở cỡ mặc định");
  const win = await h.app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    const size = w.getSize(), min = w.getMinimumSize();
    w.setSize(Math.max(min[0], 1), Math.max(min[1], 1));
    return { size, min };
  });
  await new Promise((r) => setTimeout(r, 400));
  await shot(d, "proposals-small");
  ok((await overflow(d)) <= 0, `hộp thoại không tràn ngang ở cỡ nhỏ nhất (${win.min.join("×")})`);
  await h.app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setSize(s[0], s[1]), win.size);

  // 3. "Arthur" -> "Ác-thơ", "Merlin" unticked, "Thêm 2 quy tắc". "Merlin" and "HP" stay.
  await item(d, "Arthur").getByLabel("Chữ thay cho “Arthur”").fill("Ác-thơ");
  await item(d, "Merlin").getByRole("checkbox").uncheck();
  await d.getByRole("button", { name: "Thêm 2 quy tắc" }).click();
  await toast("Đã thêm 2 quy tắc.");
  await item(d, "Arthur").waitFor({ state: "detached" });
  ok(JSON.stringify(await pendingPhrases(d)) === JSON.stringify(["HP", "Merlin"]), "sau khi thêm còn 'Merlin' và 'HP'");

  // 4. Tab "Quy tắc": both rules under "Riêng truyện này".
  await d.getByRole("tab", { name: /Quy tắc/ }).click();
  const own = d.locator("section", { has: page.getByRole("heading", { name: "Riêng truyện này" }) });
  await own.locator("li", { hasText: "Ác-thơ" }).waitFor();
  const ownText = await own.textContent();
  ok(ownText.includes("Arthur") && ownText.includes("Ác-thơ") && ownText.includes(LINE), "tab 'Quy tắc' có hai quy tắc ở 'Riêng truyện này'");
  await closeClean(d);

  // 5. Audio of chapter 1: the .srt reads "Ác-thơ", keeps "Merlin", has no repeated line.
  await h.tools.createJob(h.lib, { story: A, chapters: [ids[0]] }, h.env);
  const srt = () => {
    const out = join(h.lib, A, "out");
    try {
      const f = readdirSync(out).filter((n) => n.endsWith(".srt") && !n.includes(".part")).sort()[0];
      return f ? readFileSync(join(out, f), "utf8") : "";
    } catch (e) { if (e.code === "ENOENT") return ""; throw e; }
  };
  const t0 = Date.now();
  while (!srt()) {
    if (Date.now() - t0 > 60_000) throw new Error("chương 1 chưa có .srt");
    await new Promise((r) => setTimeout(r, 250));
  }
  const s = srt();
  ok(s.includes("Ác-thơ") && !s.includes("Arthur"), ".srt có 'Ác-thơ', không còn 'Arthur'");
  ok(s.includes("Merlin"), ".srt còn 'Merlin'");
  ok(!s.includes("Mời bạn ghé đọc"), ".srt không có 'Mời bạn ghé đọc'");

  // 6. Reopened: "Merlin" and "HP" wait. A second run finds nothing new to send.
  d = await openClean("Truyện thử");
  await item(d, "HP").waitFor();
  ok(JSON.stringify(await pendingPhrases(d)) === JSON.stringify(["HP", "Merlin"]), "mở lại: 'Merlin' và 'HP' còn chờ");
  await d.getByRole("button", { name: "Tìm đề xuất" }).click();
  await toast("Không tìm thấy cụm nào cần xét.");
  ok((await ask().count()) === 0, "tìm lần hai: 'Không tìm thấy cụm nào cần xét.', không hỏi gửi");

  // 7. Skip "HP": it leaves the list and is not asked about again.
  await item(d, "Merlin").getByRole("checkbox").uncheck();
  await item(d, "HP").getByRole("checkbox").check();
  await d.getByRole("button", { name: "Bỏ qua mục đã chọn" }).click();
  await item(d, "HP").waitFor({ state: "detached" });
  ok(JSON.stringify(await pendingPhrases(d)) === JSON.stringify(["Merlin"]), "bỏ qua 'HP': chỉ còn 'Merlin'");
  const empties = () => page.locator(".toasts .toast", { hasText: "Không tìm thấy cụm nào cần xét." }).count();
  const shown = await empties();
  await d.getByRole("button", { name: "Tìm đề xuất" }).click();
  await page.waitForFunction(([sel, n]) => [...document.querySelectorAll(sel)].filter((t) => t.textContent.includes("Không tìm thấy cụm nào cần xét.")).length > n, [".toasts .toast", shown]);
  ok((await ask().count()) === 0 && (await item(d, "HP").count()) === 0, "tìm tiếp: 'HP' không được hỏi lại");
  await closeClean(d);

  // 8. Two calls; "Huỷ" while the first one is answering keeps its answers, and the next run sends only the rest.
  await h.tools.addStory(h.lib, { name: "Truyện nhiều cụm" }, h.env);
  const C = "truyen-nhieu-cum";
  const fc = join(h.dir, "c1.txt");
  writeFileSync(fc, ["Chương 1: Thử", ...WORDS.map((w) => `Hắn nhắc tới ${w} một lần.`)].join("\n\n") + "\n", "utf8");
  const idC = (await h.tools.addChapter(h.lib, C, fc, h.env)).id;
  const beforeC = readFileSync(txt(C, idC));
  // The first proposeNext answers only once the test lets it go, so "Huỷ" is clicked while it runs.
  await h.app.evaluate(({ ipcMain }) => {
    globalThis.__proposeCalls = 0;
    globalThis.__hold = null;
    for (const [ch, fn] of ipcMain._invokeHandlers) ipcMain._invokeHandlers.set(ch, async (e, ...a) => {
      if (a[0] !== "proposeNext") return fn(e, ...a);
      globalThis.__proposeCalls++;
      const r = await fn(e, ...a);
      if (globalThis.__proposeCalls === 1) await new Promise((go) => (globalThis.__hold = go));
      return r;
    });
  });
  d = await openClean("Truyện nhiều cụm");
  await d.getByRole("button", { name: "Tìm đề xuất" }).click();
  await ask().waitFor();
  const q2 = await ask().textContent();
  ok(q2.includes("Gửi 61 cụm") && q2.includes("2 lượt gọi"), `61 cụm: câu hỏi ghi 2 lượt gọi (${q2})`);
  await ask().getByRole("button", { name: "Gửi" }).click();
  await d.getByText("Đang hỏi AI, lượt 1/2…").waitFor();
  await h.app.evaluate(() => new Promise((r) => { const t = setInterval(() => globalThis.__hold && (clearInterval(t), r()), 50); }));
  await d.getByRole("button", { name: "Huỷ" }).click();
  await d.getByText("Đang huỷ…").waitFor();
  await h.app.evaluate(() => globalThis.__hold());
  await d.getByRole("button", { name: "Tìm đề xuất" }).waitFor();
  await d.locator(".ai-item").nth(59).waitFor();
  ok((await d.locator(".ai-item").count()) === 60, "huỷ sau lượt 1/2: 60 mục của lượt 1 còn");
  ok((await h.app.evaluate(() => globalThis.__proposeCalls)) === 1, "huỷ: lượt 2 không được gọi");
  await d.getByRole("button", { name: "Tìm đề xuất" }).click();
  await ask().waitFor();
  const q3 = await ask().textContent();
  ok(q3.includes("Gửi 1 cụm") && q3.includes("1 lượt gọi"), `tìm lại: chỉ gửi cụm chưa xét (${q3})`);
  await ask().getByRole("button", { name: "Gửi" }).click();
  await d.locator(".ai-item").nth(60).waitFor();
  ok((await d.locator(".ai-item").count()) === 61, "đủ 61 mục sau lần tìm thứ hai");
  await closeClean(d);

  // 9. The text files are byte for byte the same, and no console error.
  ok(ids.every((id, i) => readFileSync(txt(A, id)).equals(before[i])) && readFileSync(txt(C, idC)).equals(beforeC), "file trong text/ không đổi byte nào");
  ok(errors.length === 0, `không có lỗi console (${errors.slice(0, 2).join("; ")})`);
};
flow.opts = { withChapter: false };
await run("proposals", flow);
