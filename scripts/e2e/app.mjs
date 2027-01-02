// End-to-end: opens the built Electron app (fake TTS provider), adds a story in the UI, adds a chapter through
// lib-tools (outside the app) while the app is open (the app must notice it), and waits until the chapter shows "có audio".
// Needs the Electron binary and a display (xvfb-run on Linux). Run after `npm run build:app` and `npm run build:e2e-tools`.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { _electron as electron } from "playwright-core";
import { outRoot, libToolsFile } from "../paths.mjs";

const dir = mkdtempSync(join(tmpdir(), "n2a-e2e-"));
const cfg = join(dir, "cfg");
const lib = join(dir, "lib");
const env = { ...process.env, N2A_CONFIG_DIR: cfg, N2A_PROVIDER: "fake" };
delete env.N2A_LIBRARY;
const t = await import(pathToFileURL(resolve(libToolsFile)).href);

let app;
try {
  await t.initLibrary(lib, env);
  app = await electron.launch({
    args: [
      ...(process.platform === "linux" ? ["--no-sandbox"] : []),
      `--user-data-dir=${join(dir, "userdata")}`, // không dùng chung userData và khoá single-instance giữa các lần chạy
      resolve(outRoot, "app", "main", "index.js"),
    ],
    env,
  });
  const page = await app.firstWindow();
  page.on("pageerror", (e) => console.error(`[pageerror] ${e.message}`));
  await page.getByRole("button", { name: "Truyện", exact: true }).click();
  await page.getByLabel("Tên truyện").fill("Truyện thử");
  await page.getByRole("dialog").getByRole("button", { name: "Thêm truyện", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Tiếp tục" }).click(); // "tự tạo ảnh tên truyện"
  await page.getByRole("heading", { name: "Truyện thử" }).waitFor();

  // Chapters added from a terminal while the app is open show up on their own.
  const nums = [1, 2, 3, 10, 11, 99];
  const longTitle = "Một tiêu đề rất dài ".repeat(12).trim(); // thử tràn chữ (Review Focus 1)
  const titleOf = (n) => (n === 99 ? `Chương 99: ${longTitle}` : `Chương ${n}: Tên`);
  for (const n of nums) {
    writeFileSync(join(dir, `${n}.txt`), `${titleOf(n)}\n\nĐây là chương số ${n}. Trời hôm nay rất đẹp.\n`, "utf8");
  }
  for (const n of nums) await t.addChapter(lib, "truyen-thu", join(dir, `${n}.txt`), env);
  await page.getByText("Chương 11: Tên").waitFor({ timeout: 15_000 });
  const titles = await page.locator(".chapters .title").allTextContents();
  const want = nums.map(titleOf);
  // Tiêu đề quá dài bị core cắt bớt: chỉ so phần đầu của chương 99.
  const norm = (ts) => ts.map((t) => (t.startsWith("Chương 99:") ? "Chương 99: Một tiêu đề" : t));
  if (JSON.stringify(norm(titles)) !== JSON.stringify(norm(want))) throw new Error(`thứ tự chương sai: ${titles.join(" | ")}`);

  // The auto job runs: every chapter ends up with an audio file.
  await page.waitForFunction(() => document.querySelectorAll(".chapters .state.co-audio").length === 6, null, { timeout: 120_000 });

  // No in-app player any more: the story screen offers its audio folder instead (spec 2026-12-01-bo-trinh-phat).
  await page.getByRole("button", { name: "Mở thư mục audio" }).waitFor();
  if (await page.evaluate(() => document.querySelector("video") !== null)) throw new Error("vẫn còn thẻ <video> của trình phát");

  // Font đóng gói, không rơi về font hệ thống (offline).
  if (!(await page.evaluate(() => document.fonts.check('600 14px "Be Vietnam Pro"')))) throw new Error("thiếu font Be Vietnam Pro");
  // Nút chỉ có icon phải có tên.
  const unnamed = await page.evaluate(() => [...document.querySelectorAll("button")].filter((b) => !b.textContent.trim() && !b.getAttribute("aria-label")).length);
  if (unnamed) throw new Error(`${unnamed} nút không có chữ và không có aria-label`);
  // Cửa sổ tối thiểu: không cuộn ngang ở Truyện, Thư viện, Job.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(960, 600));
  // The resize reaches the page a moment later: without this wait goTo may pick a menu item that is about to hide.
  await page.getByRole("button", { name: /^Hiện menu/ }).waitFor();
  const noHScroll = async (where) => {
    const over = await page.evaluate(() => {
      const c = document.querySelector(".content");
      return Math.max(c.scrollWidth - c.clientWidth, document.documentElement.scrollWidth - document.documentElement.clientWidth);
    });
    if (over > 1) throw new Error(`${where}: cuộn ngang ${over}px ở 960×600`);
  };
  await noHScroll("Truyện");
  // the sidebar: Settings has a second navigation (its table of contents)
  const nav = page.getByRole("navigation", { name: "Điều hướng" });
  // At 960 wide the menu is hidden: "Hiện menu" first, then the item (choosing one closes the menu again).
  const goTo = async (name) => {
    const item = nav.getByRole("button", { name });
    const show = page.getByRole("button", { name: /^Hiện menu/ });
    await item.or(show).first().waitFor();
    if (!(await item.isVisible())) await show.click();
    await item.click();
  };
  const providerTab = async (name) => {
    await page.getByRole("tab", { name: new RegExp(`^${name.replace(/[()]/g, "\\$&")}`) }).click();
  };
  await goTo(/^Thư viện/);
  await page.getByRole("heading", { name: "Thư viện" }).waitFor();
  await noHScroll("Thư viện");
  await goTo(/^Job/);
  await page.getByRole("heading", { name: "Job", exact: true }).waitFor();
  await noHScroll("Job");

  // ---- Bàn phím, hộp thoại, chữ dài (Review Focus 1, 3, 4). Mỗi mục chạy riêng để một lỗi không che các lỗi khác. ----
  const failures = [];
  const check = async (name, fn) => {
    if (process.env.E2E_ONLY && !new RegExp(process.env.E2E_ONLY).test(name)) return; // chỉ để dò lỗi: E2E_ONLY="provider TTS"
    try {
      await fn();
    } catch (e) {
      if (process.env.E2E_SHOT) await page.screenshot({ path: `${process.env.E2E_SHOT}-${failures.length}.png` }).catch(() => {});
      const open = await page.getByRole("dialog").evaluateAll((els) => els.map((x) => x.getAttribute("aria-label"))).catch(() => []);
      failures.push(`${name}: ${String(e.message ?? e).split("\n")[0]}${open.length ? ` [hộp đang mở: ${open.join(", ")}]` : ""} (${(String(e.stack).match(/app\.mjs:\d+/) ?? ["?"])[0]})`);
    } finally {
      // Dọn: đóng mọi hộp thoại còn mở bằng cách bấm nền (không phụ thuộc phím Esc đang được kiểm tra).
      for (let i = 0; i < 3 && (await page.getByRole("dialog").count()) > 0; i++) {
        if ((await page.locator(".backdrop").count()) > 0) await page.mouse.click(2, 2);
        else await page.keyboard.press("Escape");
      }
    }
  };
  const openStory = async () => {
    await goTo(/^Thư viện/);
    await page.locator(".story-card").first().click();
    await page.getByRole("heading", { name: "Truyện thử" }).waitFor();
  };
  // Không nút nào bị đẩy ra ngoài cửa sổ theo chiều ngang.
  const buttonsInside = async (where) => {
    const out = await page.evaluate(() =>
      [...document.querySelectorAll("button")]
        .filter((b) => b.getClientRects().length > 0)
        .filter((b) => { const r = b.getBoundingClientRect(); return r.right > window.innerWidth + 1 || r.left < -1; })
        .map((b) => b.getAttribute("aria-label") || b.textContent.trim().slice(0, 30)),
    );
    if (out.length) throw new Error(`${where}: nút nằm ngoài cửa sổ: ${out.join(", ")}`);
  };

  await check("Esc chỉ đóng hộp thoại trên cùng", async () => {
    await goTo(/^Thư viện/);
    await page.getByRole("button", { name: "Truyện", exact: true }).click();
    const add = page.getByRole("dialog", { name: "Thêm truyện" });
    await add.getByLabel("Tên truyện").fill("Truyện Esc");
    await add.getByRole("button", { name: "Thêm truyện", exact: true }).click();
    const ask = page.getByRole("dialog", { name: "Xác nhận" });
    await ask.waitFor();
    await page.keyboard.press("Escape");
    await ask.waitFor({ state: "detached" });
    if ((await add.count()) !== 1 || (await add.getByLabel("Tên truyện").inputValue()) !== "Truyện Esc") throw new Error("Esc ở hộp xác nhận đã đóng cả hộp Thêm truyện, mất chữ đã nhập");
    await page.keyboard.press("Escape");
    // đã gõ tên truyện: Esc hỏi trước khi bỏ (UX-17)
    await ask.getByRole("button", { name: "Bỏ thay đổi" }).click();
    await add.waitFor({ state: "detached" });
  });

  await check("Hộp thoại nhận và giữ tiêu điểm bàn phím", async () => {
    await openStory();
    await page.getByRole("button", { name: "Sửa truyện" }).click();
    const dlg = page.getByRole("dialog", { name: "Sửa truyện" });
    await dlg.waitFor();
    const inDialog = () => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));
    if (!(await inDialog())) throw new Error("mở hộp thoại nhưng tiêu điểm vẫn ở phía sau");
    for (const key of ["Tab", "Shift+Tab"]) {
      for (let i = 1; i <= 12; i++) {
        await page.keyboard.press(key);
        if (!(await inDialog())) throw new Error(`${key} lần ${i} đưa tiêu điểm ra ngoài hộp thoại`);
      }
    }
    await page.keyboard.press("Escape");
    await dlg.waitFor({ state: "detached" });
    // ngăn chương: nhận tiêu điểm khi mở, trả về nút đã mở nó khi đóng
    await page.locator(".chapters .title").first().click();
    const drawer = page.getByRole("dialog", { name: "Chương 1" });
    await drawer.waitFor();
    if (!(await inDialog())) throw new Error("mở ngăn chương nhưng tiêu điểm vẫn ở phía sau");
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "detached" });
    if (!(await page.evaluate(() => document.activeElement?.classList.contains("title")))) throw new Error("đóng ngăn nhưng tiêu điểm không về nút đã mở nó");
  });

  await check("Ngăn chương phát và tua audio qua n2a-audio:", async () => {
    await openStory();
    await page.locator(".chapters .title").first().click();
    const drawer = page.getByRole("dialog", { name: "Chương 1" });
    await drawer.locator("audio").waitFor({ timeout: 10_000 });
    const src = await drawer.locator("audio").getAttribute("src");
    if (!src.startsWith("n2a-audio://chapter/")) throw new Error(`src audio: ${src}`);
    await page.waitForFunction(() => document.querySelector("audio").readyState > 0, null, { timeout: 3000 });
    const seek = await page.evaluate(async () => {
      const a = document.querySelector("audio");
      const want = a.duration / 2;
      await new Promise((done) => { a.addEventListener("seeked", done, { once: true }); a.currentTime = want; });
      return { want, at: a.currentTime, seekable: a.seekable.length ? a.seekable.end(0) : 0, duration: a.duration };
    });
    if (Math.abs(seek.at - seek.want) > 0.3 || seek.seekable < seek.want) throw new Error(`không tua được: ${JSON.stringify(seek)}`);
    await page.keyboard.press("Escape");
  });

  await check("Menu tiếng Việt và cửa sổ không điều hướng ra ngoài (UX-17)", async () => {
    const labels = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map((i) => i.label));
    if (JSON.stringify(labels) !== JSON.stringify(["Tệp", "Chỉnh sửa", "Xem", "Cửa sổ", "Trợ giúp"])) throw new Error(`menu: ${labels.join(", ")}`);
    const url = page.url();
    // will-navigate: a real `location.href` leaves Playwright waiting for a navigation that never happens, so ask the handler.
    const blocked = await app.evaluate(({ BrowserWindow }, target) => {
      const wc = BrowserWindow.getAllWindows()[0].webContents;
      const ev = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
      wc.emit("will-navigate", ev, target);
      return ev.defaultPrevented;
    }, "file:///etc/hosts");
    if (!blocked) throw new Error("will-navigate tới file:///etc/hosts không bị chặn");
    if (page.url() !== url || (await page.locator(".app").count()) === 0) throw new Error(`cửa sổ đã điều hướng tới ${page.url()}`);
    await page.evaluate(() => { window.open("https://example.com"); });
    await page.waitForTimeout(500);
    if (app.windows().length !== 1) throw new Error(`window.open tạo thêm ${app.windows().length - 1} cửa sổ`);
    // thả một file lên chỗ ngoài ô nhận file: không điều hướng
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(["x"], "x.txt", { type: "text/plain" }));
      document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    });
    await page.waitForTimeout(300);
    if (page.url() !== url) throw new Error("thả file ra ngoài ô nhận làm cửa sổ điều hướng");
  });

  await check("Mở app lần hai: tiến trình mới thoát ngay, vẫn một cửa sổ", async () => {
    const exe = await app.evaluate(({ app: a }) => a.getPath("exe"));
    const r = spawnSync(exe, [...(process.platform === "linux" ? ["--no-sandbox"] : []), `--user-data-dir=${join(dir, "userdata")}`, resolve(outRoot, "app", "main", "index.js")], { env, timeout: 30_000 });
    if (r.error || r.status === null) throw new Error(`lần mở hai không thoát: ${r.error?.message ?? r.signal}`);
    if (app.windows().length !== 1) throw new Error(`có ${app.windows().length} cửa sổ`);
  });

  await check("Toast có tên file rất dài không tràn khỏi cửa sổ", async () => {
    const bad = join(dir, `${"x".repeat(150)}.txt`);
    writeFileSync(bad, "...\n", "utf8"); // không có gì để đọc: bị từ chối, app báo bằng toast
    await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); }, bad);
    await openStory();
    await page.getByRole("button", { name: "Thêm lựa chọn" }).click();
    await page.getByRole("button", { name: "Thêm chương .txt" }).click();
    const toast = page.locator(".toast.error").first();
    await toast.waitFor();
    const box = await toast.boundingBox();
    const vw = await page.evaluate(() => window.innerWidth);
    if (box.width > 430 || box.x + box.width > vw) throw new Error(`toast rộng ${Math.round(box.width)}px, mép phải ${Math.round(box.x + box.width)}px (cửa sổ rộng ${vw}px)`);
  });

  await check("Lỗi dài của job vẫn đọc được và không đẩy nút ra ngoài ở 960×600", async () => {
    const longError = "Không gửi được tới dịch vụ đọc: request to https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1 failed, reason: connect ETIMEDOUT 20.43.161.105:443";
    const db = new DatabaseSync(join(lib, "library.db"));
    try {
      db.exec("PRAGMA busy_timeout = 5000");
      db.prepare("UPDATE job_items SET status = 'loi', error = ? WHERE id = (SELECT MIN(id) FROM job_items)").run(longError);
    } finally {
      db.close();
    }
    await goTo(/^Job/);
    await page.locator(".job-item").first().click();
    const note = page.locator(".job-item-note", { hasText: "Không gửi được" }).first();
    await note.waitFor({ timeout: 15_000 });
    const box = await note.boundingBox();
    if (box.width < 250 || box.height > 120) throw new Error(`ô lỗi rộng ${Math.round(box.width)}px, cao ${Math.round(box.height)}px`);
    await noHScroll("Job (có lỗi dài)");
    await buttonsInside("Job (có lỗi dài)");
    await openStory();
    await page.locator(".chapter-meta .jobstate").first().waitFor({ timeout: 15_000 });
    await noHScroll("Truyện (có lỗi job dài)");
    await buttonsInside("Truyện (có lỗi job dài)");
  });

  await check("Màn Job: tên truyện, lọc job, phân trang chương của job", async () => {
    const db = new DatabaseSync(join(lib, "library.db"));
    try {
      db.exec("PRAGMA busy_timeout = 5000");
      db.prepare("UPDATE jobs SET status = 'xong-co-loi' WHERE id = (SELECT job_id FROM job_items WHERE status = 'loi' LIMIT 1)").run();
    } finally {
      db.close();
    }
    await goTo(/^Job/);
    const tab = (name) => page.getByRole("tab", { name: new RegExp(`^${name}`) });
    await tab("Đang hoạt động").waitFor();
    await tab("Tất cả").first().click();
    await page.locator(".job-item", { hasText: "Truyện thử" }).first().waitFor({ timeout: 10_000 });
    await tab("Xong").click();
    await page.getByText("Không có job nào trong mục này.").waitFor({ timeout: 10_000 });
    await tab("Có lỗi").click();
    await page.waitForFunction(() => document.querySelectorAll(".job-item").length === 1, null, { timeout: 10_000 });
    await page.locator(".job-item").first().click();
    await page.getByText("Hiển thị 1–").waitFor();
    await noHScroll("Job (chi tiết)");
    await buttonsInside("Job (chi tiết)");
  });

  // Thả file vào popup sửa truyện không được thêm chương (SD-01): chỗ trống của popup, và ảnh thả vào ô ảnh.
  await check("Sửa truyện: thả file vào popup không thêm chương và không báo gì", async () => {
    await openStory();
    const count = () => page.locator(".chapters .title").count();
    const before = await count();
    await page.getByRole("button", { name: "Sửa truyện" }).click();
    const edit = page.getByRole("dialog", { name: "Sửa truyện" });
    await edit.waitFor();
    const drop = (selector, name, type) =>
      page.evaluate(([sel, n, ty]) => {
        const dt = new DataTransfer();
        dt.items.add(new File(["x"], n, { type: ty }));
        document.querySelector(sel).dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
      }, [selector, name, type]);
    // chờ toast của các kiểm tra trước tự tắt (không xoá nút DOM mà React đang giữ)
    await page.waitForFunction(() => document.querySelectorAll(".toast").length === 0, null, { timeout: 20_000 });
    await drop('[role="dialog"] h2', "x.txt", "text/plain");
    await drop('[role="dialog"] h2', "x.png", "image/png");
    await page.waitForTimeout(500);
    const toasts = await page.locator(".toast").allTextContents();
    if (toasts.length > 0) throw new Error(`thả file vào popup vẫn sinh thông báo: ${toasts.join(" | ")}`);
    await edit.getByRole("button", { name: "Huỷ" }).click();
    await edit.waitFor({ state: "detached" });
    if ((await count()) !== before) throw new Error("thả file vào popup đã thêm chương");
  });

  // Ảnh bìa AI (spec 2026-12-03-anh-bia-ai): N2A_PROVIDER=fake cũng đóng vai provider văn bản và ảnh.
  await check("Sửa truyện: tóm tắt, tạo ảnh bìa bằng AI, chọn ảnh, lưu", async () => {
    await openStory();
    const thumb = page.locator(".story-head-thumb img");
    await thumb.waitFor();
    const before = await thumb.getAttribute("src");
    await page.getByRole("button", { name: "Sửa truyện" }).click();
    const edit = page.getByRole("dialog", { name: "Sửa truyện" });
    await edit.getByRole("button", { name: "Tóm tắt từ các chương" }).click();
    await page.waitForFunction(() => document.querySelector('[role="dialog"] textarea')?.value === "Mô tả giả của truyện.", null, { timeout: 15_000 });
    await edit.getByRole("button", { name: "Tạo bằng AI" }).click();
    const cover = page.getByRole("dialog", { name: "Tạo ảnh bìa" });
    await cover.getByLabel("Phong cách").fill("tranh thuỷ mặc");
    await cover.getByRole("button", { name: "Tạo ảnh" }).click();
    await cover.getByRole("button", { name: "Ảnh 1" }).click();
    await cover.getByRole("button", { name: "Dùng ảnh đã chọn" }).click();
    await cover.waitFor({ state: "detached" });
    await edit.getByRole("img", { name: "Thumbnail", exact: true }).waitFor(); // ảnh xem trước của ô Thumbnail (StoryDialog.tsx)
    await edit.getByRole("button", { name: "Lưu", exact: true }).click();
    // Audio của chương không phụ thuộc ảnh bìa hay nền: không có gì bị đánh dấu cũ, nên không có popup xác nhận.
    await edit.waitFor({ state: "detached" });
    await page.waitForFunction((b) => document.querySelector(".story-head-thumb img")?.getAttribute("src") !== b, before, { timeout: 15_000 });
    // ảnh tạm được dọn (việc xoá chạy sau khi đóng hộp thoại)
    const tmp = join(lib, ".cover-tmp");
    for (let i = 0; i < 50 && existsSync(tmp) && readdirSync(tmp).length > 0; i++) await page.waitForTimeout(100);
    if (existsSync(tmp) && readdirSync(tmp).length > 0) throw new Error(`.cover-tmp còn file: ${readdirSync(tmp).join(", ")}`);
    const desc = (await t.showStory(lib, "truyen-thu", env)).description;
    if (desc !== "Mô tả giả của truyện.") throw new Error(`mô tả chưa được lưu: ${desc}`);
    // Đổi ảnh bìa không làm chương nào lệch (giai đoạn 5: không còn lý do lệch "nen").
    const st = await t.status(lib, "truyen-thu", env);
    const lech = st.stories[0].chapters.filter((c) => c.reasons.length > 0);
    if (lech.length > 0) throw new Error(`đổi ảnh bìa làm chương lệch: ${JSON.stringify(lech.map((c) => c.reasons))}`);
  });

  // Hỏi khi đóng (UX-17): ngăn chương
  await check("Sửa chương: Esc hỏi khi đã gõ, không hỏi khi chưa gõ", async () => {
    await openStory();
    await page.locator(".chapters .title").first().click();
    const dlg = page.getByRole("dialog", { name: "Chương 1" });
    await dlg.getByRole("tab", { name: "Sửa" }).click();
    await page.keyboard.press("Escape"); // chưa gõ gì: đóng ngay
    await dlg.waitFor({ state: "detached" });
    await page.locator(".chapters .title").first().click();
    await dlg.getByRole("tab", { name: "Sửa" }).click();
    await dlg.getByLabel("Nội dung").press("End");
    await dlg.getByLabel("Nội dung").pressSequentially(" thêm chữ");
    await page.keyboard.press("Escape");
    const ask = page.getByRole("dialog", { name: "Xác nhận" });
    await ask.getByRole("button", { name: "Bỏ thay đổi" }).waitFor();
    await ask.getByRole("button", { name: "Huỷ" }).click();
    if (!(await dlg.getByLabel("Nội dung").inputValue()).includes(" thêm chữ")) throw new Error("Huỷ ở hộp xác nhận làm mất chữ đã gõ");
    await page.keyboard.press("Escape");
    await ask.getByRole("button", { name: "Bỏ thay đổi" }).click();
    await dlg.waitFor({ state: "detached" });
  });

  // Ảnh chọn không dùng được và nút Bỏ ảnh đã chọn (SD-08, SD-09)
  await check("Sửa truyện: ảnh hỏng báo lỗi dưới ô, Bỏ ảnh đã chọn đưa ô về chưa chọn, Lưu hai lần chỉ một lần", async () => {
    const fake = join(dir, "x.png");
    writeFileSync(fake, "đây là chữ, không phải ảnh", "utf8");
    await openStory();
    await page.getByRole("button", { name: "Sửa truyện" }).click();
    const edit = page.getByRole("dialog", { name: "Sửa truyện" });
    await edit.waitFor();
    await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); }, fake);
    await edit.getByRole("button", { name: "Chọn ảnh…" }).first().click();
    await edit.getByText(/không phải ảnh/).waitFor({ timeout: 10_000 });
    if ((await edit.getByRole("img", { name: "Thumbnail", exact: true }).count()) !== 0) throw new Error("vẫn có ảnh xem trước cho file không phải ảnh");
    await edit.getByRole("button", { name: "Bỏ ảnh đã chọn" }).first().click();
    await edit.getByText(/chưa chọn/).first().waitFor();
    if ((await edit.getByRole("button", { name: "Bỏ ảnh đã chọn" }).count()) !== 0) throw new Error("nút Bỏ ảnh đã chọn còn hiện khi chưa chọn gì");
    // bấm Lưu hai lần liên tiếp: chỉ một lần gửi
    await edit.getByLabel("Mô tả").fill("Mô tả để thử lưu hai lần.");
    const savedBefore = await page.getByText("Đã lưu truyện.").count(); // không tự xoá toast: React giữ các nút đó
    await edit.getByRole("button", { name: "Lưu", exact: true }).dblclick();
    await page.waitForFunction((n) => [...document.querySelectorAll(".toast")].filter((t) => t.textContent.includes("Đã lưu truyện.")).length > n, savedBefore);
    await edit.waitFor({ state: "detached" });
    await page.waitForTimeout(500);
    const n = (await page.getByText("Đã lưu truyện.").count()) - savedBefore;
    if (n !== 1) throw new Error(`thấy ${n} thông báo đã lưu mới`);
  });

  // Bấm đôi "Nhập cài đặt" chỉ mở một hộp thoại gốc (IE-04)
  await check("Cài đặt: bấm đôi Nhập cài đặt chỉ mở một hộp thoại chọn file", async () => {
    await goTo(/^Cài đặt/);
    await page.getByRole("button", { name: "Nhập cài đặt..." }).waitFor();
    await app.evaluate(({ dialog }) => {
      globalThis.__pickCalls = 0;
      dialog.showOpenDialog = async () => {
        globalThis.__pickCalls++;
        await new Promise((r) => setTimeout(r, 400));
        return { canceled: true, filePaths: [] };
      };
    });
    await page.getByRole("button", { name: "Nhập cài đặt..." }).dblclick();
    await page.waitForTimeout(1200);
    const calls = await app.evaluate(() => globalThis.__pickCalls);
    if (calls !== 1) throw new Error(`hộp thoại gốc được gọi ${calls} lần`);
  });

  // Provider custom (spec 2026-12-03-provider-custom). N2A_PROVIDER=fake đọc thay gateway, nhưng danh sách giọng vẫn là
  // giọng đã nhập (alloy, nova). Để cuối: kiểm tra này đổi giọng mặc định của thư viện.
  await check("Cài đặt: thêm provider TTS custom, kiểm tra, nghe thử và đặt làm giọng mặc định", async () => {
    // Thông báo lỗi của các kiểm tra trước còn treo (9 giây): chờ chúng tắt để chỉ thấy lỗi mới, nếu có.
    await page.waitForFunction(() => document.querySelectorAll(".toast.error").length === 0, null, { timeout: 20_000 });
    await goTo(/^Cài đặt/);
    const toc = page.getByRole("navigation", { name: "Mục cài đặt" });
    await toc.waitFor();
    const items = await toc.getByRole("button").allInnerTexts();
    if (items.length !== 10) throw new Error(`mục lục có ${items.length} mục: ${items.join(", ")}`);
    await toc.getByRole("button", { name: "Provider" }).click();
    await buttonsInside("Cài đặt");
    const edge = page.locator('[data-provider="edge"]');
    await edge.waitFor({ timeout: 10_000 }).catch(() => {}); // the rows load after the heading
    if ((await edge.count()) !== 1) throw new Error("không thấy hàng Edge");
    if ((await edge.getByRole("button", { name: /Xóa/ }).count()) !== 0) throw new Error("hàng Edge có nút Xóa");
    if (!(await edge.getByText("Sẵn sàng").count())) throw new Error("Edge không báo Sẵn sàng");

    const rowsBefore = await page.locator("[data-provider]").count();
    await page.getByRole("button", { name: "Thêm provider TTS" }).click();
    const dlg = page.getByRole("dialog", { name: "Thêm provider TTS" });
    await dlg.waitFor();
    await dlg.getByLabel("Tên", { exact: true }).fill("Gateway local");
    await dlg.getByLabel("Base URL").fill("http://localhost:20128/v1");
    await dlg.getByLabel("Giọng", { exact: true }).fill("alloy, nova");
    await dlg.getByLabel("Tham số thêm (JSON)").fill('{"voice":"x"');
    await dlg.getByText(/^JSON không hợp lệ/).waitFor();
    await dlg.getByLabel("Tham số thêm (JSON)").fill('{"response_format":"mp3"}');
    await dlg.getByRole("button", { name: "Kiểm tra kết nối" }).click();
    await dlg.getByText("Kết nối được · 2 giọng").waitFor();
    await buttonsInside("Hộp provider TTS");
    // Nghe thử trên giá trị đang gõ (chưa lưu): không có thông báo lỗi nào.
    // Tín hiệu dương thay cho chờ 1,5 giây: mẫu thật sự bắt đầu phát (Web Audio, src/renderer/src/sample.ts).
    await page.evaluate(() => {
      window.__sampleStarted = false;
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...a) {
        window.__sampleStarted = true;
        return start.apply(this, a);
      };
    });
    await dlg.getByRole("button", { name: "Nghe thử" }).first().click();
    await page.waitForFunction(() => window.__sampleStarted === true || document.querySelector(".toast.error") !== null, null, { timeout: 10_000 });
    if ((await page.locator(".toast.error").count()) !== 0) throw new Error(`nghe thử báo lỗi: ${await page.locator(".toast.error").first().innerText()}`);

    // Đặt làm mặc định: lưu provider rồi hỏi truyện nào đi theo; bỏ tích thì truyện giữ giọng cũ.
    await dlg.getByRole("radio").first().check();
    // PA-01: bấm rồi huỷ hai lần không được tạo bản trùng của provider mới
    for (let i = 0; i < 2; i++) {
      await dlg.getByRole("button", { name: "Đặt giọng đã chọn làm mặc định" }).click();
      const again = page.getByRole("dialog", { name: "Đổi giọng mặc định" });
      await again.waitFor();
      await again.getByRole("button", { name: "Huỷ" }).click();
      await again.waitFor({ state: "detached" });
    }
    await dlg.getByRole("button", { name: "Đặt giọng đã chọn làm mặc định" }).click();
    const ask = page.getByRole("dialog", { name: "Đổi giọng mặc định" });
    await ask.waitFor();
    await ask.getByText("Truyện thử").waitFor();
    await ask.getByText("Chọn tất cả (1)").waitFor();
    await ask.getByRole("checkbox", { name: /Truyện thử/ }).uncheck();
    await ask.getByRole("button", { name: "Đổi giọng" }).click();
    await ask.waitFor({ state: "detached" });
    await toc.getByRole("button", { name: "Đọc mặc định" }).click();
    await page.getByText("Gateway local · alloy").first().waitFor();
    await toc.getByRole("button", { name: "Provider" }).click();
    const row = page.locator(".provider-row", { hasText: "Gateway local" });
    await row.getByText("Đã cấu hình").waitFor();
    const rowsAfter = await page.locator("[data-provider]").count();
    if (rowsAfter !== rowsBefore + 1) throw new Error(`thêm một provider mà có ${rowsAfter - rowsBefore} hàng mới`);

    await openStory();
    const chip = page.locator(".chip", { hasText: "Edge · vi-VN-HoaiMyNeural" });
    await chip.waitFor();
    if ((await chip.innerText()).includes("(mặc định)")) throw new Error("truyện bỏ tích vẫn ở chế độ mặc định");
  });

  await check("Cài đặt: thêm provider ảnh, tạo ảnh thử rồi lưu", async () => {
    await goTo(/^Cài đặt/);
    await page.getByRole("navigation", { name: "Mục cài đặt" }).getByRole("button", { name: "Provider" }).click();
    await providerTab("Tạo ảnh");
    await page.getByText("Chưa có provider tạo ảnh nào.").waitFor();
    await page.getByRole("button", { name: "Thêm provider ảnh" }).click();
    const dlg = page.getByRole("dialog", { name: "Thêm provider tạo ảnh" });
    await dlg.waitFor();
    await dlg.getByLabel("Tên", { exact: true }).fill("Gemini ảnh");
    await dlg.getByLabel("Base URL").fill("http://localhost:20128/v1");
    await dlg.getByLabel("Model").fill("ag/gemini-3.1-flash-image");
    if ((await dlg.getByLabel("Giọng", { exact: true }).count()) !== 0) throw new Error("hộp provider ảnh có ô Giọng");
    await dlg.getByRole("button", { name: "Tạo ảnh thử" }).click();
    await dlg.getByRole("img", { name: "Ảnh thử" }).waitFor();
    await dlg.getByText(/1×1 · png · /).waitFor();
    await buttonsInside("Hộp provider ảnh");
    await dlg.getByRole("button", { name: "Lưu", exact: true }).click();
    await dlg.waitFor({ state: "detached" });
    await page.locator(".provider-row", { hasText: "Gemini ảnh" }).waitFor();
    // Provider ảnh không bao giờ là giọng đọc.
    await openStory();
    await page.getByRole("button", { name: "Sửa truyện" }).click();
    const story = page.getByRole("dialog", { name: /Sửa truyện/ });
    await story.waitFor();
    await story.locator("optgroup").first().waitFor({ state: "attached" });
    const groups = await story.locator("optgroup").evaluateAll((els) => els.map((e) => e.getAttribute("label")));
    if (groups.includes("Gemini ảnh")) throw new Error("provider ảnh xuất hiện trong danh sách giọng");
    if (!groups.includes("Gateway local")) throw new Error(`không thấy provider TTS custom trong danh sách giọng: ${groups.join(", ")}`);
    await story.getByRole("button", { name: "Huỷ" }).click();
  });

  // Nối ảnh bìa với provider custom (spec 2026-12-03-noi-anh-bia-provider-custom). N2A_PROVIDER=fake: các nút "thử" trả kết
  // quả giả, và ảnh bìa/tóm tắt dùng provider giả của core/ai (đường gọi HTTP thật nằm ở src/core/library/gateway.test.ts).
  await check("Cài đặt: chọn provider ảnh cho ảnh bìa, thêm provider văn bản, rồi tạo ảnh bìa", async () => {
    await goTo(/^Cài đặt/);
    await providerTab("Tạo ảnh");
    const gemini = page.locator(".provider-row", { hasText: "Gemini ảnh" });
    // một provider ảnh duy nhất: tự dùng cho ảnh bìa, không cần bấm
    await gemini.locator(".ai-use", { hasText: "Dùng cho ảnh bìa" }).waitFor();
    await page.getByRole("button", { name: "Thêm provider ảnh" }).click();
    let dlg = page.getByRole("dialog", { name: "Thêm provider tạo ảnh" });
    await dlg.getByLabel("Tên", { exact: true }).fill("Flux local");
    await dlg.getByLabel("Base URL").fill("http://localhost:20128/v1");
    await dlg.getByText(/Ảnh bìa là ảnh ngang 16:9/).waitFor();
    await dlg.getByRole("button", { name: "Kiểm tra kết nối" }).click();
    await dlg.getByText("Kết nối được").waitFor();
    await dlg.getByRole("button", { name: "Lưu", exact: true }).click();
    await dlg.waitFor({ state: "detached" });
    // hai provider, chưa chọn: không ai có sao, nhóm báo cần chọn
    await page.getByText(/Chưa chọn provider dùng cho ảnh bìa/).waitFor();
    const flux = page.locator(".provider-row", { hasText: "Flux local" });
    await flux.getByRole("button", { name: "Dùng cho ảnh bìa" }).click();
    await flux.locator(".ai-use").waitFor();
    if ((await gemini.locator(".ai-use").count()) !== 0) throw new Error("Gemini ảnh vẫn có sao sau khi chọn Flux local");
    const conf = JSON.parse(readFileSync(join(cfg, "config.json"), "utf8"));
    const fluxId = Object.entries(conf.providers).find(([, v]) => v.label === "Flux local")?.[0];
    if (!fluxId || conf.ai?.coverImage !== fluxId) throw new Error(`ai.coverImage chưa trỏ tới Flux local: ${JSON.stringify(conf.ai)}`);

    await providerTab("Văn bản");
    await page.getByRole("button", { name: "Thêm provider văn bản" }).click();
    dlg = page.getByRole("dialog", { name: "Thêm provider văn bản" });
    await dlg.getByLabel("Tên", { exact: true }).fill("Gateway chat");
    await dlg.getByLabel("Base URL").fill("http://localhost:20128/v1");
    await dlg.getByLabel("Model").fill("gpt-x");
    await dlg.getByRole("button", { name: "Hỏi thử" }).click();
    await dlg.getByLabel("Câu trả lời thử").getByText("Câu trả lời giả.").waitFor();
    await buttonsInside("Hộp provider văn bản");
    await dlg.getByRole("button", { name: "Lưu", exact: true }).click();
    await dlg.waitFor({ state: "detached" });
    await page.locator(".provider-row", { hasText: "Gateway chat" }).locator(".ai-use", { hasText: "Dùng cho văn bản" }).waitFor();

    // ảnh bìa và tóm tắt vẫn chạy sau khi đã có provider custom
    await openStory();
    await page.getByRole("button", { name: "Sửa truyện" }).click();
    const edit = page.getByRole("dialog", { name: "Sửa truyện" });
    await edit.getByRole("button", { name: "Tạo bằng AI" }).click();
    const cover = page.getByRole("dialog", { name: "Tạo ảnh bìa" });
    await cover.getByRole("button", { name: "Tạo ảnh" }).click();
    await cover.getByRole("button", { name: "Ảnh 1" }).click();
    await cover.getByRole("button", { name: "Dùng ảnh đã chọn" }).click();
    await cover.waitFor({ state: "detached" });
    await edit.getByRole("img", { name: "Thumbnail", exact: true }).waitFor(); // ảnh xem trước của ô Thumbnail (StoryDialog.tsx)
    await edit.getByRole("button", { name: "Huỷ" }).click();
    // có ảnh AI vừa tạo: hỏi trước khi bỏ
    await page.getByRole("dialog", { name: "Xác nhận" }).getByRole("button", { name: "Bỏ thay đổi" }).click();
    await edit.waitFor({ state: "detached" });
  });

  if (failures.length) throw new Error(`${failures.length} kiểm tra hỏng:\n- ${failures.join("\n- ")}`);
  console.log("app e2e OK");
} catch (e) {
  console.error(`app e2e FAIL: ${e.stack ?? e}`);
  process.exitCode = 1;
} finally {
  await app?.close().catch(() => {});
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
