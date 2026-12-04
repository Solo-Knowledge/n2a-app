# Đợt 1: chống mất dữ liệu và hạ tầng test, kế hoạch thi hành

> Dành cho người/agent thi hành: làm tuần tự theo task, đánh dấu `- [ ]` khi xong. Quy tắc cứng: mỗi sửa lỗi phải THẤY test đỏ (đúng lý do) trước khi viết mã sửa. Không bỏ bước "chạy và thấy đỏ".

**Mục tiêu:** sửa FT-08/CB-01, CB-02, CB-03, CB-05 trong `src/core/library/library.ts`; dựng setup hermetic cho vitest; sửa e2e app; chuẩn bị job CI e2e.
**Spec:** `docs/superpowers/specs/2026-12-04-dot1-chong-mat-du-lieu-va-ha-tang-test-design.md` (đọc mục 3 và 4 trước).
**Kiến trúc:** chỉ đổi `library.ts`; thêm hai tệp test, một tệp setup, sửa `app.mjs`, vài dòng cấu hình; không đổi schema.
**Số dòng** là của HEAD `d902bd7`, sẽ trôi sau mỗi sửa: tìm theo đoạn mã trích kèm.

## Thứ tự và phụ thuộc

1. Task 0: chuẩn bị (nhánh, baseline).
2. Task 1 (TU-01, setup hermetic) làm đầu tiên: các task sau chạy test dưới nền hermetic, và nó độc lập với `library.ts`.
3. Task 2 (E2E-01/02, sửa `app.mjs`): độc lập, nhưng cần cấu hình Electron/Xvfb; làm sớm để biết e2e có xanh không trước khi đụng core.
4. Task 3 đến 6 (nhóm A) theo thứ tự CB-01, CB-02, CB-03, CB-05. Task 4 phụ thuộc Task 3 (cùng dùng `taken()`), các task còn lại độc lập nhau nhưng cùng sửa `library.ts` nên làm tuần tự để khỏi xung đột.
5. Task 7: tài liệu CI (E2E-03) và AGENTS.md.
6. Task 8: kiểm cuối.

## Việc phải làm tay (bot không làm được)

AGENTS.md: "workflow files are not editable by the bot". Sau Task 7, chủ dự án (người có quyền ghi workflow) phải:

- [ ] Dán job `e2e-app` từ `docs/ci-e2e-app.md` vào `.github/workflows/ci.yml` (Task 7 tạo tài liệu đó).
- [ ] Thêm `timeout-minutes: 30` vào job `check` của `ci.yml` (cùng tệp).
- [ ] Chạy thử workflow bằng `workflow_dispatch`, ghi thời gian thật của `e2e-app` và có xanh không.
- [ ] Quyết định có đưa `e2e-app` vào check bắt buộc của nhánh `main` không (spec, câu hỏi mở 5).
- [ ] Báo lại để bot/người cập nhật câu "CI does not run it yet" trong AGENTS.md (Task 7 bước cuối chỉ sửa khi việc này xong).

---

## Task 0: Chuẩn bị

- [ ] 0.1 Tạo nhánh làm việc: `git switch -c dot1-chong-mat-du-lieu` (từ `main`, cây sạch).
- [ ] 0.2 `npm ci` (nếu chưa có `node_modules`).
- [ ] 0.3 Ghi baseline: `npm run typecheck && npx vitest run 2>&1 | tail -15`. Kỳ vọng: typecheck sạch; vitest 585 test, có thể 584/585 nếu máy dev có `config.json` thật (lỗi TU-01 ở `src/core/ai/ai.test.ts`). Ghi lại số này.
- [ ] 0.4 Chuẩn bị "nhà giả có cấu hình" để tái hiện TU-01 (dùng ở Task 1 và Task 8). Thư mục tạm của phiên: `S=$(mktemp -d)`; sau đó:

```bash
mkdir -p "$S/home/.config/n2a"
cat > "$S/home/.config/n2a/config.json" <<'EOF'
{"providers":{
 "c-aaaaaa":{"kind":"image","label":"Ảnh","baseUrl":"http://127.0.0.1:9/v1"},
 "c-bbbbbb":{"kind":"text","label":"Văn bản","baseUrl":"http://127.0.0.1:9/v1"}}}
EOF
echo "$S"
```
  Đúng một provider mỗi loại: `pickAiProvider` tự chọn nên `getTextProvider({})` không ném `AiNotConfigured`.
  Xác nhận lỗi: `HOME="$S/home" XDG_CONFIG_HOME= npx vitest run src/core/ai/ai.test.ts` phải ĐỎ ở test `getters: fake under N2A_PROVIDER=fake...` (Windows: dùng `USERPROFILE`/`APPDATA`; nếu không tái hiện được trên máy này, ghi lại và dựa vào test ở Task 1).

---

## Task 1: TU-01, setup hermetic cho vitest

Tệp: tạo `vitest.setup.ts`, tạo `src/core/test-env.test.ts`, sửa `vitest.config.ts`, sửa `tsconfig.json`.

- [ ] 1.1 Viết test đỏ: tạo `src/core/test-env.test.ts`.

```ts
import { homedir, tmpdir } from "node:os";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { configDir } from "./user-config";

const inTmp = (p: string) => resolve(p).startsWith(resolve(tmpdir()));

test("vitest does not see the real user config (setup file)", () => {
  expect(inTmp(homedir())).toBe(true);
  // A test that passes an empty env falls back to the home folder: it must land in the temp home.
  expect(inTmp(configDir({}))).toBe(true);
  for (const k of ["N2A_CONFIG_DIR", "XDG_CONFIG_HOME", "APPDATA", "HOME", "USERPROFILE"]) {
    expect(inTmp(process.env[k] ?? ""), k).toBe(true);
  }
  expect(process.env.N2A_LIBRARY).toBeUndefined();
  expect(process.env.N2A_PROVIDER).toBeUndefined();
});
```

- [ ] 1.2 Chạy và THẤY ĐỎ: `npx vitest run src/core/test-env.test.ts`. Kỳ vọng: fail ở `inTmp(homedir())` (vì `HOME` là thư mục thật). Nếu lại xanh (ví dụ CI sạch đã có HOME tạm), chạy `HOME=/home/$USER npx vitest run src/core/test-env.test.ts` để có đỏ.
- [ ] 1.3 Tạo `vitest.setup.ts`:

