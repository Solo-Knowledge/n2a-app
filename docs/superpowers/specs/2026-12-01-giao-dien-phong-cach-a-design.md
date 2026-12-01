# Làm lại giao diện app theo phong cách A ("Đêm đọc truyện")

Ngày: 2026-12-01 · Liên quan: [Roadmap §5.7](2026-11-30-n2a-roadmap-design.md) · [Giai đoạn 3a](2026-11-30-n2a-phase-3a-design.md) · [Bỏ trình phát](2026-12-01-bo-trinh-phat-design.md) · Mockup: [2026-12-01-giao-dien-phong-cach-a-mockup.html](2026-12-01-giao-dien-phong-cach-a-mockup.html) (mở bằng trình duyệt)

Ký hiệu: phần không ghi chú là **quyết định của người dùng**; phần ghi *(quyết định của Claude)* là đề xuất người dùng chưa chốt riêng, người xây dựng có thể điều chỉnh nếu có lý do.

## 1. Mục đích

Giao diện hiện tại (`src/renderer/src/styles.css`, 61 dòng) chỉ dùng font hệ thống, gần như chỉ có trắng đen và một màu xanh, icon là emoji. Người dùng thấy nó **quá đơn giản** và muốn một phong cách có màu sắc rõ ràng, **thống nhất trên mọi màn hình**. Sau khi so sánh 4 hướng (A Đêm đọc truyện, B Thư phòng, C Lam ngọc, D Hoàng hôn) trên mockup, người dùng chọn **A, gồm cả bảng màu và bố cục**.

Từ 2026-12-01, app không còn trình phát (nghe bằng VLC/MPC). App chỉ quản lý truyện, chương, job và tạo media. Thiết kế này áp dụng cho app ở trạng thái đó.

## 2. Mục tiêu / Không làm / Phản mục tiêu

**Mục tiêu**
- Mọi màn hình của renderer theo phong cách A: Thư viện, Truyện, Job, Cài đặt, màn hình chọn thư viện (`Setup`), các hộp thoại (thêm/sửa truyện, sửa chương, xác nhận) và thông báo nổi.
- Bố cục mới: thanh điều hướng bên trái và ô "Đang chuyển thể" trong thanh bên (thay thanh trạng thái dưới cùng), lưới thẻ truyện 16:9, phần đầu màn Truyện có thumbnail, job hai cột.
- Icon SVG thay toàn bộ emoji và ký tự giả icon (`← ≡ 🗑 ⚠ ✓ ✗ ⟳ ✕`).
- Font Be Vietnam Pro đóng gói trong app, hiển thị đúng dấu tiếng Việt, không cần mạng.

**Không làm**
- **Chỉ có giao diện tối.** Bỏ chế độ sáng và bỏ việc theo chế độ sáng/tối của Windows. Màu vẫn gom thành biến CSS để sau này thêm bản sáng được.
- Không đổi logic, IPC, `core`, `preload`. Không thêm lệnh API mới. Ở `main` chỉ được đổi phần **giao diện cửa sổ** trong `src/main/index.ts` (xem §6.1). *(quyết định của Claude)*
- Không đổi thumbnail mặc định nền trắng chữ đen do n2a tự tạo: nó cũng là nền video mặc định, đổi nó là đổi đầu ra video. *(quyết định của Claude, người dùng không phản đối)*
- Không thêm framework UI (Tailwind, shadcn, Radix, CSS-in-JS) hay CSS module.
- Không làm hiệu ứng chuyển động cầu kỳ.

**Phản mục tiêu** (chạy được vẫn tính là thất bại)
- Mất hoặc đổi ý nghĩa một chức năng đang có: kéo thả đổi thứ tự chương (chuột và phím ↑ ↓), thả file `.txt` để thêm chương, chọn nhiều chương để tạo job, mọi nút hiện có.
- Mất khả năng dùng bàn phím: phải còn vòng focus nhìn thấy được, và nút chỉ có icon phải có `aria-label`.
- Trạng thái chỉ phân biệt bằng màu: mỗi trạng thái phải đi kèm icon và chữ.
- Chữ trên nền tối không đủ tương phản (dưới 4.5:1 với chữ thường).
- Font hay icon tải từ mạng: app phải chạy offline, và CSP hiện tại (`default-src 'self'`) giữ nguyên.

