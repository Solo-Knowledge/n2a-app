// The wide layout: the side menu is max(200px, 15vw), pages use the whole width, the menu hides by choice
// (kept across window sizes and restarts) and pops over the page below 1000px.
import { nav, ok, run } from "../lib/harness.mjs";

const SCREENS = ["Thư viện", "Discover", "Job", "Tài nguyên", "Cài đặt"];

const flow = async (h) => {
  let { page } = h;
  const errors = [];
  const watch = () => page.on("pageerror", (e) => errors.push(String(e)));
  watch();

  // Sets the window's inner width; the virtual display may be smaller than the sizes asked for, so the check below is what counts.
  const setWidth = async (w) => {
    await page.setViewportSize({ width: w, height: 900 });
    let got = await page.evaluate(() => innerWidth);
    if (got !== w) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: w, height: 900, deviceScaleFactor: 1, mobile: false });
      got = await page.evaluate(() => innerWidth);
    }
    if (got !== w) throw new Error(`innerWidth ${got}, không đặt được ${w}`);
    await page.waitForTimeout(150);
  };
  const menuWidth = () => page.evaluate(() => {
    const s = document.querySelector(".sidebar");
    return s && getComputedStyle(s).display !== "none" ? s.getBoundingClientRect().width : 0;
  });
  const toggleBtn = () => page.getByRole("button", { name: /^Hiện menu/ });
  const hideBtn = () => page.getByRole("button", { name: "Ẩn menu" });
  const appClass = () => page.evaluate(() => document.querySelector(".app").className);
  const fill = (name, expect) => async (w) => {
    const m = await menuWidth();
    ok(Math.abs(m - expect) <= 1, `${name}: menu rộng ${m} (cần ${expect}) ở ${w}`);
  };
  const mainFits = async (where, w) => {
    const r = await page.evaluate(() => {
      const c = document.querySelector(".content"), m = document.querySelector("main");
      const side = document.querySelector(".sidebar");
      const menu = side && getComputedStyle(side).display !== "none" && getComputedStyle(side).position !== "fixed" ? side.getBoundingClientRect().width : 0;
      return { main: m.getBoundingClientRect().width, client: c.clientWidth, bar: c.offsetWidth - c.clientWidth, menu, inner: innerWidth, hscroll: Math.max(c.scrollWidth - c.clientWidth, document.documentElement.scrollWidth - document.documentElement.clientWidth) };
    });
    ok(Math.abs(r.main - r.client) <= 1 && Math.abs(r.main - (r.inner - r.menu - r.bar)) <= 1, `${where} @${w}: main ${r.main} = ${r.inner} - menu ${r.menu} - thanh cuộn ${r.bar}`);
    ok(r.hscroll <= 1, `${where} @${w}: không cuộn ngang (${r.hscroll}px)`);
  };
  const openStory = async () => {
    await nav(page, "Thư viện");
    await page.locator(".story-card").first().click();
    await page.locator("main.story").waitFor();
  };
  const goScreen = async (name) => {
    if (name === "Truyện") return openStory();
    await nav(page, name);
    await page.locator("main").first().waitFor();
    await page.waitForTimeout(100);
  };

  // 1. widths of the menu and of the page
  const expected = { 2560: 384, 1920: 288, 1366: 205, 1100: 200 };
  for (const [w, m] of Object.entries(expected)) {
    await setWidth(Number(w));
    await fill("menu", m)(w);
    for (const s of [...SCREENS, "Truyện"]) {
      await goScreen(s);
      await mainFits(s, w);
    }
  }
  await setWidth(960);
  ok((await menuWidth()) === 0, "960: menu không hiện");

  // 2. narrow window: "Hiện menu" on every screen, the menu pops over the page
  for (const s of [...SCREENS, "Truyện"]) {
    await goScreen(s);
    ok((await toggleBtn().count()) === 1, `960: ${s} có nút "Hiện menu"`);
    await mainFits(s, 960);
  }
  const before = await page.locator("main").first().evaluate((m) => m.getBoundingClientRect().width);
  await toggleBtn().click();
  await page.locator(".app.menu-over").waitFor();
  const after = await page.locator("main").first().evaluate((m) => m.getBoundingClientRect().width);
  ok(before === after, `960: menu phủ lên, main không đổi (${before} -> ${after})`);
  ok(Math.abs((await menuWidth()) - 200) <= 1, "960: menu phủ rộng 200px");
  await page.keyboard.press("Escape");
  await page.locator(".app.menu-over").waitFor({ state: "detached", timeout: 3000 }).catch(() => {});
  ok(!(await appClass()).includes("menu-over"), "Esc đóng menu phủ");
  ok(await page.evaluate(() => document.activeElement?.hasAttribute("data-menu-toggle")), "Esc trả tiêu điểm về nút Hiện menu");
  await toggleBtn().click();
  await page.locator(".menu-shade").click({ position: { x: 700, y: 300 } });
  ok(!(await appClass()).includes("menu-over"), "bấm lớp mờ đóng menu");
  await toggleBtn().click();
  await page.getByRole("navigation", { name: "Điều hướng" }).getByRole("button", { name: /^Cài đặt/ }).click();
  await page.getByRole("heading", { name: "Cài đặt", exact: true }).waitFor();
  ok(!(await appClass()).includes("menu-over"), "chọn một mục đóng menu");

  // 3. the user's own choice survives resizing
  await setWidth(1366);
  await goScreen("Thư viện");
  await hideBtn().click();
  ok((await menuWidth()) === 0, "1366: Ẩn menu");
  await mainFits("Thư viện", 1366);
  await setWidth(960);
  await setWidth(1366);
  ok((await menuWidth()) === 0 && (await appClass()).includes("menu-hidden"), "ẩn rồi 960 rồi 1366: vẫn ẩn");
  await toggleBtn().click();
  ok(Math.abs((await menuWidth()) - 205) <= 1, "1366: Hiện menu");
  await setWidth(960);
  await setWidth(1366);
  ok(Math.abs((await menuWidth()) - 205) <= 1 && !(await appClass()).includes("menu-hidden"), "hiện rồi 960 rồi 1366: vẫn hiện");

  // 3b. the reader drawer: 40% of what the menu leaves, 460-900px; lies over the page when less than 1000px is left
  await h.tools.addChapter(h.lib, "truyen-thu", h.chap(2), h.env);
  const title = (n) => page.locator(".chapters li").filter({ has: page.locator(".pos", { hasText: new RegExp(`^${n}$`) }) }).locator(".title");
  const measure = () => page.evaluate(() => {
    const c = document.querySelector(".content"), m = document.querySelector("main"), d = document.querySelector(".drawer");
    const side = document.querySelector(".sidebar");
    const menu = side && getComputedStyle(side).display !== "none" && getComputedStyle(side).position !== "fixed" ? side.getBoundingClientRect().width : 0;
    const t = document.querySelector(".drawer-text");
    const row = document.querySelector(".chapters li .title");
    return { drawer: d.getBoundingClientRect().width, main: m.getBoundingClientRect().width, bar: c.offsetWidth - c.clientWidth, menu, inner: innerWidth, text: t ? t.getBoundingClientRect().width : null, title: row ? row.getBoundingClientRect().width : null };
  });
  const drawerCase = async (w, drawer, push, label, stay = false) => {
    if (!stay) {
      await setWidth(w);
      await openStory(); // (it shows a hidden menu again)
    }
    await title(1).click();
    await page.getByRole("dialog", { name: "Chương 1" }).waitFor();
    await page.locator(".drawer-text").waitFor();
    await page.waitForTimeout(250);
    const r = await measure();
    ok(Math.abs(r.drawer - drawer) <= 1, `${label}: ngăn đọc rộng ${r.drawer} (cần ${drawer})`);
    const main = r.inner - r.menu - r.bar - (push ? drawer : 0);
    ok(Math.abs(r.main - main) <= 1, `${label}: main rộng ${r.main} (cần ${main}${push ? "" : ", ngăn phủ lên"})`);
    ok(r.text !== null && r.text <= 720.5, `${label}: chữ trong ngăn rộng ${r.text} (tối đa 720)`);
    return r;
  };
  const closeDrawer = async () => {
    await page.keyboard.press("Escape");
    await page.locator(".drawer").waitFor({ state: "detached" });
  };
  await page.mouse.move(0, 0);
  for (const [w, d, push] of [[2560, 870, true], [1920, 653, true], [1366, 464, true], [1100, 460, false]]) {
    await drawerCase(w, d, push, `ngăn ${w}`);
    if (w === 1100) {
      await h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send("n2a:event", { type: "update", status: { current: "0.1.0", state: { kind: "available", version: "0.2.0", canInstall: true, dismissed: false } } }));
      await page.locator(".update-banner").waitFor();
      const b = await page.evaluate(() => ({ right: document.querySelector(".update-banner").getBoundingClientRect().right, left: document.querySelector(".drawer").getBoundingClientRect().left }));
      ok(b.right <= b.left + 1, `1100: dải cập nhật không bị ngăn che (${b.right} <= ${b.left})`);
      await h.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send("n2a:event", { type: "update", status: { current: "0.1.0", state: { kind: "idle" } } }));
      await title(2).click();
      await page.getByRole("dialog", { name: "Chương 2" }).waitFor();
      ok(true, "1100: bấm được chương 2 bên cạnh ngăn");
    }
    await closeDrawer();
  }
  await setWidth(960);
  await openStory();
  await title(1).click();
  await page.locator(".drawer-text").waitFor();
  await page.waitForTimeout(250);
  {
    const r = await measure();
    ok(Math.abs(r.drawer - 460) <= 1 && Math.abs(r.main - (960 - r.bar)) <= 1, `960: ngăn 460, main ${r.main} (ngăn phủ lên)`);
  }
  await closeDrawer();
  await setWidth(1366);
  await openStory();
  await hideBtn().click();
  await setWidth(1000);
  {
    const r = await drawerCase(1000, 460, true, "ngăn 1000, đã ẩn menu", true);
    ok(r.title >= 120, `1000: tên chương rộng ${r.title} (ít nhất 120)`);
  }
  await closeDrawer();

  // header and rows share the columns
  {
    const cols = await page.evaluate(() => {
      const head = [...document.querySelectorAll(".chapters-head > span")];
      const at = (t) => head.find((e) => e.textContent === t).getBoundingClientRect();
      const li = document.querySelector(".chapters li");
      return {
        status: [at("Trạng thái").left, li.querySelector(".chapter-meta").getBoundingClientRect().left],
        len: [at("Dài").right, li.querySelector(".len").getBoundingClientRect().right],
      };
    });
    ok(Math.abs(cols.status[0] - cols.status[1]) <= 1 && Math.abs(cols.len[0] - cols.len[1]) <= 1, `đầu bảng thẳng cột với dòng (${JSON.stringify(cols)})`);
  }

  // the row just viewed stays tinted; a ring only after the keyboard
  await title(1).click();
  await page.locator(".drawer-text").waitFor();
  await page.getByRole("dialog", { name: "Chương 1" }).getByRole("button", { name: "Đóng" }).click();
  await page.locator(".drawer").waitFor({ state: "detached" });
  ok((await page.locator(".chapters li.last").count()) === 1 && (await page.locator(".chapters li.last .pos").innerText()) === "1", "đóng ngăn bằng chuột: dòng vừa xem có class last");
  ok(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle === "none"), "đóng bằng chuột: dòng vừa xem không viền tiêu điểm");
  await title(2).click();
  await page.getByRole("dialog", { name: "Chương 2" }).waitFor();
  ok((await page.locator(".chapters li.last").count()) === 0, "mở chương khác thì bỏ class last");
  await closeDrawer();
  await title(1).focus();
  await page.keyboard.press("Enter");
  await page.locator(".drawer-text").waitFor();
  await closeDrawer();
  ok((await page.locator(".chapters li.last .pos").innerText()) === "1", "đóng bằng Esc: dòng vừa xem có class last");
  ok(await page.evaluate(() => document.activeElement?.classList.contains("title") && getComputedStyle(document.activeElement).outlineStyle !== "none"), "mở bằng Enter, đóng bằng Esc: tiêu điểm trở lại dòng, có viền");
  await setWidth(1366);
  await toggleBtn().click();

  // 4. across a restart
  await hideBtn().click();
  ok((await menuWidth()) === 0, "ẩn trước khi khởi động lại");
  await h.app.close();
  page = await h.relaunch();
  watch();
  await page.locator("main").first().waitFor();
  await setWidth(1366);
  ok((await menuWidth()) === 0 && (await appClass()).includes("menu-hidden"), "khởi động lại: menu vẫn ẩn");

  ok(errors.length === 0, `không có pageerror (${errors.join(" | ")})`);
};
run("layout", flow);