```ts
// Runs before every test file. Keeps tests away from the developer's real config (providers, keys, chosen library):
// a test that forgets to pass `env` would otherwise read or overwrite ~/.config/n2a/config.json (review 2026-12-04, TU-01).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";

const home = mkdtempSync(join(tmpdir(), "n2a-test-home-"));
process.env.HOME = home; // POSIX: os.homedir()
process.env.USERPROFILE = home; // Windows: os.homedir()
process.env.APPDATA = join(home, "AppData", "Roaming");
process.env.XDG_CONFIG_HOME = join(home, ".config");
process.env.N2A_CONFIG_DIR = join(home, "n2a-config");
delete process.env.N2A_LIBRARY;
delete process.env.N2A_PROVIDER;

afterAll(() => rmSync(home, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }));
```

- [ ] 1.4 Sửa `vitest.config.ts`: trong `test: { ... }` thêm
  `setupFiles: ["./vitest.setup.ts"],` (đặt sau `environment: "node",`).
- [ ] 1.5 Sửa `tsconfig.json`: `"include": ["src/**/*", "*.config.ts", "vitest.setup.ts"]`.
- [ ] 1.6 Chạy: `npx vitest run src/core/test-env.test.ts` xanh. Nếu vẫn đỏ ở `homedir()` vì pool dùng luồng (worker_threads không ghi được `HOME` thật): thêm `pool: "forks"` vào `test` của `vitest.config.ts` và chạy lại; nếu vẫn đỏ, chốt phương án dự phòng: trong `vitest.setup.ts` thêm `vi.spyOn(os, "homedir").mockReturnValue(home)` (import `* as os from "node:os"`; kiểm `vi.restoreAllMocks` không tháo nó, nếu có thì dùng `vi.mock("node:os", ...)`). Ghi cách đã chốt vào comment đầu `vitest.setup.ts`.
- [ ] 1.7 Chạy toàn bộ: `npm run typecheck && npx vitest run 2>&1 | tail -15`. Kỳ vọng: 586 test (585 + 1) xanh. Test nào đỏ vì ngầm cần `N2A_PROVIDER`/`N2A_LIBRARY` từ môi trường: sửa test đó cho tự đặt env (không nới setup). Mutation tay: tạm comment dòng `process.env.HOME = home` thì `test-env` phải đỏ; khôi phục.
- [ ] 1.8 Tái hiện TU-01 với cấu hình thật: `HOME="$S/home" XDG_CONFIG_HOME= npx vitest run src/core/ai/ai.test.ts` (với `$S` của bước 0.4) phải XANH nay.
- [ ] 1.9 (tuỳ) `vitest.network.config.ts`: thêm cùng dòng `setupFiles` nếu chủ dự án đồng ý (spec câu hỏi mở 6; mặc định có).
- [ ] 1.10 Commit: `git add vitest.setup.ts vitest.config.ts tsconfig.json src/core/test-env.test.ts && git commit -m "test: setup hermetic cho vitest, không đọc config thật của máy dev"` (kèm dòng Co-Authored-By theo hướng dẫn phiên).

Xong khi: bước 1.7 và 1.8 xanh; `git status` sạch ngoài các tệp trên.

---

## Task 2: E2E-01 và E2E-02, sửa `scripts/e2e/app.mjs`

Điều kiện: có binary Electron và `xvfb-run` (Linux). Chạy: `npm run build:cli && npm run build:app` rồi `xvfb-run -a npm run test:e2e:app`. Dùng `N2A_OUT_DIR=$(mktemp -d)` nếu muốn khỏi động vào `dist/`: `export N2A_OUT_DIR=$(mktemp -d)` trước cả ba lệnh (`scripts/paths.mjs`).

- [ ] 2.1 Xác nhận đỏ trên HEAD: chạy ba lệnh trên. Kỳ vọng: đỏ ở `Sửa truyện: tóm tắt, tạo ảnh bìa bằng AI, chọn ảnh, lưu` (hết giờ chờ `getByRole("img", {name: "Ảnh bìa đã chọn"})`, `scripts/e2e/app.mjs:192`) và ở `Cài đặt: chọn provider ảnh cho ảnh bìa...` (dòng 335). Ghi lại tên các `check` đỏ. Nếu đỏ ở chỗ khác, dừng và ghi vào PR, không đoán.
- [ ] 2.2 Sửa hai chỗ chờ ảnh: tại `app.mjs:192` và `app.mjs:335` thay
  `await edit.getByRole("img", { name: "Ảnh bìa đã chọn" }).waitFor();`
  bằng
  `await edit.getByRole("img", { name: "Thumbnail", exact: true }).waitFor(); // ảnh xem trước của ô Thumbnail (StoryDialog.tsx:282)`
  Lý do: ảnh đã chọn nay hiện bằng `<Preview alt="Thumbnail">`; chữ "ảnh bìa tạo bằng AI" là nhãn của ô chọn, không phải `alt`.
- [ ] 2.3 Sửa khẳng định sai (`app.mjs:202-204`): thay
```js
    // đổi ảnh bìa ở truyện đã có video thì video không lệch
    const st = JSON.parse(cli("status", "truyen-thu"));
    if (st.stories[0].chapters.some((c) => c.reasons.includes("nen"))) throw new Error("đổi ảnh bìa làm video lệch nền");
```
  bằng
```js
    // Ô "dùng thumbnail làm nền" mặc định bật (spec 2026-12-04-sua-truyen-preview-va-nen): đổi ảnh bìa ở truyện đã có
    // video làm các video đó lệch đúng một lý do, "nen", và không lý do nào khác.
    const st = JSON.parse(cli("status", "truyen-thu"));
    const withVideo = st.stories[0].chapters.filter((c) => c.reasons.length > 0);
    if (withVideo.length === 0) throw new Error("đổi ảnh bìa mà không video nào lệch nền (ô nền theo thumbnail đang bật)");
    if (withVideo.some((c) => c.reasons.join() !== "nen")) throw new Error(`lệch lý do khác ngoài nền: ${JSON.stringify(withVideo.map((c) => c.reasons))}`);
```
  Nếu khi chạy thấy popup hiện hộp xác nhận trước khi lưu (review nói "có hộp xác nhận"), thêm bước bấm nút xác nhận trước `edit.waitFor({ state: "detached" })`; ghi lại lựa chọn nút (đọc `StoryDialog.tsx`/`ConfirmDialog` để lấy đúng tên nút, không đoán).