## 3. Ràng buộc

- Stack giữ nguyên: React 19, electron-vite, CSS thuần. Renderer chạy dưới CSP `default-src 'self'; script-src 'self'; img-src 'self' data:`, nên font phải nằm trong bundle (cùng origin), thumbnail vẫn là `data:` URL lấy từ `api.thumbnail`.
- Chữ trên giao diện bằng tiếng Việt (AGENTS.md).
- Test e2e `scripts/e2e/app.mjs` tìm phần tử theo vai trò và tên nút: `"+ Truyện"`, `"Thêm truyện"`, `"Tiếp tục"`, `"Mở thư mục video"`, nhãn `"Tên truyện"`, heading tên truyện, và class `.chapters .title`. Đổi tên nút hay class nào thì phải sửa test tương ứng. `npm run check` phải xanh, e2e app phải chạy được (`npm run build:cli && npm run build:app && npm run test:e2e:app`).
- Thumbnail truyện có tỉ lệ **16:9** (1280×720, `THUMB_WIDTH`/`THUMB_HEIGHT` trong `core/library/thumbnail.ts`). Mọi chỗ hiện thumbnail dùng khung 16:9, `object-fit: cover`.
- Chỉ dùng dữ liệu API hiện có trả về.
- **Tên truyện ở nơi API chỉ trả slug** *(quyết định của Claude)*. `queueStatus().current.story` và `job().items[].story` là slug. `jobs()` không có truyện. Renderer tra tên hiển thị bằng lệnh `overview()` đã có (slug → tên, cập nhật bằng `useLive` như các màn khác). Không tra được (truyện đã xoá) thì hiện slug. Danh sách job (cột trái) không hiện tên truyện, vì `jobs()` không có dữ liệu này: chỉ hiện số liệu của job.

## 4. Các hướng đã cân nhắc

| Hướng | Đánh giá |
|---|---|
| **1. Viết lại `styles.css` thành bộ biến màu/kích thước dùng chung, sửa markup trong các `*Screen.tsx` theo bố cục mới, thêm `lucide-react` và `@fontsource/be-vietnam-pro`** ✅ | Người dùng chọn. Ít phụ thuộc, logic không đổi, test e2e ít bị ảnh hưởng. CSS vẫn là một file chung, chấp nhận được với app ~1.000 dòng UI. |
| 2. Tailwind + shadcn/ui (Radix) | Có sẵn hộp thoại, focus chuẩn, nhưng thêm chuỗi công cụ build và nhiều phụ thuộc, phải viết lại cấu trúc mọi component. Quá nặng cho 5 màn hình của app một người dùng. |
| 3. CSS module theo từng component | Không lo trùng class, nhưng e2e dựa vào class (`.chapters .title`) phải đổi cách tìm, tách file nhiều mà lợi ích ít. |

Về phong cách, 4 hướng A–D được so trên cùng một bố cục (mockup ở `.superpowers/brainstorm/`, không commit). Người dùng chọn A. Các hướng B (sáng, nâu gỗ, có chân), C (xanh ngọc, san hô), D (tím mận, kính mờ) bị loại.

## 5. Ngôn ngữ thiết kế

### 5.1 Màu (token CSS trên `:root`)

Tên token do người xây dựng chọn. Giá trị đã được người dùng duyệt qua mockup:

