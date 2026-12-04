# Xuất / nhập cài đặt (import/export settings)

Ngày: 2026-12-04 · Nối với [provider custom](2026-12-03-provider-custom-design.md), [nối ảnh bìa AI](2026-12-03-noi-anh-bia-provider-custom-design.md) và [nhiều provider TTS](2026-12-01-nhieu-provider-tts-design.md) (giọng là cặp provider + giọng, giọng mặc định, hộp xác nhận).

> Spec này do teammate `import-export` viết khi không có người dùng trả lời; ngày 2026-12-04 người dùng đã xác nhận cả 9 điểm còn mở, đúng như khuyến nghị (mục "Đã chốt" ở cuối). Kế hoạch triển khai: [import-export-settings](../plans/2026-12-04-import-export-settings.md).

## Mục đích

Cấu hình của n2a nằm ở hai nơi và hiện không có cách mang đi:
- `config.json` (`%APPDATA%\n2a` hoặc `~/.config/n2a`, đổi bằng `N2A_CONFIG_DIR`): thư viện hiện tại (`library`), các provider custom (`providers.<id>`, có `apiKey`), lựa chọn AI (`ai.coverImage`, `ai.summaryText`);
- thư viện (SQLite, bảng `settings` một dòng): giọng mặc định (`provider`, `voice`), tốc độ (`rate`), `auto_job`, cộng trạng thái chạy (`queue_paused`, `pause_reason`, `notice`). Giọng riêng từng truyện nằm ở `stories.provider/voice/rate`.

Người dùng đổi máy (Windows ↔ Linux), cài lại máy, hoặc dựng máy thứ hai, và phải khai báo lại từng provider (baseUrl, model, `extra` JSON, danh sách giọng...). Việc này dễ sai và chán. Cần một file mang cấu hình đi và nhập lại an toàn.

## Mục tiêu / Không làm / Phản mục tiêu

**Mục tiêu**
- Xuất cấu hình **dùng lại được** ra một file JSON: provider custom, lựa chọn `ai`, giọng mặc định, tốc độ, `auto_job`.
- Nhập có **xem trước** và **hộp xác nhận**, ghi **nguyên tử**, không bao giờ làm mất key hay khóa lạ đang có.
- **Mặc định không xuất key.**
- Một logic duy nhất ở `core`, dùng chung cho app và CLI.

**Không làm**
- Không xuất/nhập thư viện (truyện, chương, audio, video, giọng riêng từng truyện). Sao lưu thư viện = chép thư mục; giọng riêng của truyện nằm trong đó.
- Không xuất `library` (đường dẫn thư viện): đường dẫn máy này vô nghĩa trên máy kia.
- Không xuất trạng thái chạy (`queue_paused`, `pause_reason`, `notice`).
- Không đồng bộ liên tục giữa hai máy, không đám mây.
- Không tự sửa `baseUrl` kiểu `localhost` khi sang máy khác.

**Phản mục tiêu**
- Import làm mất một key đang dùng được mà người dùng không biết.
- Import gửi key cũ tới một địa chỉ mới (xem 3.3).
- Import file lạ/hỏng ghi đè được `config.json`.
- Một dòng `apiKey` rò vào file xuất khi người dùng không bật tùy chọn kèm key.

## 1. Phạm vi: cái gì xuất, cái gì không

| Dữ liệu | Nơi lưu | Xuất? | Ghi chú |
|---|---|---|---|
| `providers.<id>` loại `tts`/`image`/`text` | config.json | **Có** | trừ `apiKey` (mục 2) |
| `ai.coverImage`, `ai.summaryText` | config.json | **Có** | chỉ id; khi nhập bỏ id không có trong file lẫn máy |
| `settings.provider`, `settings.voice` | thư viện | **Có** | cặp nguyên vẹn; cần provider tồn tại khi nhập |
| `settings.rate`, `settings.auto_job` | thư viện | **Có** | |
| `library` (đường dẫn) | config.json | **Không** | đường dẫn riêng từng máy |
| Khóa cấp cao lạ trong config.json | config.json | **Không** | không biết nghĩa, có thể chứa bí mật; **được giữ nguyên** ở máy nhận (mục 4) |
| Entry `providers.<id>` thiếu `kind` (Azure/Google/OpenAI cũ) | config.json | **Không** | đã bị bỏ, ghi lại thì mất như hiện nay |
| Entry có `kind` lạ (phiên bản mới hơn) | config.json | **Không** | không hiểu cấu trúc, không dám cắt; giữ nguyên ở máy nhận |
| `queue_paused`, `pause_reason`, `notice` | thư viện | **Không** | trạng thái chạy, không phải cài đặt |
| `stories.provider/voice/rate` | thư viện | **Không** | gắn slug truyện, thuộc thư viện |
| Biến môi trường (`N2A_*`) | tiến trình | **Không** | |

