# Giai đoạn 7b — Video ghép (nghe thử, tăng tốc, kiểm trên Windows) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Người dùng nghe thử được 30 giây bản trộn ngay trong hộp "Tạo video", và video 4 giờ dựng xong trong ≤ 5 phút trên Windows thật.

**Architecture:**
- `core/media/video.ts` thêm `renderMixPreview`: dùng lại `audioGraph` của job, chỉ một chương, ghi mp3 ra stdout.
- `core/library/video.ts` thêm `previewMix`: kiểm bản trộn, chép mp3 của chương vào `.work/preview-<uuid>/`, gọi `renderMixPreview`, rồi xoá thư mục.
- API trả `{ dataUrl }` như `previewVoice`. Renderer phát bằng `useSamplePlayer`.
- `renderVideo` dùng `-aac_coder fast`, vì mã hoá AAC là nút thắt.

**Tech Stack:** TypeScript, ffmpeg (`ffmpeg-static`: 7.0.2 trên Linux, 6.1.1 trên Windows), Electron, React, Vitest, Playwright (e2e flows).

**Spec:** [docs/superpowers/specs/2026-12-14-giai-doan-7-video-ghep-design.md](../specs/2026-12-14-giai-doan-7-video-ghep-design.md), mục 4.6. Đọc spec trước.

## Số đo làm căn cứ (2026-12-16, WSL2, 16 luồng, ffmpeg 7.0.2)

Kịch bản của spec: 20 chương × 12 phút, 2 video nguồn, 1 âm thanh nền, tổng 14.428,5 giây.

| Cấu hình | Thời gian |
|---|---|
| Như code hiện tại (giọng + nền) | 215,8 giây |
| Thêm tiếng gốc của video | 219,7 giây |
| Bỏ `alimiter` | 214,5 giây |
| **Thêm `-aac_coder fast`** | **110,8 giây** |

Riêng đoạn tiếng 12 phút: bộ lọc 1,4 giây, bộ lọc cộng AAC mặc định (`twoloop`) 11,5 giây, cộng AAC `fast` 6,1 giây. Dung lượng không đổi (cùng 160 kbit/s). Đây là số trên WSL với tiếng ồn giả, không thay cho phép đo trên Windows ở cuối plan.

## Global Constraints

- Không đổi schema (vẫn là **12**).
- `PREVIEW_S = 30` (giây), export từ `src/core/media/video.ts`. Nghe thử dài `min(30, độ dài chương)`.
- Nghe thử dùng **chương đầu tiên trong `ready`** của khoảng, và đúng chuỗi lọc `audioGraph` của job. Không viết chuỗi lọc thứ hai.
- `OUT_AUDIO_KBPS = 160`, `MIX_RATE = 48000` giữ nguyên.
- Âm lượng là số nguyên 0..200, bước 5.
- Nghe thử không tạo job, không ghi DB (kể cả `stories.video_mix`), không phát `changed`.
- `core/media` không import `core/library`. `core/library` không import Electron. Không sửa CSP.
- Không commit file media: test tạo bằng `makeMedia`. Test phải chạy được trên Windows (không gọi `cat`, `cp`…).
- Chữ hiện cho người dùng bằng tiếng Việt.

## Review Focus

1. **Kéo thanh âm lượng hoặc bấm liên tiếp khi đang tạo bản nghe thử.** Mong đợi: bản cũ bị huỷ, không phát muộn, không hiện thông báo lỗi. Test ở Task 3 (huỷ theo `requestId`) và Task 4 (e2e).
2. **Chương đầu ngắn hơn 30 giây.** Mong đợi: bản nghe thử dài bằng chương, không có đuôi im lặng. Test ở Task 2.
3. **Chưa chọn video nguồn nhưng "Tiếng video" > 0.** Mong đợi: vẫn nghe được giọng và nền. Test ở Task 2.
4. **File của tài nguyên đã chọn bị xoá khỏi đĩa.** Mong đợi: lỗi tiếng Việt, không lộ `ENOENT` hay đường dẫn. Test ở Task 2.
5. **Đường dẫn thư viện có `'`, khoảng trắng, chữ tiếng Việt.** Mong đợi: nghe thử chạy được. Test ở Task 2.

---

### Task 1: Mã hoá tiếng nhanh gấp đôi và test hiệu năng đúng kịch bản

**Files:**
- Modify: `src/core/media/video.ts` (`renderVideo`)
- Test: `src/core/media/render.test.ts`