- [ ] 2.4 E2E-02: trong `electron.launch({ args: [...] })` (`app.mjs:22-25`) thêm `--user-data-dir` trước đường dẫn main:
```js
    args: [
      ...(process.platform === "linux" ? ["--no-sandbox"] : []),
      `--user-data-dir=${join(dir, "userdata")}`, // không dùng chung userData và khoá single-instance giữa các lần chạy
      resolve(outRoot, "app", "main", "index.js"),
    ],
```
- [ ] 2.5 Chạy lại ba lệnh: kỳ vọng xanh, hai lần liên tiếp. Rồi kiểm cô lập: chạy hai lần song song `(xvfb-run -a npm run test:e2e:app &) ; xvfb-run -a npm run test:e2e:app; wait` cả hai xanh (nếu máy yếu, ghi rõ chạy tuần tự là đủ).
- [ ] 2.6 Commit: `git add scripts/e2e/app.mjs && git commit -m "fix: sửa e2e app theo popup mới và cô lập userData"`.

Xong khi: 2.5 xanh hai lần; nếu không xanh vì lý do ngoài ba chỗ này, ghi nguyên nhân vào PR và đừng che bằng tăng timeout.

---

## Task 3: FT-08 / CB-01, `pending_deletes` không được xoá thứ còn sống

Tệp: tạo `src/core/library/data-safety.test.ts`; sửa `src/core/library/library.ts`.

### 3A. Test đỏ

- [ ] 3.1 Tạo `src/core/library/data-safety.test.ts` (bộ khung chung cho cả Task 3 đến 6):

```ts
// Regression tests for data loss in Library (review 2026-12-04: FT-08/CB-01, CB-02, CB-03, CB-05).
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { chapterText, type Ctx, getTools, makeLibrary, run, textFile } from "./test-helpers";

let c: Ctx;
// Paths whose rm / rename-to fails, like a file locked on Windows.
const lockedRm = new Set<string>();
let failRenameTo: RegExp | null = null;
beforeEach(async () => {
  lockedRm.clear();
  failRenameTo = null;
  c = await makeLibrary({
    fsOps: {
      rm: async (p) => {
        if (lockedRm.has(p)) throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
        await rm(p, { recursive: true, force: true });
      },
      rename: async (from, to) => {
        if (failRenameTo?.test(to)) throw Object.assign(new Error("EIO"), { code: "EIO" });
        const { rename } = await import("node:fs/promises");
        await rename(from, to);
      },
    },
  });
});
afterEach(() => c.cleanup());

const pendingRows = () => c.lib.db.all("SELECT path FROM pending_deletes").map((r) => r.path as string);
async function addChapter(slug: string, n = 1) {
  return (await c.lib.addChapter(slug, { input: await textFile(c.dir, `c${n}-${Math.random()}.txt`, chapterText(n)) })).id;
}
const videoOf = (storyId: number) => c.lib.db.get("SELECT video_file FROM chapters WHERE story_id = ?", storyId)?.video_file as string;

describe("pending_deletes never removes something alive (FT-08/CB-01)", () => {
  test("a story deleted while locked, then created again with the same name: the new one survives retryPending", async () => {
    const old = await c.lib.addStory({ name: "Truyện A" });
    const oldDir = c.lib.storyDir(old.slug);
    lockedRm.add(oldDir);
    const del = await c.lib.deleteStory(old.slug);
    expect(del.warnings).toHaveLength(1);
    expect(pendingRows()).toEqual([old.slug]);
    lockedRm.clear();

    const fresh = await c.lib.addStory({ name: "Truyện A" });
    expect(fresh.slug).not.toBe(old.slug); // a slug waiting to be deleted counts as taken
    await addChapter(fresh.slug);
    await run(c.lib);
    const freshId = c.lib.db.get("SELECT id FROM stories WHERE slug = ?", fresh.slug)!.id as number;

    expect(await c.lib.retryPending()).toEqual([]);
    expect(existsSync(oldDir)).toBe(false); // the old leftovers are cleaned
    expect(pendingRows()).toEqual([]);
    const fd = c.lib.storyDir(fresh.slug);
    expect(existsSync(join(fd, "out", `${videoOf(freshId)}.mp4`))).toBe(true);
    expect(readdirSync(join(fd, "text"))).toHaveLength(1);
  });

  test("an explicit --slug that is waiting to be deleted is refused", async () => {
    const old = await c.lib.addStory({ name: "Truyện A" });
    lockedRm.add(c.lib.storyDir(old.slug));
    await c.lib.deleteStory(old.slug);
    await expect(c.lib.addStory({ name: "Khác", slug: old.slug })).rejects.toThrow(/đang chờ xoá|còn trên đĩa|đã có/);
  });

  test("an old database: pending rows pointing at a living story, its video, or outside the library delete nothing", async () => {
    const s = await c.lib.addStory({ name: "Truyện B" });
    await addChapter(s.slug);
    await run(c.lib);
    const sid = c.lib.db.get("SELECT id FROM stories WHERE slug = ?", s.slug)!.id as number;
    const vf = videoOf(sid);
    const outside = join(c.dir, "outside.txt"); // the library root is <dir>/lib, so "../outside.txt" is this file
    writeFileSync(outside, "keep", "utf8");
    for (const p of [s.slug, join(s.slug, "out", `${vf}.mp4`), join(s.slug, "out", `${vf}.srt`), join("..", "outside.txt")]) {
      c.lib.db.run("INSERT INTO pending_deletes (path) VALUES (?)", p);
    }
    expect(await c.lib.retryPending()).toEqual([]);
    expect(existsSync(c.lib.storyDir(s.slug))).toBe(true);
    expect(existsSync(join(c.lib.outDir(s.slug), `${vf}.mp4`))).toBe(true);
    expect(existsSync(join(c.lib.outDir(s.slug), `${vf}.srt`))).toBe(true);
    expect(existsSync(outside)).toBe(true);
    expect(pendingRows()).toEqual([]);
  });

  test("a chapter's out files left by a locked delete do not take down a new chapter with the same file name", async () => {
    const s = await c.lib.addStory({ name: "Truyện C" });
    const sid = c.lib.db.get("SELECT id FROM stories WHERE slug = ?", s.slug)!.id as number;
    const id1 = await addChapter(s.slug);
    await run(c.lib);
    const vf = videoOf(sid);
    const mp4 = join(c.lib.outDir(s.slug), `${vf}.mp4`);
    lockedRm.add(mp4);
    lockedRm.add(join(c.lib.outDir(s.slug), `${vf}.srt`));
    await c.lib.deleteChapter(id1);
    expect(pendingRows()).toHaveLength(2);
    lockedRm.clear();

    await addChapter(s.slug); // same position and title, so the same file name
    await run(c.lib);
    expect(videoOf(sid)).toBe(vf);
    await c.lib.retryPending();
    expect(existsSync(mp4)).toBe(true);
    expect(pendingRows()).toEqual([]);
  });

  test("the trash entries made by the cache sweep are still deleted", async () => {
    c.lib.db.run("INSERT INTO pending_deletes (path) VALUES (?)", join(".work", ".trash", "12-abc"));
    mkdirSync(join(c.lib.root, ".work", ".trash", "12-abc"), { recursive: true });
    expect(await c.lib.retryPending()).toEqual([]);
    expect(existsSync(join(c.lib.root, ".work", ".trash", "12-abc"))).toBe(false);
  });
});
```
  Ghi chú: `.work/.trash/12-abc` kiểm rằng đường dọn cache cũ không hỏng (test `jobs.test.ts:233` cũng phủ nó).