Giọng mặc định và provider đi cùng nhau vì mặc định trỏ vào id provider. Tuy vậy phần **giọng mặc định cần thư viện đang mở**; không có thư viện thì chỉ nhập được phần `config.json` (mục 4.5).

## 2. Khóa API (key)

### Phương án

- **K1: không bao giờ xuất key.** An toàn nhất, đơn giản nhất. Người dùng nhập lại key ở máy mới (mỗi provider một ô).
- **K2: tùy chọn "kèm key", ghi rõ (plaintext) vào file.** Tiện, nhưng file thành thứ nhạy cảm dễ bị chép, gửi nhầm, đưa vào git/chat/cloud sync. Rủi ro cao.
- **K3: tùy chọn "kèm key" mã hóa bằng mật khẩu** (scrypt + AES-256-GCM, `node:crypto` có sẵn, không thêm dependency). Tiện và vẫn an toàn nếu mật khẩu đủ mạnh. Đổi lại: thêm ~100 dòng mã mật mã cần test kỹ, mất mật khẩu là mất key (chấp nhận được, key tạo lại được), UI/CLI cần ô mật khẩu (CLI không nên nhận mật khẩu qua đối số vì lộ trong lịch sử shell/`ps`; dùng stdin hoặc biến môi trường).

### Khuyến nghị: **K1 trước, định dạng file chừa sẵn chỗ cho K3**

- Giai đoạn 1 chỉ làm K1: bộ xuất **không bao giờ** đọc `apiKey` (xây từ `withoutKey`, kiểu `CustomProviderEntry`, nên kiểu dữ liệu đã cấm); test khẳng định chuỗi key không có trong đầu ra.
- Định dạng v1 có sẵn trường `keys` (mục 3) để giai đoạn sau thêm K3 mà **không đổi `version`** (file cũ không có `keys` vẫn hợp lệ).
- K2 **không làm** (không có lý do tốt hơn K3). **[đã chốt, xem mục cuối]**: giai đoạn 1 có cần K3 ngay không, hay chấp nhận nhập lại key? (Giả định spec: chưa cần.)
- Cảnh báo cố định trong giao diện xuất: "File này không chứa key API. Bạn sẽ phải nhập lại key ở máy nhận."

### Import file không có key: provider hiện thế nào

Hiện tại `apiKey: ""` hợp lệ (gateway cục bộ không cần key; không gửi header `Authorization`). Không có trạng thái "chưa cấu hình" được lưu cho provider custom: `hasKey: false` chỉ là cờ hiển thị trong Cài đặt. Spec **không thêm trường mới vào `config.json`** (giữ nguyên khuôn dữ liệu, các phiên bản cũ đọc được).

Thay vào đó:
- File xuất ghi cho mỗi provider **`hadKey: boolean`** (máy nguồn có key hay không), không ghi giá trị.
- Báo cáo sau nhập liệt kê "Cần nhập key: <tên>, <tên>" cho provider có `hadKey: true` mà máy nhận chưa có key. Danh sách này chỉ hiển thị một lần (không lưu).
- Màn Cài đặt vẫn hiện `hasKey: false` như hôm nay. Nếu muốn dấu "chưa có key" bền vững, đó là thay đổi riêng (UI-only, suy từ `hasKey` và loại provider). **[đã chốt, xem mục cuối]**: có muốn nhãn "Chưa có key" bền trong danh sách provider không? (Giả định: không; gateway không key là hợp lệ và app không phân biệt được.)
- Lỗi lúc chạy (401/403 từ gateway) đã là lỗi vĩnh viễn rõ ràng của provider đó và chỉ làm hỏng chương dùng nó.

## 3. Định dạng file

### 3.1 Hình dạng (v1)

Tên gợi ý: `n2a-settings-YYYY-MM-DD.json`. UTF-8, không BOM (khi đọc vẫn chấp nhận BOM như `user-config.ts`).