**Interfaces:**
- Produces: `OUT_AAC_ARGS: readonly string[]`, bằng `["-c:a", "aac", "-aac_coder", "fast", "-b:a", "160k", "-ar", "48000", "-ac", "2"]` (dựng từ `OUT_AUDIO_KBPS` và `MIX_RATE`).

- [ ] **Step 1: Viết test hỏng** trong `render.test.ts`:
  ```ts
  test("the mix is encoded with the fast AAC coder", () => {
    expect(OUT_AAC_ARGS.join(" ")).toBe("-c:a aac -aac_coder fast -b:a 160k -ar 48000 -ac 2");
  });
  ```
- [ ] **Step 2: Chạy** `npx vitest run src/core/media/render.test.ts`. Mong đợi: FAIL (`OUT_AAC_ARGS` chưa có).
- [ ] **Step 3: Thêm `OUT_AAC_ARGS`** và cho `renderVideo` dùng nó thay các cờ đang viết thẳng. Comment nêu lý do: mã hoá AAC chiếm gần hết thời gian dựng, `fast` nhanh gần gấp đôi ở cùng bitrate. Không đổi `normalizeVideo` và `normalizeSound`.
- [ ] **Step 4: Thay test `perf: one hour of 60 chapters`** bằng `perf: 4 hours, 20 chapters, 2 videos, 1 sound`:
  - vẫn `test.skipIf(!process.env.N2A_PERF)`, timeout `1_200_000`;
  - 20 chương × 720 giây: tạo một mp3 bằng `makeMedia`, nhân bản bằng `copyFileSync` (không dùng `cat`);
  - 2 video nguồn 60 giây qua `normalizeVideo`, 1 âm thanh nền 120 giây qua `normalizeSound`, âm lượng `vol`;
  - in `perf: 4h video rendered in <s> s`, và `expect(seconds).toBeLessThanOrEqual(300)`.
- [ ] **Step 5: Chạy** `npx vitest run src/core/media`, rồi `N2A_PERF=1 npx vitest run src/core/media/render.test.ts -t perf --disable-console-intercept`. Mong đợi: PASS; ghi con số vào mô tả PR.
- [ ] **Step 6: Commit** `perf(media): mã hoá tiếng video ghép bằng AAC fast, đo đúng kịch bản 4 giờ`.

---

### Task 2: Dựng bản nghe thử trong core

**Files:**
- Modify: `src/core/media/video.ts`, `src/core/library/video.ts`, `src/core/library/index.ts` (export `previewMix`)
- Test: `src/core/media/render.test.ts`, `src/core/library/video-job.test.ts`

**Interfaces:**
- Consumes: `audioGraph`, `loopList`, `runTool`, `classify`, `assetDir`.
- Produces:
  - `renderMixPreview(tools: FfmpegTools, o: { workDir: string; chapter: { file: string; durationMs: number }; videos: { path: string; durationS: number }[]; sounds: { path: string; durationS: number }[]; volume: RenderInput["volume"] }, signal?: AbortSignal): Promise<Buffer>`;
  - `previewMix(lib: Library, slug: string, o: { from: number; to: number; mix: VideoMix }, p: { tools: FfmpegTools; signal?: AbortSignal }): Promise<{ data: Buffer; position: number; title: string }>`;
  - hàm nội bộ `checkMix(lib, mix): void` tách từ `createVideoJob`: hai lỗi "Âm lượng phải từ 0 đến 200." và "Tài nguyên #N chưa sẵn sàng.". `createVideoJob` gọi nó, giữ nguyên thứ tự và câu chữ lỗi hiện có.

- [ ] **Step 1: Viết test hỏng cho `renderMixPreview`** trong `render.test.ts` (ghi Buffer ra file rồi đọc bằng `probe`):
  - `test("a long chapter gives 30 s of mp3")`: chương 40 giây, có nền. Codec `mp3`, `|duration − 30| < 0.2`.
  - `test("a chapter shorter than 30 s gives its own length")`: chương 5 giây. `|duration − 5| < 0.2`.
  - `test("original > 0 without any source video still renders")`: `videos: []`, `original: 50`. `|duration − 5| < 0.2`.
  - `test("preview works in a path with ' and Vietnamese letters")`: thư mục `Hà'n Việt`, có cả video và nền.