- [ ] 3.2 Chạy và THẤY ĐỎ: `npx vitest run src/core/library/data-safety.test.ts`. Kỳ vọng với mã hiện tại:
  - Test 1 đỏ: `fresh.slug` bằng `old.slug`, rồi `existsSync(...mp4)` false sau `retryPending` (mất video và `text/`).
  - Test 2 đỏ: `addStory` không ném.
  - Test 3 đỏ: các tệp biến mất (`storyDir`, `mp4`, `srt` và `outside.txt`).
  - Test 4 đỏ: `existsSync(mp4)` false sau `retryPending`.
  - Test 5 xanh ngay (kiểm không hồi quy). Test nào đỏ vì lý do khác (lỗi cú pháp, hook sai) thì sửa test trước, rồi chạy lại cho đến khi đỏ đúng lý do.

### 3B. Sửa

- [ ] 3.3 `library.ts`, trong `addStory`, đoạn `const taken = (s: string) => !!this.db.get("SELECT 1 FROM stories WHERE slug = ?", s);` (dòng 477) và nhánh `p.slug` ngay sau. Thay bằng:

```ts
    const inDb = (s: string) => !!this.db.get("SELECT 1 FROM stories WHERE slug = ?", s);
    // A slug is also busy while its folder waits to be deleted or is still on disk (a locked delete, a folder put there by hand):
    // reusing it would let the old delete, or the failure path below, wipe the new story (review 2026-12-04, CB-01/CB-02).
    const leftover = (s: string) => !!this.db.get("SELECT 1 FROM pending_deletes WHERE path = ?", s) || existsSync(this.storyDir(s));
    const taken = (s: string) => inDb(s) || leftover(s);
    let slug: string;
    if (p.slug !== undefined) {
      validateCustomSlug(p.slug);
      if (inDb(p.slug)) throw new InputError(`Slug đã có: ${p.slug}`);
      if (leftover(p.slug)) throw new InputError(`Slug ${p.slug} đang chờ xoá hoặc thư mục còn trên đĩa, chọn slug khác.`);
      slug = p.slug;
    } else slug = uniqueSlug(slugify(name), taken);
```
  (giữ nguyên các dòng `let slug`/`if (p.slug ...)` cũ bằng cách thay đúng đoạn dòng 477-484; đừng để trùng khai báo.)
- [ ] 3.4 `library.ts`, thêm hàm riêng (đặt ngay trên `retryPending`, dòng 1006):

```ts
  /**
   * Is the folder or file a pending delete points at still in use? Only the three shapes this class writes are accepted:
   * `<slug>`, `<slug>/out/<name>.mp4|srt` and `.work/.trash/<name>`. Anything else (`..`, an absolute path) is dropped, never deleted.
   * "alive" means a story with that slug exists, or a chapter of the story has (or would get) that file name: the slug and
   * the name are rebuilt from the same inputs when a story or chapter is created again, so they can collide with an old pending row.
   */
  private pendingState(rel: string): "delete" | "alive" | "unknown" {
    const parts = rel.split(/[\\/]+/).filter((x) => x !== "");
    const slugLike = (x: string | undefined) => x !== undefined && /^[a-z0-9-]{1,40}$/.test(x);
    if (parts.length === 1 && slugLike(parts[0])) return this.db.get("SELECT 1 FROM stories WHERE slug = ?", parts[0]) ? "alive" : "delete";
    if (parts.length === 3 && slugLike(parts[0]) && parts[1] === "out" && /^[^\\/]+\.(mp4|srt)$/.test(parts[2]!)) {
      const s = this.db.get("SELECT id FROM stories WHERE slug = ?", parts[0]);
      if (!s) return "delete";
      const name = parts[2]!.replace(/\.(mp4|srt)$/, "");
      const mine = this.db
        .all("SELECT position, title, video_file, wanted_file FROM chapters WHERE story_id = ?", s.id)
        .some((ch) => ch.video_file === name || ch.wanted_file === name || chapterFileName(ch.position, ch.title) === name);
      return mine ? "alive" : "delete";
    }
    if (parts.length === 3 && parts[0] === ".work" && parts[1] === ".trash" && parts[2] !== ".." && parts[2] !== ".") return "delete";
    return "unknown";
  }
```
  Nếu `chapterFileName` chưa import ở `library.ts` thì dùng cùng import mà `syncNames` đang dùng (nó đã dùng, dòng 1000).
- [ ] 3.5 `library.ts`, sửa vòng đầu của `retryPending` (dòng 1009-1016):