```json
{
  "format": "n2a-settings",
  "version": 1,
  "exportedAt": "2026-12-04T09:30:00.000Z",
  "app": "0.12",
  "providers": {
    "c-a1b2c3": {
      "kind": "tts", "label": "Gateway nhà", "baseUrl": "http://localhost:20128/v1",
      "model": "tts-1", "extra": {}, "voices": ["alloy"], "maxChunkChars": 4000,
      "hadKey": true
    },
    "c-d4e5f6": { "kind": "image", "label": "Ảnh", "baseUrl": "…", "model": "…", "extra": {}, "hadKey": false }
  },
  "ai": { "coverImage": "c-d4e5f6", "summaryText": "c-g7h8i9" },
  "defaults": { "provider": "c-a1b2c3", "voice": "alloy", "rate": 1, "autoJob": true }
}
```

- `format` + `version` là bắt buộc. `exportedAt`, `app` chỉ để người đọc (không dùng để quyết định).
- `providers` có cùng hình dạng một entry của `config.json` (không có `id` bên trong; id là khóa, như hiện nay), **trừ** không có `apiKey` và có `hadKey`.
- `ai`, `defaults` tùy chọn; thiếu thì không đụng tới phần đó.
- Chừa chỗ: `keys` (K3, mục 2). Khóa cấp cao khác trong file nhập bị **bỏ qua có cảnh báo**, không bao giờ ghi.

### 3.2 Phiên bản, tương thích

- `version` là số nguyên. Quy tắc: **đổi cấu trúc không tương thích thì tăng `version`; thêm trường tùy chọn thì không.**
- Máy đọc `version` **lớn hơn** mức mình biết: **từ chối** ("File từ phiên bản n2a mới hơn, hãy cập nhật n2a"). Như `LibraryTooNew`.
- Máy đọc `version` nhỏ hơn: chuyển được (hiện chỉ có v1 nên chưa có gì để chuyển; thêm bộ chuyển khi có v2).
- Khóa lạ ở mức entry provider: bỏ qua có cảnh báo. Entry có `kind` lạ: **bỏ qua có cảnh báo**, không lỗi (xuất từ bản mới hơn vẫn nhập được phần hiểu).

### 3.3 Kiểm tra và từ chối file lạ

Nhập luôn là hai pha: **đọc + kiểm tra** (thuần, không ghi) rồi **áp dụng**. Từ chối (lỗi `InputError`, mã thoát 2, không ghi gì) khi:
- quá lớn: giới hạn **1 MiB** (cấu hình thật chỉ vài KB; chặn file khổng lồ trước khi đọc, kiểm `stat` rồi vẫn kiểm độ dài khi đọc);
- không phải JSON object, hoặc `format !== "n2a-settings"`, hoặc `version` thiếu/không phải số nguyên dương/lớn hơn mức biết;
- `providers` không phải object; quá **200** entry; id không khớp `^c-[a-z0-9]{6}$` (id `edge`/`fake` hoặc tên khác bị từ chối: chỉ id kiểu custom mới được nhập, nên file không thể đè lên provider dựng sẵn hay phá `__proto__`/`constructor`: dùng `Object.hasOwn` và bỏ khóa nguy hiểm);
- một entry hợp lệ về `kind` nhưng sai kiểu hoặc không qua `parseCustomEntry` + `validateCustomProvider` (baseUrl phải `http(s)://`, `extra` không chứa khóa cấm `RESERVED_EXTRA`, `maxChunkChars` 200..10000): **từ chối cả file** hay chỉ bỏ entry đó? Khuyến nghị: **từ chối cả file** nếu entry thuộc `kind` biết mà sai (file hỏng chứ không phải mới hơn), liệt kê entry nào sai, để người dùng không nhập dở dang;
- `ai.<slot>` trỏ id không có trong file **và** không có trên máy: bỏ qua có cảnh báo (không từ chối);
- `defaults.provider` không có trong file lẫn máy, hoặc `rate` không hợp lệ (qua `normalizeRate`): bỏ phần `defaults` có cảnh báo.

Không bao giờ thực thi/đánh giá nội dung; chỉ `JSON.parse`. Không theo đường dẫn nào trong file (file không có đường dẫn).

Nhắc về `baseUrl`: file lạ có thể trỏ `baseUrl` tới máy chủ của kẻ khác. Với provider **mới** thì không có key để lộ. Với provider **đã có** (cùng id) mà `baseUrl` đổi, xem 4.3.

## 4. Nhập

### 4.1 Gộp, không ghi đè cả file