- [ ] **Step 2: Chạy** `npx vitest run src/core/media/render.test.ts`. Mong đợi: FAIL.
- [ ] **Step 3: Cài đặt `renderMixPreview`.**
  - `ms = Math.min(chapter.durationMs, PREVIEW_S * 1000)`; gọi `audioGraph({ chapters: 1, durationsMs: [ms], gapMs: 0, … })`.
  - `audioGraph` đánh số đầu vào là 0 = video, 1 = nền, rồi tới chương. Khi `videos` rỗng hoặc `original = 0` thì đầu vào 0 là `-f lavfi -i anullsrc=r=48000:cl=stereo`, và truyền `original: 0`.
  - Danh sách lặp ghi vào `workDir` (`video.list`, `sound.list`). Chuỗi lọc ngắn nên truyền thẳng bằng `-filter_complex`, không cần `graphOptionOf`.
  - Đầu ra: `-map [mix] -c:a libmp3lame -b:a 160k -t <ms/1000> -f mp3 pipe:1`. Trả Buffer của `runTool`. Buffer rỗng thì ném `FfmpegError("Không tạo được bản nghe thử.")`.
- [ ] **Step 4: Chạy lại** lệnh ở Step 2. Mong đợi: PASS.
- [ ] **Step 5: Viết test hỏng cho `previewMix`** trong `video-job.test.ts` (dùng `setup()` có sẵn):
  - `test("previewMix uses the first ready chapter and leaves nothing behind")`: khoảng 1–3; `position === 1`, `data.length > 0`; không có mục `preview-*` trong `.work`; số dòng `jobs` không đổi; `stories.video_mix` vẫn `NULL`.
  - `test("previewMix works without a source video")`: `videos: []`.
  - `test("previewMix refuses a bad volume, an asset not ready, and a range with no audio")`: lần lượt "Âm lượng phải từ 0 đến 200.", "Tài nguyên #9999 chưa sẵn sàng.", "Không có chương nào có audio trong khoảng này.".
  - `test("previewMix reports a missing file in Vietnamese")`: xoá file của tài nguyên nền trong `_assets/sound/`, dòng DB giữ nguyên. Mong đợi `InputError("Không tìm thấy file của tài nguyên \"nhac\".")`.
  - `test("an aborted previewMix removes its folder")`: `AbortController` đã abort trước khi gọi; hàm reject, không còn `preview-*`.
- [ ] **Step 6: Chạy** `npx vitest run src/core/library/video-job.test.ts`. Mong đợi: FAIL.
- [ ] **Step 7: Cài đặt `previewMix`.** Thứ tự:
  1. `checkMix`, rồi kiểm khoảng chương như `createVideoJob` ("Khoảng chương không hợp lệ."), rồi `classify`. Chương cần audio trong khoảng **không** chặn nghe thử.
  2. Lấy đường dẫn và độ dài tài nguyên từ bảng `assets`. Thiếu file thì báo lỗi như Step 5.
  3. Tạo `.work/preview-<randomUUID()>/`, chép mp3 của chương vào `c.mp3`. Phải chép vì trên Windows file đang mở sẽ chặn worker đổi tên. `copyFile` gặp `ENOENT` thì ném `InputError("Không tìm thấy file audio của chương N.")`.
  4. Gọi `renderMixPreview`. `finally` xoá thư mục.

  App chết giữa chừng thì không cần thêm gì: `sweepWork` xoá ngay mọi thư mục không phải id chương trong `.work`.
- [ ] **Step 8: Chạy** `npx vitest run src/core/library src/core/media src/boundaries`. Mong đợi: PASS.
- [ ] **Step 9: Commit** `feat(library): dựng bản nghe thử 30 giây của video ghép`.

---

### Task 3: Lệnh IPC `previewMix`

**Files:**
- Modify: `src/main/api.ts`, `src/main/controller.ts` (`READS`)
- Test: `src/main/controller.test.ts` (trong `describe("video")`)

**Interfaces:**
- Consumes: `previewMix` (Task 2), `withAbort`, `cancelAi`, `videoMix`.
- Produces: `previewMix(requestId: string, slug: string, o: { from: number; to: number; mix: VideoMix }): Promise<{ dataUrl: string; position: number; title: string }>`, với `dataUrl` là `data:audio/mpeg;base64,…`. Huỷ bằng `cancelAi(requestId)` có sẵn.

- [ ] **Step 1: Mở rộng test** `createVideoJob through the API …`, ngay sau bước `videoPreview` và trước khi tạo job:
  ```ts
  const heard = await call("previewMix", "r1", "truyen-a", { from: 1, to: 2, mix });
  expect(heard).toMatchObject({ position: 1 });
  expect(heard.dataUrl.startsWith("data:audio/mpeg;base64,")).toBe(true);
  expect(events.filter((e) => e.type === "changed")).toEqual([]);
  const first = ctl.invoke("previewMix", ["r2", "truyen-a", { from: 1, to: 2, mix }]);
  const second = ctl.invoke("previewMix", ["r2", "truyen-a", { from: 1, to: 2, mix }]);
  expect((await first).ok).toBe(false);
  expect((await second).ok).toBe(true);
  ```
  Chuyển dòng khai báo `mix` lên trước đoạn này.