| Vai trò | Giá trị |
|---|---|
| Nền app | `#0F0F23` |
| Nền thanh bên | `#0B0B1C` |
| Bề mặt (thẻ, danh sách, hộp thoại, ô nhập nền `#0F0F23`) | `#17172F` |
| Mục đang chọn / nav đang mở | `#1E1B4B`, kèm vạch trái 3px màu nhấn |
| Đường kẻ, viền, nền thanh tiến độ, nền chip | `#26264A` |
| Chữ chính / tiêu đề | `#E8E8F2` / `#FFFFFF` |
| Chữ phụ | `#9A9AB5` |
| Màu nhấn (nút chính, tiến độ, badge số) | `#F97316`; chữ trên nền nhấn `#1A0E05` |
| Chữ/link màu nhấn trên nền tối | `#FDBA74` |
| Có video / xong | `#4ADE80` |
| Lệch / mất file | `#FBBF24` |
| Lỗi / nút xoá | `#F87171` |
| Đang làm | chữ `#FDBA74` trên nền nhấn 16% |
| Chưa có / chờ | chữ phụ trên nền chip |
| Phần đầu màn Truyện | gradient `#1E1B4B → #2A1A3A → #3A1E22` |

`color-scheme: dark`. Nhãn trạng thái là dạng viên thuốc: chữ màu trạng thái trên nền cùng màu ~14% độ đậm, kèm icon.

### 5.2 Chữ

- Be Vietnam Pro (400, 500, 600, 700) qua `@fontsource/be-vietnam-pro`, import trong renderer. Fallback `"Segoe UI", system-ui, sans-serif`.
- Cỡ cơ sở 13–14px (app desktop, mật độ vừa). Tiêu đề màn hình 24px/700. Tiêu đề hộp thoại 18px. Chữ phụ 11.5–12px. Số dùng `tabular-nums`.

### 5.3 Hình khối và icon

- Nút: bo tròn hẳn (pill). Ba loại: chính (nền cam), thường (nền bề mặt, viền), nhạt (trong suốt). Nút nguy hiểm dùng chữ đỏ. Nút chỉ có icon thì vuông tròn, có `aria-label`.
- Thẻ, danh sách, hộp thoại: bo 12px (hộp thoại 16px), viền 1px `#26264A`.
- Ô nhập: nền `#0F0F23`, viền `#26264A`, bo 8px. Khi focus thì viền cam cộng vòng sáng cam 20%.
- Focus bàn phím (`:focus-visible`) trên mọi phần tử bấm được: vòng cam rõ ràng.
- Icon: `lucide-react`, nét 2px, cỡ 15px (12px trong chip). Ánh xạ gợi ý: Thư viện `BookOpen`/`Library`, Job `ListChecks`, Cài đặt `Settings`, quay lại `ArrowLeft`, kéo `GripVertical`, xoá `Trash2`, sửa `Pencil`, thêm `Plus`, mở thư mục `FolderOpen`, convert `Wand2`, có video `Check`, lệch `TriangleAlert`, lỗi `CircleX`, đang làm `LoaderCircle`, chờ `Clock`, tạm dừng/tiếp tục `Pause`/`Play`, đóng `X`, giọng `Mic`, tốc độ `Gauge`, nguồn `Link`, ảnh `Image`, upload `Upload`.
- Hiệu ứng: chuyển màu/viền khi rê chuột 150–200ms. Icon "đang làm" có thể xoay chậm. Tôn trọng `prefers-reduced-motion`. *(quyết định của Claude)*

## 6. Bố cục từng màn hình

Mockup đã duyệt là nguồn tham chiếu trực quan. Dưới đây là phần bắt buộc.

### 6.1 Khung app (`App.tsx`)