Nhập là **gộp (merge)**, không thay thế `config.json`:
- phần ngoài `providers`/`ai` (kể cả `library` và khóa cấp cao lạ) **giữ nguyên**;
- provider chỉ có ở máy (không có trong file) **giữ nguyên**, không bị xóa;
- entry `kind` lạ và entry không `kind` đang có ở máy: **giữ nguyên** (đúng như `writeEntry` làm hôm nay; riêng entry không `kind` vẫn bị dọn như mọi lần ghi `providers`, là hành vi sẵn có).

Không có chế độ "thay thế toàn bộ" ở giai đoạn 1 (muốn vậy: xóa provider tay rồi nhập; "thay thế" dễ làm mất key đang có). **[đã chốt, xem mục cuối]**: có cần chế độ "thay thế toàn bộ" không? (Giả định: không.)

### 4.2 Xung đột id

Id `c-xxxxxx` ngẫu nhiên, và thư viện lưu id đó trong `stories.provider` / `settings.provider` (và nó nằm trong khóa cache chunk qua `cacheTag`). Vì vậy **nhập luôn giữ nguyên id**, không đánh số lại: đánh số lại làm mọi truyện đã ghim giọng và giọng mặc định mồ côi. Cũng nhờ vậy chuyển máy cùng thư viện (chép thư mục) thì provider khớp lại ngay.

Với mỗi id trong file, kết quả xem trước là một trong:
| Tình huống | Nhãn xem trước | Mặc định |
|---|---|---|
| id chưa có ở máy | **Thêm** | thêm |
| id có, nội dung y hệt (trừ key) | **Không đổi** | bỏ qua |
| id có, nội dung khác | **Cập nhật** (kèm danh sách trường đổi) | cập nhật |

Mỗi dòng có hộp chọn bỏ qua. Cập nhật một provider đã dùng có thể đổi `cacheTag` (baseUrl/model/extra) nên chunk đã cache của provider đó mất hiệu lực: xem trước ghi "audio đã cache của provider này sẽ không dùng lại" khi `baseUrl`/`model`/`extra` đổi. (Không cần thay đổi code cache.)

Hai provider khác id nhưng cùng baseUrl/model/nhãn là hai provider (có thể do người dùng tự tạo ở hai máy): không dò trùng, không gộp. Chỉ cảnh báo nhẹ nếu trùng `label` cùng `kind`. **[đã chốt, xem mục cuối]**: có muốn hỏi "nhập thành provider mới với id mới" cho trường hợp id trùng nhưng người dùng muốn giữ cả hai không? (Giả định: không; hai máy cùng id nghĩa là cùng một provider.)

### 4.3 Key khi cập nhật

File không có key, nên khi **Cập nhật** một provider đã có:
- giữ `apiKey` đang có **chỉ khi `baseUrl` không đổi** (so bản đã chuẩn hóa: bỏ `/` cuối, so cả scheme + host + port);
- nếu `baseUrl` **đổi** sang địa chỉ khác: **xóa key** và ghi rõ trong xem trước ("Key sẽ bị xóa vì địa chỉ đổi. Nhập lại key."). Lý do: giữ key cũ rồi gửi tới địa chỉ do file lạ chỉ định sẽ **rò key** tới máy chủ tùy ý. Đây là điểm an toàn bắt buộc, có test.
- Provider **mới** thì `apiKey: ""`, danh sách "cần nhập key" theo `hadKey` (mục 2).

### 4.4 Xem trước và hộp xác nhận

Luồng (app):
1. Người dùng bấm **Nhập cài đặt...** → main mở hộp thoại chọn file (mục 5), đọc và kiểm tra, trả về **kế hoạch** (plan) cho renderer. **Chưa ghi gì.**
2. Renderer hiện hộp xác nhận: danh sách thay đổi (Thêm/Cập nhật/Không đổi, từng provider có hộp chọn), `ai` đổi gì, giọng mặc định đổi gì (kèm số chương lệch video qua `previewDefaults`), cảnh báo (entry bỏ qua, key sẽ xóa, cần nhập key).
3. Bấm **Nhập** → main áp dụng và trả báo cáo.

Giữa bước 1 và 3, main giữ kế hoạch trong bộ nhớ (một token ngắn) hoặc đọc lại file; khuyến nghị: **áp dụng đọc lại và kiểm tra lại cùng file, rồi so băm kế hoạch** với lần xem trước, để file đổi giữa chừng không lọt qua. Renderer **không** gửi lại nội dung hay đường dẫn, chỉ gửi token và các lựa chọn (id nào bỏ qua, có nhập giọng mặc định không).

### 4.5 Ghi nguyên tử