- [ ] **Step 2: Chạy** `npx vitest run src/main/controller.test.ts -t video`. Mong đợi: FAIL.
- [ ] **Step 3: Cài đặt** trong `api.ts`, cạnh `videoPreview`: kiểm `o` là object như `createVideoJob`, bọc bằng `withAbort`, lấy ffmpeg từ `c.deps.libraryOptions().tools` (không có thì `ProcessingError("Chưa cấu hình ffmpeg.")`). Thêm `"previewMix"` vào `READS`: thiếu dòng này thì hộp "Tạo video" nạp lại sau mỗi lần nghe thử. Sửa comment của `aborts` và `cancelAi` cho biết chúng cũng dùng cho nghe thử.
- [ ] **Step 4: Chạy** lại lệnh ở Step 2 và `npm run typecheck`. Mong đợi: PASS.
- [ ] **Step 5: Commit** `feat(app): lệnh nghe thử bản trộn video`.

---

### Task 4: Nút nghe thử và sửa lỗi nhỏ của hộp "Tạo video"

**Files:**
- Modify: `src/renderer/src/VideoDialog.tsx`, `src/renderer/src/view.ts`, `src/renderer/src/kit.tsx` (`MenuButton`), `scripts/e2e/flows/video.mjs`
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: `api.previewMix`, `api.cancelAi`, `useSamplePlayer` (`sample.ts`).
- Produces:
  - `assetHint(chosen: number[], assets: { id: number; state: string }[]): string | null` trong `view.ts`;
  - `MenuButton` nhận thêm prop `disabled?: boolean`.

- [ ] **Step 1: Viết test hỏng** cho `assetHint` trong `view.test.ts`:
  ```ts
  const a = [{ id: 1, state: "san-sang" }, { id: 2, state: "dang-xu-ly" }, { id: 3, state: "loi" }];
  expect(assetHint([1], a)).toBeNull();
  expect(assetHint([1, 2], a)).toBe("Đang chờ tài nguyên chuẩn hoá xong.");
  expect(assetHint([2, 3], a)).toBe("Có tài nguyên bị lỗi. Bỏ nó khỏi danh sách hoặc thử lại trong tab Tài nguyên.");
  expect(assetHint([2, 9], a)).toBe("Có tài nguyên đã bị xoá khỏi kho. Bỏ nó khỏi danh sách.");
  ```
  Thứ tự ưu tiên: đã xoá, rồi lỗi, rồi đang chờ.
- [ ] **Step 2: Chạy** `npx vitest run src/renderer/src/view.test.ts`. Mong đợi: FAIL. Cài đặt `assetHint`, chạy lại. Mong đợi: PASS.
- [ ] **Step 3: Nút nghe thử** trong `VideoDialog.tsx`, bên trái hàng nút cuối, trước "Huỷ":
  - Chữ: "Nghe thử 30 giây"; đang phát thì "Dừng". Icon như `ProviderDialog`: `Play`, `LoaderCircle` quay khi đang tạo, `Square` khi đang phát.
  - Bật khi: khoảng hợp lệ, `preview` khớp khoảng đang nhập, `preview.ready.length > 0`, có `mix`, và `allReady`. Không cần video nguồn, không bị chặn bởi `needAudio`.
  - Mỗi lần mở hộp dùng một `requestId` cố định (`crypto.randomUUID()` trong `useRef`), nên bấm lại sẽ huỷ bản trước ở main. Thêm biến đếm lượt như `listen` của `ProviderDialog` để bỏ kết quả và lỗi của lượt cũ.
  - Khi `mix`, khoảng chương hoặc `slug` đổi, và khi hộp đóng: tăng biến đếm, `player.stop()`, `api.cancelAi(requestId)`. Như vậy tiếng đang nghe luôn khớp với thanh trượt.
  - `title` của nút: "Nghe 30 giây đầu của chương đầu tiên trong khoảng, với âm lượng đang chọn".
- [ ] **Step 4: Sửa ba lỗi để lại từ PR #21:**
  - "Tạo audio N chương" bấm đôi tạo hai job: thêm state `makingAudio`, khoá nút từ lúc bấm tới khi lệnh trả về **và** `preview` được nạp lại.
  - Chọn từ "Từ kho" trước khi `mix` tải xong bị mất: `MenuButton` nhận `disabled={!mix}`.
  - Gợi ý sai khi tài nguyên bị xoá: thay dòng "Đang chờ tài nguyên chuẩn hoá xong." bằng `assetHint(chosen, assets)`, chỉ tính khi `assets` đã tải.