- Lưới hai cột: **thanh bên** rộng ~188px, nền `#0B0B1C`, và vùng nội dung cuộn riêng.
- Thanh bên, từ trên xuống: logo "n2a" (ô vuông cam + chữ), ba mục **Thư viện / Job / Cài đặt** (icon + chữ; mục đang mở có nền `#1E1B4B` và vạch cam; màn Truyện tính là Thư viện). Mục Job có badge số job đang chờ nếu > 0 (`queueStatus().pendingJobs`).
- Cuối thanh bên là **ô hàng chờ**, thay hoàn toàn `StatusBar` ở chân màn hình. Ô này hiện đúng các trạng thái `StatusBar` đang có:
  - đang chạy job: chấm xanh, "Đang chuyển thể", truyện · chương, thanh tiến độ `done/total`, "đoạn i/N · job #x". Bấm vào mở chi tiết job (như link hiện tại);
  - CLI đang chạy: như trên, kèm "CLI, từ hh:mm";
  - tạm dừng / dừng vì không gửi được tới dịch vụ đọc: chấm xám hoặc màu lệch, câu thông báo hiện tại (câu dài được xuống dòng);
  - có job chờ / hàng chờ trống: một dòng chữ phụ.
  - Nút **Tạm dừng / Tiếp tục** (pill viền, rộng hết ô) giữ đúng hành vi hiện tại.
- `StatusBar.tsx` được thay bằng component ô hàng chờ, giữ nguyên logic. Đổi tên hay giữ file do người xây dựng chọn.
- Thông báo nổi ở góc dưới phải: bề mặt tối, vạch trái màu theo loại (ok/warn/error), icon tương ứng.
- **Cửa sổ** (`src/main/index.ts`, ngoại lệ duy nhất ở `main`) *(quyết định của Claude)*: `nativeTheme.themeSource = "dark"` để thanh tiêu đề và menu của Windows cũng tối; `backgroundColor: "#0F0F23"` cho `BrowserWindow` để không chớp trắng khi mở; `minWidth`/`minHeight` đủ cho thanh bên và hai cột của màn Job (khoảng 960×600, người xây dựng chỉnh). Giữ khung cửa sổ native, không làm thanh tiêu đề tự vẽ.

### 6.2 Thư viện (`LibraryScreen.tsx`)

- Đầu trang: "Thư viện" (h1) · "N truyện" chữ phụ · nút "Convert chương chưa có video" (thường, icon `Wand2`) · nút chính **"+ Truyện"**.
- Lưới thẻ tự giãn (~3 cột ở 1280px, `auto-fill`, tối thiểu ~240px):
  - thumbnail 16:9 phía trên; góc trên trái có badge "⚠ N lệch" (màu lệch) nếu `outdated > 0`;
  - dưới: tên truyện (đậm, trắng), dòng "x/y chương có video" và bên phải "N lệch" hoặc "Đủ" (khi x = y > 0), thanh tiến độ x/y (xanh khi đủ, cam khi chưa).
  - Cả thẻ là một nút, bấm mở truyện. Rê chuột hoặc focus thì viền cam.
- Ô cuối lưới "Thêm truyện" viền nét đứt, làm cùng việc với nút "+ Truyện". *(quyết định của Claude)* Test e2e đang bấm `getByRole("button", { name: "Thêm truyện" })` để gửi hộp thoại, và cách tìm này khớp cả chuỗi con, nên sẽ trúng cả ô này. Sửa selector e2e thành `exact: true` (hoặc tìm trong `role="dialog"`). Không đổi chữ của ô.
- Trạng thái rỗng: câu hướng dẫn hiện có, căn giữa, kèm icon.
- Badge "Đang làm" (màu nhấn, icon `LoaderCircle`) trên thẻ của truyện có slug bằng `queueStatus().current.story`.

### 6.3 Truyện (`StoryScreen.tsx`)

- **Phần đầu** (khối gradient, bo 12px): thumbnail 16:9 rộng ~200px bên trái. Bên phải:
  - nút quay lại (icon `ArrowLeft`, `aria-label="Quay lại thư viện"`) + tên truyện (h1);
  - chip: giọng (thêm "(mặc định)" nếu kế thừa), tốc độ (tương tự), URL nguồn nếu có;
  - hàng nút: **"Mở thư mục video"** (nút chính cam, icon `FolderOpen`), "Sửa truyện" (thường), "Xoá" (nhạt, chữ đỏ);
  - dòng số liệu: "x/y có video", "N lệch" (màu lệch, đếm `lech` + `mat-file`), "N lỗi" (đếm chương có `job.status === "loi"`). Dòng nào bằng 0 thì ẩn. *(quyết định của Claude)*