Phần `config.json` (providers + ai) ghi bằng **đúng một** lần `updateUserConfig` (đọc → đổi → file tạm → `rename`, `0600` ngoài Windows; file hiện có hỏng thì `UserConfigError`, từ chối, không ghi đè). Không gọi `saveCustomProvider` từng cái (nhiều lần ghi, có thể dở dang); thêm một hàm áp dụng cả bó trong `core/providers`, dùng lại `validateCustomProvider` và `parseCustomEntry`. Tất cả hoặc không gì cả cho phần này.

Phần `defaults` ghi vào thư viện qua `Library.setDefaults` + `setSettings` (một giao dịch SQLite riêng). Hai phần **không cùng giao dịch**. Thứ tự: ghi `config.json` **trước** (vì `defaults.provider` có thể là provider vừa thêm; `checkVoice` cần đọc được nó qua `getProvider`), rồi `defaults`. Nếu bước hai lỗi, bước một **không hoàn tác** (nhập lại idempotent; báo cáo nói rõ "đã nhập provider, chưa đổi giọng mặc định: <lý do>"). **[đã chốt, xem mục cuối]**: chấp nhận không hoàn tác bước một? (Giả định: có, vì hoàn tác = ghi đè lại config.json có thể làm mất thay đổi người khác vừa ghi.)

`ai`: áp dụng sau khi providers đã có trong cùng lần ghi, chỉ nhận id là provider đúng loại (`AI_SLOTS`); id sai loại → bỏ có cảnh báo. Máy đã có `ai.<slot>` khác: **ghi đè** theo file (là ý của việc nhập), có hiện trong xem trước; chọn bỏ qua được bằng hộp chọn.

`defaults` khi **không có thư viện đang mở**: bỏ phần này, cảnh báo "Chưa mở thư viện nên chưa nhập giọng mặc định; mở thư viện rồi nhập lại". (Nhập lại cùng file sẽ cho "Không đổi" ở provider và đổi giọng mặc định.)

Đổi giọng mặc định làm lệch video (chương đã có video theo giọng cũ). Hộp xác nhận hiện đúng con số `previewDefaults` đã tính như hộp đổi giọng mặc định hiện có (`DefaultVoiceDialog`). Không có tùy chọn `keep` (giữ truyện ở giọng cũ) trong import: muốn thì đặt lại bằng Cài đặt. **[đã chốt, xem mục cuối]**: có cần `keep` không? (Giả định: không, để import đơn giản.)

## 5. Giao diện

**Vị trí:** màn Cài đặt (`src/renderer/src/SettingsScreen.tsx`), thêm một `section.surface.settings-section` ở **cuối**, tên **"Sao lưu và chuyển máy"**, hai nút: *Xuất cài đặt...* và *Nhập cài đặt...*, kèm dòng cảnh báo cố định về key. Dùng lại lớp CSS và mẫu hộp thoại sẵn có (`ProviderDialog`, `RemoveProviderDialog`); thêm `ImportSettingsDialog.tsx` cho bước xác nhận.

```
Sao lưu và chuyển máy
  Xuất provider, lựa chọn AI và giọng mặc định ra một file.
  File không chứa key API: nhập lại key ở máy mới.
  [Xuất cài đặt...]   [Nhập cài đặt...]

Hộp xác nhận nhập
  Nhập từ n2a-settings-2026-12-04.json (xuất 04/12/2026)
  [x] Thêm      Gateway nhà (TTS)            c-a1b2c3
  [x] Cập nhật  Ảnh (ảnh)  baseUrl: a → b    Key sẽ bị xóa
  [ ] Không đổi Văn bản
  AI: ảnh bìa → Ảnh · tóm tắt → (không đổi)
  [x] Giọng mặc định: Gateway nhà · alloy, tốc độ 1.0 (lệch 12 chương)
  Cần nhập key: Gateway nhà
  [Hủy]  [Nhập]
```

**Hộp thoại chọn file chạy ở main**, theo mẫu `dialogs.pickFolder/pickTextFiles/pickImage` trong `src/main/index.ts` (`Deps.dialogs`): thêm `pickSettingsFile()` (`showOpenDialog`, bộ lọc `json`) và `saveSettingsFile(defaultName)` (`showSaveDialog`). Renderer chỉ gọi `api.exportSettings()` và `api.previewImportSettings()` **không đối số đường dẫn**; main tự mở hộp thoại, đọc/ghi file và trả về kết quả. Không có kênh nào để renderer đưa đường dẫn tuỳ ý cho main đọc/ghi (khác `chooseLibrary(path)` hiện có, nên đây chặt hơn). Trong `controller.test.ts` hộp thoại được giả qua `Deps.dialogs`, nên bài test không cần Electron.

