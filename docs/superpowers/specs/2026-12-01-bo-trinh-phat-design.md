# Bỏ trình phát trong app, thêm nút mở thư mục video

Ngày: 2026-12-01 · Thay thế phần trình phát của [giai đoạn 3b](2026-11-30-n2a-phase-3b-design.md) và mục "Trình phát" ở roadmap §5.7.

## Mục đích

Người dùng nghe video `.mp4` bằng trình phát khác (VLC, MPC…). App chỉ còn lo quản lý truyện: tạo, sắp xếp, sửa chương và tạo media. Trình phát trong app làm app phình to mà không được dùng.

## Mục tiêu / Không làm / Phản mục tiêu

- **Mục tiêu:** gỡ toàn bộ trình phát (giao diện, main, core, dữ liệu). Thêm **một** nút ở màn hình truyện để mở thư mục chứa media của truyện (`<thư viện>/<slug>/out/`) trong trình quản lý file của hệ điều hành.
- **Không làm:** mở từng file video, gọi trình phát ngoài, tạo playlist, nhớ chỗ nghe.
- **Phản mục tiêu:** đổi cách tạo `.mp4`/`.srt` hay cấu trúc thư mục `out/`. Người dùng cần những file này y như hiện nay.

## Các hướng đã cân nhắc

1. **Gỡ hết, kể cả bảng `listen_positions` bằng migration mới** ✅ (người dùng chọn). Không còn code hay dữ liệu thừa. Vị trí nghe đã lưu sẽ mất, nhưng không còn chỗ nào dùng tới.
2. Gỡ code, giữ bảng: không phải thêm migration, nhưng để lại một bảng không ai đọc.
3. Chỉ ẩn trình phát khỏi giao diện: dễ lùi lại, nhưng đi ngược mục đích làm app gọn.

## Thiết kế

**Gỡ bỏ:**
- Renderer: `Player.tsx`, `PlayerProvider` trong `App.tsx`, nút "▶ Nghe" trên chương và nút "Nghe tiếp" trong `StoryScreen.tsx`, CSS của trình phát, CSP/`index.html` nếu chỉ phục vụ `n2a-media:`.
- Main: mục khay "Phát / Dừng" (`toggle-play` trong `tray-model.ts`, `index.ts`, sự kiện `{ type: "toggle-play" }` trong `shared/ipc.ts`), `media.ts` (+ test), đăng ký giao thức `n2a-media` trong `index.ts`, `backgroundThrottling: false`, bước chặn `close` để flush, `controller.flushPlayer`/`positionSaved`, sự kiện `{ type: "flush" }` trong `shared/ipc.ts`, các lệnh `playInfo`, `adjacentChapter`, `resume`, `savePosition`, `playerIdle` (trong `api.ts` và danh sách tên lệnh ở `controller.ts`), preload nếu có phần riêng.
- Core: `player.ts` (+ test), `listen.test.ts`, các hàm `playItems`, `playInfo`, `mediaPath`, `adjacentChapter`, `savePosition`, `resumeFor` trong `library.ts`, phần dời chỗ nghe trong `deleteChapter`, `subtitles/vtt.ts` và test của nó.
- Dữ liệu: thêm bước cuối vào `MIGRATIONS` trong `store.ts`: `DROP TABLE IF EXISTS listen_positions;`. Không sửa bước cũ.
- E2E (`scripts/e2e/app.mjs`): bỏ phần kiểm tra trình phát.

**Thêm:**
- Nút **"Mở thư mục video"** trên thanh công cụ màn hình truyện (chỗ nút "Nghe tiếp" cũ).
- Lệnh `openStoryFolder(slug)` trong `api.ts`. Core trả đường dẫn `outDir(slug)`. Việc mở do một phụ thuộc được tiêm vào controller (giống `dialogs`) thực hiện, để `controller`/`api` vẫn không phụ thuộc Electron. `index.ts` cài bằng `shell.openPath`. Test controller dùng bản giả để kiểm tra đúng đường dẫn được mở.
- *(quyết định của Claude)* Thư mục `out/` chưa có (truyện chưa có video): tạo thư mục rồi mở, thay vì báo lỗi.
- *(quyết định của Claude)* `shell.openPath` trả về chuỗi lỗi khác rỗng: báo lỗi cho người dùng bằng thông báo tiếng Việt như các lỗi khác.

**Tài liệu:** cập nhật `AGENTS.md` (bỏ mô tả 3b về `n2a-media` và `listen_positions`), roadmap §5.7 và bảng giai đoạn (3b: "đã bỏ, xem spec này"), `docs/thiet-ke-he-thong.md` (schema và module), thêm ghi chú "đã bị thay thế" ở đầu spec 3b, và bỏ "Phát/Dừng" khỏi menu khay trong spec 3c.

## Để lại cho người xây dựng

- Gỡ theo thứ tự nào, chia commit ra sao.
- Tên lệnh, nhãn nút cụ thể (giữ tiếng Việt).
- `npm run check` phải xanh. Test ranh giới `src/boundaries/repo.test.ts` vẫn phải đạt.