- **Thanh công cụ chương**: "Convert chương chưa có video", "Tạo job từ chương đã chọn (n)" (mờ khi n = 0), khoảng trống, nút chính "+ Thêm chương .txt".
- **Danh sách chương** trong một khối bề mặt, mỗi chương một dòng: ô chọn, tay kéo `GripVertical` (giữ hành vi phím ↑ ↓ và `aria-label` hiện tại), số thứ tự, tiêu đề (nút link mở hộp sửa chương, giữ class `title`), nhãn trạng thái video, nhãn/link job, các nút hành động, nút xoá (icon thùng rác, `aria-label` hiện có).
  - Nhãn video: Có video (xanh, `Check`), Lệch: lý do (vàng, `TriangleAlert`), Mất file video (vàng), Chưa có video (xám). Ghi chú `notes` nối sau như hiện nay.
  - Nhãn job: "Job #x · đoạn i/N" (đang làm), "chờ ở job #x" (chữ phụ, `Clock`), "Lỗi ở job #x: …" (đỏ, `CircleX`), bấm mở job như hiện tại.
  - "Tạo lại" (link cam, `RotateCw`) khi `lech`/`mat-file`.
  - Dòng được chọn có nền cam rất nhạt. Dòng đang được kéo qua có vạch cam phía trên (như `.over` hiện tại).
- Dòng gợi ý dưới danh sách giữ nội dung hiện tại, thay ký tự bằng icon.
- Khi kéo file vào, khung nội dung có viền nét đứt cam (thay outline hiện tại).

### 6.4 Job (`JobsScreen.tsx`)

- Đầu trang: "Job" (h1) + tóm tắt ngắn bằng chữ phụ (ví dụ "1 đang chạy, 1 đang chờ") tính từ danh sách job.
- Hai cột: **danh sách job** (~270px) và **chi tiết job đang chọn**. Bảng 8 cột hiện tại bị thay.
  - Mỗi mục trong danh sách: "#id", "tự động"/"tay", nhãn trạng thái (chờ, đang chạy, tạm dừng, xong, xong có lỗi, đã huỷ; mỗi loại một màu + icon), dòng chữ phụ gồm số xong/tổng, số lỗi, thời điểm tạo hoặc kết thúc. Job đang chạy có thanh tiến độ. Mục đang chọn dùng kiểu "đang chọn" của thanh bên. Không hiện tên truyện (xem §3).
  - Chi tiết: tiêu đề "Job #id" + nhãn trạng thái + các nút hiện có (Chạy lại job, Tạo job từ chương lỗi, Đưa lên đầu, Huỷ, Xoá; đúng điều kiện hiện tại). Bỏ nút đóng ✕ hay giữ do người xây dựng chọn. Dải tổng kết (xong / đang làm / chờ / lỗi / tạo lúc / kết thúc). Danh sách chương: tiêu đề và tên truyện, nhãn trạng thái, tiến độ (thanh + "đoạn i/N" khi đang làm), lỗi/ghi chú, nút "Chạy lại chương" như hiện tại.
  - Chưa chọn job: cột phải hiện gợi ý "Chọn một job để xem chi tiết". Màn hình rộng thì tự chọn job đang chạy hay không là việc của người xây dựng, miễn không đổi URL/điều hướng hiện tại.
- Trạng thái rỗng giữ câu hiện có.

### 6.5 Cài đặt (`SettingsScreen.tsx`) và Setup (`Setup.tsx`)