**CSP:** không đổi. Renderer `default-src 'self'; script-src 'self'; img-src 'self' data:`: ta không tải file bằng `<a download>`/`blob:` (sẽ bị chặn vì không có `connect-src`/`blob:`); file ghi từ main. Không thêm quyền nào cho renderer.

**IPC:** thêm vào `api.ts` (không đổi `shared/ipc.ts` vì hợp đồng chung là `invoke(name, args)`): `exportSettings`, `previewImportSettings`, `applyImportSettings(token, choices)`. Lỗi đi qua `Envelope` như các lệnh khác; `UserConfigError` → `ProcessingError` (đã có mẫu `providerCall`). Sau khi áp dụng, phát `AppEvent` `changed` để màn Cài đặt tải lại.

## 6. CLI

Có nên có `n2a settings export/import`? **Nên, ở giai đoạn 2** (lõi dùng chung nên vỏ CLI mỏng; hữu ích khi chuyển máy không có giao diện, tự động hóa, và để kiểm thử). Nhóm `settings` đã có (`n2a settings set --auto-job on|off`), nên đặt tên đồng nhất:

```
n2a settings export --out FILE [--json]
n2a settings import FILE [--yes] [--json]
```

- `export` **bắt buộc** `--out FILE` (không in nội dung ra stdout: xung đột với quy ước `--json` "stdout chỉ có đúng một đối tượng JSON"). Ghi file bằng ghi nguyên tử, mode `0600` ngoài Windows. `--json` in `{ "file": "...", "providers": n, "includesKeys": false }`.
- `import` **không `--yes`** = chỉ in kế hoạch (như xem trước) và **không ghi** (thoát 0, `applied:false`); có `--yes` mới ghi. Cùng mẫu `--yes` hiện có của `story delete`, `chapter delete` (bắt buộc `--yes`); ở đây không `--yes` thì in kế hoạch cho dễ dùng thử.
- Mã thoát theo `docs/cli-json.md`: file sai/lạ/quá lớn/quá mới → `InputError` (2); `config.json` hỏng → `ProcessingError` (1).
- `import` cần thư viện cho phần `defaults` (lấy `--library` như các lệnh khác); không có thì bỏ phần đó và cảnh báo, giống app. Thực tế `settings set` đang mở thư viện bắt buộc; với `import` thì thư viện **tùy chọn**, cần tách chỗ mở thư viện, **[builder quyết]**.
- Cập nhật `docs/cli-json.md`: thêm hai hàng vào bảng "Kết quả các lệnh" (`settings export`, `settings import`: `{ plan, applied, warnings, needKey }`). Khóa `camelCase` như quy ước. Đây là hợp đồng với crawler; thêm lệnh mới không đổi phiên bản chính.

**[đã chốt, xem mục cuối]**: làm CLI cùng đợt với app hay để đợt sau? (Giả định: đợt sau, sau khi lõi xong; xem mục 9.)

## 7. Chuyển máy (Windows ↔ Linux)

- **Thư viện:** `library` trong config.json là đường dẫn máy; không xuất. Máy mới chọn lại thư mục (hoặc `n2a library init`/`--library`). Chép thư mục thư viện giữa hai OS vẫn dùng được (tên file đã chuẩn hóa), nhưng ngoài phạm vi spec này.
- **Thứ tự khuyến nghị:** nhập cài đặt **trước hoặc ngay sau khi** mở thư viện đã chép. Vì id provider giữ nguyên, các truyện đã ghim giọng và giọng mặc định tự khớp lại. Nếu mở thư viện trước khi nhập, các chương dùng provider chưa có sẽ lỗi riêng từng chương (hành vi đã định: "an id that is gone fails only its own chapters").
- **`N2A_CONFIG_DIR`:** nhập ghi vào `configFile(env)` như mọi chỗ khác; trên máy mới đặt biến này thì file vào đúng chỗ. Không xuất đường dẫn cấu hình.
- **`baseUrl`:** `http://localhost:20128/v1` chỉ đúng nếu gateway chạy trên máy mới. Xem trước hiện `baseUrl` để người dùng thấy, và sửa sau trong ProviderDialog. Không tự đổi.
- **Giọng Edge** (`edge`) luôn có sẵn, không nằm trong `providers`, nên mặc định `edge` chuyển máy tự nhiên.
- **Dòng cuối, mã hóa văn bản:** ghi `\n`, UTF-8, không BOM; đọc chấp nhận BOM và CRLF (Windows editor).
- **`N2A_PROVIDER=fake`** (kiểm thử): không liên quan, file không lưu.