```ts
    for (const d of this.db.all("SELECT * FROM pending_deletes")) {
      // Never delete what is alive or what this class did not write: drop the row (nothing is lost, the leftover is harmless).
      if (this.pendingState(d.path) !== "delete") {
        this.db.run("DELETE FROM pending_deletes WHERE id = ?", d.id);
        continue;
      }
      try {
        await this.doRm(join(this.root, d.path));
        this.db.run("DELETE FROM pending_deletes WHERE id = ?", d.id);
      } catch (e) {
        warnings.push(`Chưa xoá được ${d.path}: ${(e as Error).message}`);
      }
    }
```
- [ ] 3.6 Chạy: `npx vitest run src/core/library/data-safety.test.ts` xanh cả 5. Rồi `npx vitest run src/core/library` (toàn bộ thư mục) xanh: bắt mọi test cũ bị `taken()` mới ảnh hưởng (test nào tạo thư mục slug sẵn thì sửa test, không nới code).
- [ ] 3.7 Đột biến tay (xác nhận test thực sự canh): tạm đổi `!== "delete"` thành `=== "never"` trong 3.5 thì test 3 và 4 phải đỏ; khôi phục. Tạm bỏ `|| leftover(...)` khỏi `taken` thì test 1 phải đỏ; khôi phục.
- [ ] 3.8 `npm run typecheck`. Commit: `git add -A src/core/library && git commit -m "fix: pending_deletes không xoá truyện/video đang sống, slug đang chờ xoá không được cấp lại"`.

Xong khi: 3.6 xanh, 3.7 đỏ rồi xanh đúng như nêu, typecheck sạch.

---

## Task 4: CB-02, `addStory` không xoá thư mục không do nó tạo

Cùng tệp test `data-safety.test.ts`; sửa `library.ts` (`addStory`, dòng 488-521).

- [ ] 4.1 Thêm vào `data-safety.test.ts` (nối thêm cuối tệp):

```ts
describe("addStory failure path removes only what it created (CB-02)", () => {
  test("a bad --thumbnail leaves no folder behind", async () => {
    await expect(c.lib.addStory({ name: "Truyện D", thumbnail: join(c.dir, "khong-co.png") })).rejects.toThrow();
    expect(existsSync(c.lib.storyDir("truyen-d"))).toBe(false);
    expect(c.lib.db.all("SELECT 1 FROM stories")).toHaveLength(0);
  });

  test("a folder that is already there (not in the database) is never emptied by a failed add", async () => {
    const dir = c.lib.storyDir("truyen-d");
    mkdirSync(join(dir, "text"), { recursive: true });
    writeFileSync(join(dir, "text", "giu.txt"), "bản duy nhất", "utf8");
    // automatic slug: moves to -2 (the folder is busy) and the failure there removes only truyen-d-2
    await expect(c.lib.addStory({ name: "Truyện D", thumbnail: join(c.dir, "khong-co.png") })).rejects.toThrow();
    expect(existsSync(join(dir, "text", "giu.txt"))).toBe(true);
    expect(existsSync(c.lib.storyDir("truyen-d-2"))).toBe(false);
    // explicit slug: refused before anything is touched
    await expect(c.lib.addStory({ name: "Truyện D", slug: "truyen-d" })).rejects.toThrow();
    expect(existsSync(join(dir, "text", "giu.txt"))).toBe(true);
  });
});
```
- [ ] 4.2 Chạy: `npx vitest run src/core/library/data-safety.test.ts -t "CB-02"`. Sau Task 3 test thứ hai đã có lớp bảo vệ từ `taken()` nên có thể xanh ngay: đó là chủ ý (lớp 1). Để thấy lỗi gốc của CB-02 đỏ, tạm hoàn nguyên lớp 1 bằng cách đổi `const taken = (s: string) => inDb(s) || leftover(s);` thành `inDb(s)` và đổi `if (leftover(p.slug))` thành `if (false)`; chạy lại: kỳ vọng test thứ hai ĐỎ (`giu.txt` biến mất). Khôi phục hai dòng đó.
- [ ] 4.3 Sửa `addStory` (dòng 488-521): thay
```ts
    const dir = this.storyDir(slug);
    await mkdir(join(dir, "text"), { recursive: true });
    await mkdir(join(dir, "out"), { recursive: true });
    try {
```
  bằng
```ts
    const dir = this.storyDir(slug);
    try {
      await mkdir(dir); // not recursive: a folder that exists is somebody else's, and the failure path below must not remove it
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST") throw new InputError(`Thư mục ${slug} đã có trên đĩa, không dùng lại.`);
      throw e;
    }
    try {
      await mkdir(join(dir, "text"));
      await mkdir(join(dir, "out"));
```
  Phần thân còn lại của `try` và `catch { await rm(dir, ...) }` giữ nguyên (nay chỉ xoá thư mục do chính lần gọi này tạo).
  Lưu ý: thư mục `root` đã tồn tại khi thư viện đã mở (`initLibrary`/`openLibrary`); nếu một test xoá `root` rồi gọi `addStory`, đổi thành `await mkdir(this.root, { recursive: true })` ngay trước `mkdir(dir)`.
- [ ] 4.4 Chạy: `npx vitest run src/core/library` xanh; `npm run typecheck`.
- [ ] 4.5 Đột biến tay: đổi `await mkdir(dir);` thành `await mkdir(dir, { recursive: true });` và tắt lớp `taken` như 4.2: test hai phải đỏ; khôi phục tất cả.
- [ ] 4.6 Commit: `git commit -am "fix: addStory chỉ xoá thư mục do chính nó tạo"`.

Xong khi: 4.4 xanh; 4.2 và 4.5 từng đỏ đúng lý do.

---

## Task 5: CB-03, `setStory` kiểm hết trước, ghi sau, xoá cũ cuối

Cùng tệp test; sửa `library.ts` (`setStory` dòng 591-672 và `importImage` dòng 285-291).

- [ ] 5.1 Thêm vào `data-safety.test.ts`:

```ts
import { execFileSync } from "node:child_process"; // đặt cùng nhóm import đầu tệp
async function makeJpeg(name = "anh.jpg"): Promise<string> {
  const t = await getTools();
  const out = join(c.dir, name);
  execFileSync(t.ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=64x64", "-frames:v", "1", out]);
  return out;
}
const storyRow = (slug: string) => c.lib.db.get("SELECT * FROM stories WHERE slug = ?", slug)!;

describe("setStory writes the database before it deletes old files (CB-03)", () => {
  test("a valid --thumbnail with a broken --background changes nothing", async () => {
    const s = await c.lib.addStory({ name: "Truyện E" }); // generated thumbnail.png
    const jpg = await makeJpeg();
    await expect(c.lib.setStory(s.slug, { thumbnail: jpg, background: join(c.dir, "khong-co.png") })).rejects.toThrow();
    const dir = c.lib.storyDir(s.slug);
    expect(storyRow(s.slug).thumbnail_file).toBe("thumbnail.png");
    expect(existsSync(join(dir, "thumbnail.png"))).toBe(true); // the old file is still there
    expect(existsSync(join(dir, "thumbnail.jpg"))).toBe(false); // nothing half-written
  });

  test("the old thumbnail is removed only after the database points at the new one", async () => {
    const s = await c.lib.addStory({ name: "Truyện F" });
    const jpg = await makeJpeg();
    const seen: string[] = [];
    const real = c.lib.doRm.bind(c.lib);
    c.lib.doRm = async (p: string) => {
      seen.push(`${p.endsWith("thumbnail.png") ? "rm-old" : "rm"}:${storyRow(s.slug).thumbnail_file}`);
      return real(p);
    };
    await c.lib.setStory(s.slug, { thumbnail: jpg });
    expect(seen).toContain("rm-old:thumbnail.jpg"); // the row already said thumbnail.jpg when the old png went
    expect(existsSync(join(c.lib.storyDir(s.slug), "thumbnail.png"))).toBe(false);
  });
});
```
  Ghi chú: `doRm` là phương thức công khai của lớp (`library.ts:125`), gán đè trên thể hiện để quan sát thứ tự; nếu TypeScript phàn nàn vì là phương thức, ép kiểu `(c.lib as unknown as { doRm: (p: string) => Promise<void> }).doRm = ...`.
- [ ] 5.2 Chạy: `npx vitest run src/core/library/data-safety.test.ts -t "CB-03"`. Kỳ vọng ĐỎ: test 1 (`thumbnail.png` đã bị xoá, `thumbnail.jpg` còn); test 2 (`rm-old:thumbnail.png`, vì xoá trước khi UPDATE).
- [ ] 5.3 `library.ts`: tách kiểm tra khỏi ghi trong `importImage` (dòng 285-291). Thay bằng:

```ts
  /** Checks that a file is an image ffmpeg can read, without writing anything. */
  private async checkImage(src: string, what: string) {
    if (!this.opts.tools) throw new ProcessingError("Chưa cấu hình ffmpeg.");
    const info = await probeImage(await this.opts.tools(), src);
    if (!info) throw new InputError(`${what} phải là ảnh JPG, PNG hoặc GIF đọc được: ${src}`);
    return info;
  }

  private async importImage(src: string, destBase: string, what: string, checked?: Awaited<ReturnType<Library["checkImage"]>>): Promise<{ file: string; hash: string }> {
    const info = checked ?? (await this.checkImage(src, what));
    const file = `${destBase}.${IMAGE_EXT[info.codec]}`;
    return { file, hash: await this.copyImage(src, file) };
  }
```
  (nếu kiểu `Awaited<ReturnType<...>>` khó đọc, khai báo `type ImageInfo = NonNullable<Awaited<ReturnType<typeof probeImage>>>;` ở đầu tệp và dùng nó.)
- [ ] 5.4 `library.ts`, `setStory`: ngay sau `const before = this.outdatedCount(s.id);` (khoảng dòng 614) và sau `const hasVideo = ...` thêm bước kiểm tra trước mọi ghi:

```ts
    // Check every image before anything is written: a bad one must leave files and database as they were.
    const thumbInfo = p.thumbnail !== undefined ? await this.checkImage(p.thumbnail, "--thumbnail") : undefined;
    const bgInfo = p.background !== undefined ? await this.checkImage(p.background, "--background") : undefined;
    // Old files to delete, but only once the row points at the new ones.
    const stale: string[] = [];
```
  Rồi sửa bốn chỗ:
  - dòng 636 `const t = await this.importImage(p.thumbnail, join(dir, "thumbnail"), "--thumbnail");` thành `... "--thumbnail", thumbInfo);`
  - dòng 637 `if (t.file !== thumbFile) await this.doRm(thumbFile).catch(() => {});` thành `if (t.file !== thumbFile) stale.push(thumbFile);`
  - dòng 655 `importImage(p.background, join(dir, "background"), "--background")` thêm đối số `bgInfo`; dòng 656 `await this.doRm(join(dir, s.bg_file)).catch(() => {});` thành `stale.push(join(dir, s.bg_file));` (giữ điều kiện `if (join(dir, s.bg_file) !== b.file)`).
  - dòng 662, cùng kiểu: `if (join(dir, s.bg_file) !== dest) stale.push(join(dir, s.bg_file));`
  Lưu ý khối tên: nhánh `p.name` vẽ lại thumbnail tự tạo (dòng 624-634) ghi tệp trước; giữ nguyên (cùng tên tệp, không xoá gì), nhưng đảm bảo nó nằm SAU hai lệnh `checkImage` (hai lệnh trên đặt trước `if (p.name !== undefined)`).
- [ ] 5.5 Cuối `setStory`, ngay sau khối `if (keys.length > 0) { this.db.run(UPDATE ...) }` (dòng 667-669) thêm:
```ts
    for (const f of stale) await this.doRm(f).catch(() => {}); // the row is saved: a file that cannot be removed is only a leftover
```
  Trùng lặp: nếu `stale` chứa tệp trùng đường dẫn với tệp mới (không xảy ra, đã có điều kiện `!==`), bỏ qua.
- [ ] 5.6 Chạy: `npx vitest run src/core/library` xanh (gồm `library.test.ts` phần thumbnail/background và `thumbnail.test.ts`); `npm run typecheck`.
- [ ] 5.7 Đột biến tay: trả `stale.push(thumbFile)` về `await this.doRm(thumbFile)` thì test 2 phải đỏ; bỏ hai dòng `checkImage` thì test 1 phải đỏ; khôi phục.
- [ ] 5.8 Commit: `git commit -am "fix: setStory kiểm ảnh trước, cập nhật DB rồi mới xoá tệp cũ"`.

Xong khi: 5.6 xanh; 5.2 và 5.7 đỏ đúng lý do.

---

## Task 6: CB-05, `addChapter` ghi tệp trước, DB sau, bù trừ khi lỗi