Không có mockup riêng. Áp dụng cùng ngôn ngữ thiết kế:
- Cài đặt: ba khối bề mặt (Thiết lập mặc định, Thư viện, Cache), tiêu đề khối 16px, nhãn ô nhập đặt trên ô (như hộp thoại trong mockup), nút theo §5.3. Ô "Tự tạo job cho chương mới" là checkbox có kiểu riêng màu cam.
- Setup: không có thanh bên (chưa có thư viện). Căn giữa màn hình: logo n2a lớn, câu giải thích, các nút hiện có (nút chính cam).

### 6.6 Hộp thoại (`ui.tsx` `Modal`, `StoryDialog.tsx`, `ChapterEditor`, hộp xác nhận)

- Lớp phủ `rgba(5,5,15,.6)` + làm mờ nhẹ phía sau. Hộp: bề mặt, bo 16px, đổ bóng sâu, rộng 460px (rộng: ~640px).
- Nhãn ô nhập đặt **trên** ô (đổi từ lưới 120px nhãn | ô hiện tại). Giọng và tốc độ có thể đặt cạnh nhau.
- Ô chọn ảnh (thumbnail, nền): khối nét đứt có icon `Image`, tên file hoặc gợi ý, nút "Chọn ảnh…". Giữ kéo thả ảnh.
- Hàng nút cuối hộp canh phải: Huỷ (nhạt) và nút chính. Hộp xác nhận xoá dùng nút nguy hiểm (nền hoặc chữ đỏ, người xây dựng chọn).
- Giữ nguyên `role="dialog"`, `aria-modal`, `aria-label`, đóng khi bấm nền. Thêm đóng bằng Esc nếu chưa có. *(quyết định của Claude)*
- Ô soạn nội dung chương: font đọc dễ, nền `#0F0F23`, cỡ 14px.

## 7. Phụ thuộc mới

- `lucide-react`: icon SVG, chỉ những icon dùng tới được đóng gói.
- `@fontsource/be-vietnam-pro`: file font đóng gói qua Vite, đúng CSP `'self'`.

Cả hai vào `dependencies` hay `devDependencies` tuỳ cách electron-vite đóng gói renderer (renderer được bundle, nên `devDependencies` là đủ, như `react`). Kiểm tra `allowScripts` nếu gói nào có install script.

## 8. Điều kiện hoàn thành

1. Mọi màn hình ở §6 trông khớp mockup đã duyệt (màu, bố cục, icon, font) khi chạy `npm run dev:app` hoặc bản build trên Windows.
2. Không còn emoji hay ký tự giả icon trong renderer. Không còn `StatusBar` ở chân màn hình.
3. Mọi chức năng ở phản mục tiêu vẫn chạy: thêm, sửa, xoá truyện; thêm chương bằng nút và thả file; sửa chương; kéo thả và phím ↑ ↓ đổi thứ tự; chọn nhiều chương tạo job; tạo lại; mở thư mục video; tạm dừng/tiếp tục hàng chờ; mọi thao tác job; đổi thư viện; dọn cache.
4. Đi hết các màn hình bằng Tab được, focus luôn nhìn thấy. Nút chỉ có icon đều có `aria-label`.
5. App chạy offline vẫn đúng font. CSP trong `src/renderer/index.html` không bị nới.
6. `npm run check` xanh. `npm run test:e2e:app` chạy qua (sửa selector nếu tên nút đổi).

## 9. Để lại cho người xây dựng

- Tên token CSS, cách chia `styles.css` (một file hay vài file import), có tách component nhỏ dùng chung (nút, nhãn trạng thái, thanh tiến độ, chip) hay không.
- Chữ trên nút "+ Truyện" / "+ Thêm chương .txt": giữ dấu "+" trong chữ, hoặc thay bằng icon và sửa selector e2e.
- Icon cụ thể trong lucide nếu tên ở §5.3 không còn.
- Kích thước chính xác (padding, khoảng cách) miễn giống mockup.
- Cách cửa sổ hẹp (từ kích thước tối thiểu ở §6.1 trở lên) hiển thị: thu số cột lưới, thanh bên có thu gọn hay không.
- Có làm chuyển động nào ngoài §5.3 hay không.