## 8. Các phương án (cách xây)

- **A. Lõi riêng, giao diện và CLI là vỏ (khuyến nghị).** Mô-đun thuần trong `core` làm: dựng file xuất, đọc + kiểm tra, lập kế hoạch (diff), áp dụng. App (`api.ts`) và CLI chỉ gọi. Hợp quy ước của repo ("No business rules in `main`").
  Đánh đổi: thêm một mô-đun mới cần test kỹ; nhưng test được hết không cần Electron.
- **B. Chỉ đọc/ghi thẳng `config.json` (sao chép file).** Xuất = chép `config.json` bỏ key; nhập = thay file. Ít mã nhất.
  Đánh đổi: mang theo `library` và khóa lạ, mất key đang có khi nhập, không xem trước, không kiểm tra, không chạm giọng mặc định trong DB. Vi phạm mọi phản mục tiêu ở trên. Loại.
- **C. Xuất cả config.json + settings DB + giọng riêng từng truyện.** "Sao lưu cài đặt đầy đủ".
  Đánh đổi: giọng riêng gắn slug truyện, nhập vào thư viện khác phải ánh xạ slug và có thể lệch; chạm nhiều bảng, mở rộng rủi ro. Có thể là spec sau. Loại cho đợt này.

**Khuyến nghị: A**, với phạm vi mục 1 và K1 (mục 2).

## 9. Ranh giới, nơi đặt mã và kiểm thử

**Ai làm gì (theo `src/boundaries/scan.ts`: `core` không import `electron`/`cli`/`main`; `core/providers` không import `core/library` hay `core/ai`):**

| Mô-đun | Vai trò |
|---|---|
| `src/core/providers/transfer.ts` (mới) | Phần thuần theo `config.json`: kiểu `SettingsFile`, `buildProviderExport` (từ `readCustomProviders` + `readAiChoice`, đi qua `withoutKey`), `parseSettingsFile(text)` (kiểm tra mục 3.3), `planProviderImport(file, env)` (diff Thêm/Cập nhật/Không đổi, quy tắc key 4.3), `applyProviderImport(plan, choices, env)` (một lần `updateUserConfig`). Không import `core/library`. |
| `src/core/library/settings-transfer.ts` (mới) | Ghép: dựng file đầy đủ (thêm `defaults` từ `getDefaults`), lập kế hoạch có `previewDefaults`, áp dụng lần lượt (config.json rồi `setDefaults`/`setSettings`). Được import `core/providers`. |
| `src/main/api.ts` + `src/main/index.ts` | Chỉ nối hộp thoại (`Deps.dialogs`), đọc/ghi file với giới hạn kích thước, giữ token. Không có luật nghiệp vụ. |
| `src/cli/library-cli.ts` | Vỏ `settings export/import` (giai đoạn 2). |
| `src/renderer/src/SettingsScreen.tsx`, `ImportSettingsDialog.tsx` | Giao diện; logic hiển thị thuần (nhãn, màu) vào `view.ts` để test đơn vị. |

`src/boundaries/repo.test.ts` **không cần sửa**: không có import bị cấm mới (`core` không chạm `electron`, `node:fs` trong `core` đã được dùng ở `user-config.ts`). Phải chạy lại sau khi thêm mô-đun để chắc không vi phạm.