Cùng tệp test; sửa `library.ts` (`writeText` dòng 846-849, `addChapter` dòng 873-888).

- [ ] 6.1 Thêm vào `data-safety.test.ts`:

```ts
describe("addChapter leaves nothing behind when the text cannot be written (CB-05)", () => {
  const counts = () => ({
    chapters: c.lib.db.all("SELECT 1 FROM chapters").length,
    items: c.lib.db.all("SELECT 1 FROM job_items").length,
    jobs: c.lib.db.all("SELECT 1 FROM jobs").length,
  });

  test("the text folder cannot be used: no chapter, no job item, no job", async () => {
    const s = await c.lib.addStory({ name: "Truyện G" });
    const textDir = join(c.lib.storyDir(s.slug), "text");
    rmSync(textDir, { recursive: true });
    writeFileSync(textDir, "không phải thư mục", "utf8"); // mkdir/writeFile under it fail
    const f = await textFile(c.dir, "g.txt", chapterText(1));
    await expect(c.lib.addChapter(s.slug, { input: f })).rejects.toThrow();
    expect(counts()).toEqual({ chapters: 0, items: 0, jobs: 0 });
  });

  test("the final rename fails after the row was added: the row, its job item and the empty job are undone", async () => {
    const s = await c.lib.addStory({ name: "Truyện H" });
    failRenameTo = /text[\\/]\d+\.txt$/;
    const f = await textFile(c.dir, "h.txt", chapterText(1));
    await expect(c.lib.addChapter(s.slug, { input: f })).rejects.toThrow();
    expect(counts()).toEqual({ chapters: 0, items: 0, jobs: 0 });
    expect(readdirSync(join(c.lib.storyDir(s.slug), "text"))).toEqual([]); // no .new-* left
  });

  test("a normal add still produces text/<id>.txt and one job item", async () => {
    const s = await c.lib.addStory({ name: "Truyện I" });
    const id = await addChapter(s.slug);
    expect(readdirSync(join(c.lib.storyDir(s.slug), "text"))).toEqual([`${id}.txt`]);
    expect(counts()).toMatchObject({ chapters: 1, items: 1, jobs: 1 });
  });
});
```
- [ ] 6.2 Chạy: `npx vitest run src/core/library/data-safety.test.ts -t "CB-05"`. Kỳ vọng ĐỎ: test 1 (`items: 1` vì `job_items` mồ côi, `jobs: 1`), test 2 (hiện chưa có bước rename nên `addChapter` không ném, `rejects.toThrow` đỏ). Test 3 xanh.
- [ ] 6.3 `library.ts`: thay `writeText` bằng hai hàm:

```ts
  private async writeText(slug: string, id: number, text: string): Promise<void> {
    await mkdir(join(this.storyDir(slug), "text"), { recursive: true });
    await writeFile(this.textPath(slug, id), text, "utf8");
  }

  /** Writes the text to a temporary file next to its final place; `commitText` renames it. A crash leaves only a `.new-*` file. */
  private async stageText(slug: string, text: string): Promise<string> {
    const dir = join(this.storyDir(slug), "text");
    await mkdir(dir, { recursive: true });
    const tmp = join(dir, `.new-${randomUUID()}.txt`);
    await writeFile(tmp, text, "utf8");
    return tmp;
  }
```
  (`writeText` vẫn dùng cho `updateChapter` và nhánh cập nhật theo `sourceUrl`.)
- [ ] 6.4 `library.ts`, `addChapter`: thay khối từ `const finalTitle = ...` đến `return { id, slug, action: "added" ... }` (dòng 873-888) bằng:

```ts
    const finalTitle = title ?? deriveTitle(text);
    // The text goes to disk first (under a temporary name), then the rows, then the rename to text/<id>.txt: a failure in
    // between is undone here, and a crash leaves at worst a `.new-*` file or (in the tiny window after the transaction) a chapter
    // without its text file (spec 2026-12-04-dot1, CB-05).
    const tmp = await this.stageText(slug, text);
    let id: number;
    let jobId: number | null;
    try {
      ({ id, jobId } = this.db.tx(() => {
        const position = (this.db.get("SELECT COUNT(*) AS n FROM chapters WHERE story_id = ?", story.id)!.n as number) + 1;
        const id = this.db.run(
          "INSERT INTO chapters (story_id, position, title, source_url, text_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
          story.id, position, finalTitle, p.sourceUrl || null, hash, this.now(), this.now(),
        ).id;
        return { id, jobId: this.settingsRow().auto_job ? this.addToAutoJob(id) : null };
      }));
    } catch (e) {
      await this.doRm(tmp).catch(() => {});
      throw e;
    }
    try {
      await this.doRename(tmp, this.textPath(slug, id));
    } catch (e) {
      this.db.tx(() => {
        this.db.run("DELETE FROM job_items WHERE chapter_id = ?", id);
        this.db.run("DELETE FROM chapters WHERE id = ?", id);
        this.db.run("DELETE FROM jobs WHERE id NOT IN (SELECT DISTINCT job_id FROM job_items) AND status IN ('cho','dang-chay','tam-dung')");
      });
      await this.doRm(tmp).catch(() => {});
      throw e;
    }
    return { id, slug, action: "added" as const, jobId, warnings };
```
  Kiểm: `randomUUID` đã import (`library.ts:3`). Câu `DELETE FROM jobs ...` y hệt `deleteStory` (dòng 683) nhưng áp dụng cho mọi job rỗng đang chờ: an toàn vì job rỗng không có việc gì; nếu có một job `manual` rỗng do người dùng vừa tạo mà chưa thêm gì, nó cũng bị dọn, hành vi chấp nhận được (cùng quy tắc `deleteStory`).
- [ ] 6.5 Chạy: `npx vitest run src/core/library` xanh; chạy thêm `npx vitest run src/cli src/main` (hai nơi gọi `addChapter` qua CLI/IPC) xanh; `npm run typecheck`.
- [ ] 6.6 Đột biến tay: bỏ dòng `DELETE FROM job_items` trong nhánh bù trừ thì test 2 phải đỏ; khôi phục.
- [ ] 6.7 Commit: `git commit -am "fix: addChapter ghi tệp văn bản trước, bù trừ đủ khi lỗi (không còn job_items mồ côi)"`.