- [ ] **Step 5: E2e** trong `video.mjs`, sau khi chọn video và nền, trước khi bấm tạo:
  - bấm "Nghe thử 30 giây", chờ nút "Dừng" hiện (tối đa 15 giây), `ok(true, "nghe thử phát được")`;
  - đổi thanh "Giọng đọc" (`focus` rồi phím `ArrowRight`), chờ nút trở lại "Nghe thử 30 giây", `ok(true, "đổi âm lượng thì dừng nghe thử")`;
  - kiểm không có thông báo lỗi nào hiện, và không còn `preview-*` trong `.work`.
- [ ] **Step 6: Chạy** `npm run check`, rồi `xvfb-run -a npm run test:e2e:flows`. Mong đợi: tất cả xanh.
- [ ] **Step 7: Commit** `feat(app): nghe thử 30 giây và sửa lỗi nhỏ ở hộp Tạo video`.

---

### Task 5: Tài liệu

**Files:**
- Modify: `docs/ROADMAP.md`, `AGENTS.md`, `docs/thiet-ke-he-thong.md`

- [ ] **Step 1: ROADMAP.**
  - 6b và 7a: "✅ Xong" kèm PR #20 (2026-12-15) và PR #21 (2026-12-16); sửa bảng "Đang ở đâu", ngày cập nhật, dòng `test:network` vẫn để mở.
  - 7b: đánh dấu "Nghe thử 30 giây"; thêm và đánh dấu dòng tăng tốc kèm số đo của Task 1. Hai dòng kiểm trên Windows và VLC/MPC-HC **để mở**. Trạng thái 7b: "Làm xong phần code, chờ kiểm trên Windows".
  - Thêm một dòng vào nhật ký định hướng.
- [ ] **Step 2: AGENTS.md và `thiet-ke-he-thong.md`** (mục 11): `previewMix`, `renderMixPreview`, `OUT_AAC_ARGS` và lý do, `.work/preview-<uuid>/`. Bỏ câu "Phase 7b … is not done".
- [ ] **Step 3: Xoá plan 6b và 7a** (`git rm`), theo quy ước "plan đã chạy xong được xoá", và sửa các link trỏ tới chúng trong ROADMAP và `thiet-ke-he-thong.md` thành "plan đã xoá sau PR #20/#21 (xem lịch sử git)". Kiểm: `grep -rn 'giai-doan-6b-dong-bo-nguon.md\|giai-doan-7a-video-ghep.md' docs AGENTS.md README.md` chỉ còn khớp trong chính plan này.
- [ ] **Step 4: Chạy** `npm run check`. Mong đợi: xanh.
- [ ] **Step 5: Commit** `docs(7b): cập nhật roadmap và tài liệu`.

---

## Nghiệm thu tay trên Windows (người dùng làm, không phải task của agent)

Làm với bộ cài từ artifact của workflow `Installer` trên PR 7b. Giai đoạn 7 chỉ đóng khi cả bốn mục đạt.

- [ ] **Tốc độ:** hàng chờ trống, tạo video khoảng 4 giờ (20 chương, 2 video nguồn, 1 âm thanh nền), bấm giờ từ lúc job chạy tới lúc xong. Đạt khi ≤ 5 phút. Ghi thời gian và CPU vào ROADMAP.
- [ ] **VLC và MPC-HC:** tên mốc chương hiện đúng, nhảy mốc đúng chỗ, tua tới giữa và cuối video mượt, phụ đề khớp ở chương cuối.
- [ ] **Tai nghe:** không có tiếng nổ hay khoảng hụt ở chỗ nối chương, chỗ nối hai video nguồn và chỗ âm thanh nền quay vòng. Chất lượng giọng với AAC `fast` chấp nhận được.
- [ ] **Nghe thử:** âm lượng nghe thử giống video thật.

Nếu tốc độ không đạt: bước tiếp theo là chia phần tiếng thành nhiều đoạn mã hoá song song rồi ghép. Việc đó cần plan riêng, không làm trước khi có số đo.

## Ngoài phạm vi

- Race ghi đè bản sửa tay khi đồng bộ (6b, `applySyncedText`) và `npm run test:network`: khác hệ con, làm riêng.
- Các finding nhỏ còn lại của PR #21 không nằm trong hộp "Tạo video".