**Kiểm thử cần có** (đặt cạnh nguồn, `*.test.ts`; dùng `N2A_CONFIG_DIR` là thư mục tạm, **không** đụng `~/.config/n2a` thật):
- Xuất: không có `apiKey` nào (so chuỗi key mẫu trong toàn bộ văn bản đầu ra); không có `library`, khóa lạ, entry không `kind`, entry `kind` lạ; `hadKey` đúng.
- Kiểm tra: sai `format`/`version`/quá mới/quá lớn/không phải object/id sai (`edge`, `__proto__`, `c-XYZ`)/entry sai kiểu/`extra` chứa khóa cấm/`baseUrl` sai/quá 200 entry → từ chối và **không ghi** (file `config.json` giữ nguyên từng byte).
- Gộp: giữ `library`, khóa cấp cao lạ, provider chỉ có ở máy, entry `kind` lạ ở máy; thứ tự file giữ.
- Xung đột: id mới/cùng/khác; cập nhật giữ key khi `baseUrl` y hệt (kể cả khác `/` cuối); **xóa key khi `baseUrl` đổi**; provider mới `apiKey ""`.
- `ai`: id sai loại hoặc không tồn tại bị bỏ; id hợp lệ ghi đúng; ghi trong cùng một lần với providers.
- Nguyên tử: `config.json` hiện có hỏng → `UserConfigError`, không đổi; ghi lỗi giữa chừng không để lại file `.tmp`; hai lần nhập đồng thời tuần tự hóa qua hàng đợi của `updateUserConfig`.
- Vòng khứ hồi: xuất rồi nhập vào thư mục cấu hình rỗng cho cùng `providers` (trừ key) và cùng `ai`; nhập lần hai = toàn bộ "Không đổi".
- `defaults`: có thư viện → đổi cặp, `rate`, `autoJob`; provider thiếu → bỏ có cảnh báo; không thư viện → bỏ có cảnh báo; con số lệch khớp `previewDefaults`; config ghi nhưng defaults lỗi → báo cáo một phần.
- App: `controller.test.ts` với `Deps.dialogs` giả (hủy hộp thoại = không làm gì; đường dẫn không đi qua renderer); file quá lớn bị chặn trước khi đọc hết.
- Kiểm tra tĩnh về chữ: `style-guard.test.ts` (không emoji trong `*.tsx`, không URL ngoài).
- CLI (giai đoạn 2): `--json` đúng một đối tượng; không `--yes` thì không ghi; mã thoát 0/1/2; cập nhật `docs/cli-json.md`.

## 10. Việc cần làm sơ bộ

Giai đoạn 1 (app + lõi), **đã làm xong** (2026-12-04):
1. `core/providers/transfer.ts`: kiểu file, xuất, kiểm tra, kế hoạch, áp dụng một lần ghi + test.
2. `core/library/settings-transfer.ts`: thêm `defaults` vào xuất, kế hoạch và áp dụng + test.
3. `src/main`: `Deps.dialogs.pickSettingsFile/saveSettingsFile`, ba lệnh `api.ts`, giới hạn 1 MiB, token kế hoạch + test `controller.test.ts`.
4. Renderer: mục "Sao lưu và chuyển máy", `ImportSettingsDialog`, nhãn trong `view.ts` + test.
5. Cập nhật `AGENTS.md` (một dòng trong mục Providers), `docs/thiet-ke-he-thong.md` nếu có bảng module.
6. `npm run check` (và `test:e2e:app` nếu chạm Electron).

Giai đoạn 2: CLI `n2a settings export/import`, `docs/cli-json.md`.
Giai đoạn 3 (tùy): K3 key mã hóa bằng mật khẩu.

## Đã chốt (2026-12-04)

Người dùng xác nhận toàn bộ khuyến nghị của spec.

| # | Mục | Quyết định |
|---|---|---|
| 1 | Key | Chỉ K1 (không xuất key); file ghi `hadKey`, chừa trường `keys` cho K3 (giai đoạn 3, tùy). Không làm K2. |
| 2 | Nhãn "Chưa có key" bền | Không. Danh sách "Cần nhập key" chỉ hiện một lần sau nhập. |
| 3 | Chế độ nhập | Chỉ gộp (merge); không có "thay thế toàn bộ". |
| 4 | Id trùng | Giữ nguyên id; cùng id = cùng provider (cập nhật), không có "nhập thành provider mới". |
| 5 | Entry sai (`kind` biết) | Từ chối cả file, liệt kê entry sai. Entry `kind` lạ: bỏ qua có cảnh báo. |
| 6 | Lỗi giữa chừng | Không hoàn tác phần `config.json`; báo cáo một phần. |
| 7 | `keep` khi đổi giọng mặc định | Không có. |
| 8 | CLI | Giai đoạn 2, sau lõi và app. |
| 9 | Giọng mặc định | Có trong file; nhập cần thư viện đang mở; có ô chọn riêng kèm số chương lệch. |

## Để lại cho người xây dựng

- Tên trường, thông báo lỗi tiếng Việt, độ dài giới hạn chính xác (1 MiB, 200 entry) có thể chỉnh nếu gặp vấn đề thực tế.
- Cách giữ kế hoạch giữa xem trước và áp dụng (token trong bộ nhớ hay đọc lại file và so băm).
- Việc mở thư viện tùy chọn cho `n2a settings import` trong CLI.
- Cách hiển thị diff trường (`extra` JSON) trong hộp xác nhận.