Xong khi: 6.5 xanh; 6.2 và 6.6 đỏ đúng lý do.

---

## Task 7: E2E-03, tài liệu CI và AGENTS.md

Bot không sửa `.github/workflows/`. Tạo tài liệu để người dán.

- [ ] 7.1 Tạo `docs/ci-e2e-app.md` theo mẫu `docs/ci-installer.md`: đoạn mở đầu nêu bot không sửa được workflow nên cần người có quyền dán; sau đó hai khối YAML.

Khối 1, job mới thêm vào `jobs:` của `.github/workflows/ci.yml` (cùng cấp với `check`):

```yaml
  e2e-app:
    # End-to-end with real Electron under Xvfb (scripts/e2e/app.mjs). Linux only: one run is about a minute.
    runs-on: ubuntu-latest
    timeout-minutes: 15
    env:
      # The app tests launch Electron, so (unlike `check`) the binary must be downloaded.
      ELECTRON_SKIP_BINARY_DOWNLOAD: "0"
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version-file: .nvmrc
          cache: npm
      - run: npm ci --no-audit --no-fund
      - run: npm run build:cli
      - run: npm run build:app
      # N2A_PROVIDER=fake is set by the script itself; --no-sandbox is added on Linux by app.mjs.
      - run: xvfb-run -a npm run test:e2e:app
```
Khối 2, một dòng thêm vào job `check` hiện có (cùng cấp với `runs-on`): `timeout-minutes: 30`.

  Trong tài liệu nêu rõ: (a) job này chưa chạy thử trên runner thật; (b) `paths-ignore` của workflow đã bỏ `docs/**`, đúng ý; (c) nếu Electron thiếu thư viện hệ thống trên `ubuntu-latest`, thêm bước `sudo apt-get install -y libgbm1 libnss3 libasound2t64` (tên gói chỉ là gợi ý, kiểm theo lỗi thật); (d) có thể thêm `permissions: contents: read` (CB-06, ngoài phạm vi đợt này).
- [ ] 7.2 Cập nhật `AGENTS.md`:
  - Dòng "Kept voice" mô tả `pending_deletes`: thêm câu "A pending path is only deleted while nothing alive uses it (`Library.pendingState`): a story with that slug, or a chapter whose file name matches, drops the row instead; a slug waiting in `pending_deletes` or still on disk is never given to a new story."
  - Dòng "App (phase 3a)": khi người đã dán job xong thì đổi "CI does not run it yet (workflow files are not editable by the bot)" thành "CI runs it in the `e2e-app` job"; nếu chưa dán thì đổi thành "CI does not run it yet; the job to paste is in `docs/ci-e2e-app.md` (workflow files are not editable by the bot)".
  - Dòng "Validation": nhắc `vitest.setup.ts` đặt `HOME` v.v. về thư mục tạm cho mọi test.
- [ ] 7.3 Nếu `docs/thiet-ke-he-thong.md` mô tả luồng `addChapter`/`setStory`/`deleteStory`, thêm một dòng về thứ tự mới (tìm bằng `grep -n "pending_deletes\|addChapter\|setStory" docs/thiet-ke-he-thong.md`); nếu không có thì bỏ qua.
- [ ] 7.4 Commit: `git add docs/ci-e2e-app.md AGENTS.md docs/thiet-ke-he-thong.md && git commit -m "docs: job CI cho e2e app (cần dán tay) và ghi chú pending_deletes"`.

Xong khi: tài liệu có YAML dán được; AGENTS.md khớp thực tế; phần "Việc phải làm tay" đầu plan được gửi cho chủ dự án.

---

## Task 8: Kiểm cuối

- [ ] 8.1 Toàn bộ đường CI cục bộ: `N2A_OUT_DIR=$(mktemp -d) npm run check`. Kỳ vọng: typecheck, vitest (khoảng 585 + 1 + 5 + 2 + 2 + 3 + 2 test mới ≈ 600), build CLI, build app, smoke đều xanh.
- [ ] 8.2 TU-01 với cấu hình thật: `HOME="$S/home" XDG_CONFIG_HOME= N2A_OUT_DIR=$(mktemp -d) npm run check` (với `$S` của bước 0.4) xanh, và `ls "$S/home/.config/n2a"` chỉ còn `config.json` nguyên vẹn (`diff` với bản đã ghi).
- [ ] 8.3 e2e: `npm run build:cli && npm run build:app && xvfb-run -a npm run test:e2e:app` xanh; `npm run test:e2e` xanh.
- [ ] 8.4 `git status` sạch; `git diff main --stat` chỉ gồm: `vitest.setup.ts`, `vitest.config.ts`, `tsconfig.json`, `src/core/test-env.test.ts`, `src/core/library/data-safety.test.ts`, `src/core/library/library.ts`, `scripts/e2e/app.mjs`, `docs/ci-e2e-app.md`, `AGENTS.md` (và `docs/thiet-ke-he-thong.md` nếu có sửa), cùng test cũ buộc phải sửa ở 1.7 và 3.6 (nếu có, ghi lý do từng cái trong PR).
- [ ] 8.5 Mô tả PR: liệt kê bảng xác minh (spec mục 3), các thay đổi hành vi nhìn thấy được (slug tự sinh nhảy `-2` khi slug cũ đang chờ xoá; `--slug` trùng thư mục còn trên đĩa bị từ chối; `addChapter` có thêm bước rename), phần việc làm tay, và các câu hỏi mở (spec mục 8).

## Tự kiểm plan (đã làm)

- Mỗi ID trong phạm vi có task: FT-08/CB-01 (3), CB-02 (4), CB-03 (5), CB-05 (6), TU-01 (1), E2E-01/02 (2), E2E-03 (7 + việc làm tay).
- Test hồi quy đều có bước "thấy đỏ" kèm lý do kỳ vọng, và bước đột biến để chắc test canh đúng chỗ.
- Hạn chế đã biết: mã trong plan chưa được chạy (buổi này chỉ viết tài liệu); các lệnh/đoạn mã đã đối chiếu với chữ ký trong code thật nhưng người thi hành cần sửa vặt (tên import, kiểu TypeScript) và phải giữ nguyên ý. Nếu một test đỏ vì lý do khác lý do nêu, dừng và sửa test trước khi sửa mã sản phẩm.
