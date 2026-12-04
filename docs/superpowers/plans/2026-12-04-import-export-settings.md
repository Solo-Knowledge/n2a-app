# Xuất / nhập cài đặt (giai đoạn 1: lõi + app) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Người dùng xuất provider custom, lựa chọn `ai` và giọng mặc định ra một file JSON không chứa key, và nhập lại ở máy khác qua hộp xem trước/xác nhận, ghi nguyên tử.

**Architecture:** Lõi thuần ở `core` (`core/providers/transfer.ts` cho phần `config.json`, `core/library/settings-transfer.ts` ghép thêm giọng mặc định); app chỉ nối hộp thoại, đọc/ghi file và giữ token (`main`), cộng một mục UI. Nhập luôn là hai pha: đọc + kiểm tra + lập kế hoạch (không ghi), rồi áp dụng (đọc lại, lập lại kế hoạch trong đúng một lần `updateUserConfig`).

**Tech Stack:** TypeScript, vitest, Electron (main/renderer React), `node:crypto`/`node:fs`. Không thêm dependency.

**Spec:** `docs/superpowers/specs/2026-12-04-import-export-settings-design.md` (9 quyết định đã chốt ở mục cuối). CLI (giai đoạn 2) và K3 (giai đoạn 3) **ngoài** kế hoạch này.

## Global Constraints

- Test dùng `N2A_CONFIG_DIR` là thư mục tạm; không bao giờ đụng `~/.config/n2a` thật.
- Định dạng: `format: "n2a-settings"`, `version: 1` (số nguyên; lớn hơn 1 → từ chối), tên gợi ý `n2a-settings-YYYY-MM-DD.json`, UTF-8 không BOM, đọc chấp nhận BOM và CRLF, ghi kết thúc `\n`.
- Giới hạn: file tối đa **1 MiB** (`1_048_576` byte), tối đa **200** provider; id provider khớp `^c-[a-z0-9]{6}$`.
- `core/providers` không import `core/library` hay `core/ai`; `core` không import `electron`/`cli`/`main`. Không business rule trong `main`.
- File xuất **không bao giờ** chứa `apiKey` (xây từ `withoutKey`); chỉ có `hadKey: boolean`.
- Nhập = gộp: giữ `library`, khóa cấp cao lạ, provider chỉ có ở máy, entry `kind` lạ ở máy. Id giữ nguyên.
- Cập nhật provider có sẵn: giữ `apiKey` chỉ khi `baseUrl` (đã chuẩn hóa: bỏ `/` cuối) không đổi, ngược lại xóa key và báo trong kế hoạch. Provider mới: `apiKey: ""`.
- Entry sai thuộc `kind` biết → từ chối cả file (`InputError`, không ghi gì). Entry `kind` lạ → bỏ qua có cảnh báo.
- Config ghi bằng đúng **một** `updateUserConfig`; giọng mặc định ghi sau, không hoàn tác config khi lỗi (báo cáo một phần). Không có `keep`.
- Renderer không gửi đường dẫn hay nội dung file, chỉ gửi token và lựa chọn. Chữ giao diện tiếng Việt, không emoji trong `*.tsx`, không URL ngoài (`style-guard.test.ts`).
- Mỗi task kết thúc bằng `npx vitest run <file>` xanh rồi commit; cuối cùng `npm run check`.

## Review Focus

1. File xuất từ một provider `tts` có id trùng với provider **khác loại** ở máy nhận (`image`): không được ghi đè loại, bỏ qua entry đó có cảnh báo (Task 2).
2. File nhập có BOM và CRLF (Notepad Windows): vẫn đọc được (Task 1).
3. Nhập hai lần cùng một file: lần hai toàn bộ "Không đổi" và không ghi lại `config.json` thừa (Task 2).
4. `defaults.voice` không thuộc `voices` của provider đích hoặc provider bị bỏ qua: phần giọng mặc định bị bỏ, báo cáo một phần, provider đã nhập vẫn còn (Task 3).
5. `config.json` hiện có hỏng khi nhập: `UserConfigError` → app hiện thông báo, file không đổi (Task 2, 4).

(Ngoài spec: `extra` là JSON tự do và có thể chứa token do người dùng tự dán; xuất vẫn mang nguyên. Cảnh báo cố định ở UI nói rõ "kiểm tra tham số thêm" — Task 5.)

## File Structure

| File | Trách nhiệm |
|---|---|
| `src/core/providers/transfer.ts` (mới) | Kiểu file, xuất, kiểm tra, đọc/ghi file, kế hoạch + áp dụng phần provider/`ai` |
| `src/core/providers/transfer.test.ts` (mới) | Test các mục trên |
| `src/core/library/settings-transfer.ts` (mới) | Ghép `defaults`: xuất đầy đủ, kế hoạch, áp dụng, báo cáo |
| `src/core/library/settings-transfer.test.ts` (mới) | Test ghép |
| `src/main/controller.ts`, `src/main/index.ts`, `src/main/api.ts` | `Dialogs.pickSettingsFile/saveSettingsFile`, ba lệnh API, token |
| `src/main/controller.test.ts` | Test lệnh với hộp thoại giả |
| `src/renderer/src/view.ts` (+ `view.test.ts`), `ImportSettingsDialog.tsx`, `SettingsScreen.tsx`, `styles.css` | UI |
| `AGENTS.md`, `docs/thiet-ke-he-thong.md` | Tài liệu |

---

### Task 1: Định dạng file, xuất, kiểm tra, đọc/ghi file

**Files:**
- Create: `src/core/providers/transfer.ts`, `src/core/providers/transfer.test.ts`

**Interfaces:**
- Produces:
  - `const SETTINGS_FORMAT = "n2a-settings"`, `SETTINGS_VERSION = 1`, `MAX_SETTINGS_BYTES = 1_048_576`, `MAX_IMPORT_PROVIDERS = 200`
  - `type ExportedProvider = Omit<CustomProviderConfig, "id" | "apiKey"> & { hadKey: boolean }` (union theo `kind`, như `CustomProviderConfig`)
  - `type SettingsDefaults = { provider: string; voice: string; rate: number; autoJob: boolean }`
  - `type SettingsFile = { format: "n2a-settings"; version: 1; exportedAt?: string; app?: string; providers: Record<string, ExportedProvider>; ai?: AiChoice; defaults?: SettingsDefaults }`
  - `buildProviderExport(env?: Env, now?: Date): SettingsFile` — providers (chỉ `kind` biết, file order) + `ai` (id còn tồn tại), không `defaults`; `exportedAt = now.toISOString()`.
  - `parseSettingsFile(text: string): { file: SettingsFile; warnings: string[] }` — throws `InputError` (từ `../text/loader`).
  - `readSettingsFile(path: string): Promise<string>` — `stat` trước, quá `MAX_SETTINGS_BYTES` → `InputError` mà không đọc; bỏ BOM.
  - `writeSettingsFile(path: string, file: SettingsFile): Promise<void>` — JSON 2 khoảng trắng + `\n`, file tạm rồi `rename`, mode `0600`.

- [ ] **Step 1: Write the failing tests** (`transfer.test.ts`, thư mục config tạm qua `N2A_CONFIG_DIR`, dựng config bằng `saveCustomProvider`/`setAiChoice`)
  - `export has no apiKey`: provider có `apiKey: "SECRET-123"`; `JSON.stringify(buildProviderExport(env))` không chứa `SECRET-123` và không có khóa `apiKey`; `providers[id].hadKey === true`; provider không key có `hadKey === false`.
  - `export omits library, unknown top-level keys, kind-less and unknown-kind entries`: viết tay `config.json` với `library`, `foo`, `providers.azure` không `kind`, một entry `kind: "video"`; đầu ra chỉ có `format, version, exportedAt, providers, ai?`.
  - `parse accepts BOM and CRLF`: văn bản `"﻿" + JSON.stringify(f, null, 2).replace(/\n/g, "\r\n")` → `file` bằng `f`.
  - `parse rejects` (mỗi mục `expect(() => parseSettingsFile(t)).toThrow(InputError)`): không phải JSON; mảng; `format` sai; `version` thiếu / `0` / `1.5` / `2`; `providers` không phải object; 201 entry; id `edge`, `fake`, `c-XYZ`, `__proto__` (dùng chuỗi JSON thô `{"__proto__": {...}}`); entry `kind: "tts"` thiếu `label`; `baseUrl: "ftp://x"`; `extra: { model: "x" }` (khóa cấm); `maxChunkChars: 50`. Thông báo lỗi nêu id entry sai.
  - `parse warns and skips unknown kind`: entry `kind: "video"` → không có trong `file.providers`, `warnings` có một dòng nhắc id đó.
  - `parse drops unknown top-level keys with a warning` và không có chúng trong `file`.
  - `readSettingsFile refuses a file over 1 MiB`: ghi file 1_048_577 byte; reject `InputError` (không đọc nội dung).
  - `writeSettingsFile writes atomically`: không còn file `*.tmp` trong thư mục; nội dung kết thúc bằng `\n`; (ngoài Windows) mode `0o600`.

- [ ] **Step 2: Run to verify fail** — `npx vitest run src/core/providers/transfer.test.ts` → FAIL (module không tồn tại).

- [ ] **Step 3: Implement** the signatures above in `transfer.ts`. Dùng lại `parseCustomEntry` + `validateCustomProvider` để kiểm tra từng entry; nhưng `parseCustomEntry` trả `null` cho cả "kind lạ" lẫn "sai kiểu", nên kiểm `CUSTOM_KINDS.includes(raw.kind)` trước: `kind` lạ → cảnh báo, `kind` biết mà `parseCustomEntry`/`validateCustomProvider` thất bại → gom lỗi theo id rồi ném một `InputError` liệt kê hết. Dùng `Object.hasOwn` và regex id trước khi đọc entry. `hadKey` trong file nhập chỉ nhận boolean (mặc định `false`). Loại `apiKey` nếu file lạ có trường đó (không bao giờ ghi key từ file).

- [ ] **Step 4: Run to verify pass** — cùng lệnh → PASS.

- [ ] **Step 5: Commit** — `git add src/core/providers/transfer*.ts && git commit -m "feat(core): định dạng, xuất và kiểm tra file cài đặt"`

---

### Task 2: Kế hoạch và áp dụng phần provider + `ai`

**Files:**
- Modify: `src/core/providers/transfer.ts`, `src/core/providers/transfer.test.ts`

**Interfaces:**
- Consumes: Task 1; `updateUserConfig`, `readUserConfig`, `UserConfig` (`../user-config`); `parseCustomEntry`, `AI_SLOTS`, `AiSlot` (`./config`).
- Produces:
  - `type ProviderChange = { id: string; label: string; kind: CustomKind; baseUrl: string; action: "add" | "update" | "same"; changed: string[]; keyDropped: boolean; cacheLost: boolean; needKey: boolean }` (`changed` = tên trường đổi; `cacheLost` khi `baseUrl`/`model`/`extra` đổi; `needKey` = file `hadKey` và máy nhận không có key sau khi nhập).
  - `type AiChange = { slot: AiSlot; from: string | null; to: string }`
  - `type ProviderPlan = { providers: ProviderChange[]; ai: AiChange[]; warnings: string[] }`
  - `type ProviderChoices = { skip: string[]; skipAi: AiSlot[] }`
  - `planProviderImport(file: SettingsFile, env?: Env): ProviderPlan` — thuần theo `readUserConfig(env)`, không ghi.
  - `applyProviderImport(file: SettingsFile, choices: ProviderChoices, env?: Env): Promise<ProviderPlan>` — trả kế hoạch **thực sự áp dụng** (đã trừ phần bỏ qua), tính trong callback của một `updateUserConfig`.

- [ ] **Step 1: Write the failing tests** (cùng file test, có thư mục config tạm)
  - `plan: new id is add, same content is same, differing content is update with changed fields`.
  - `plan: same id different kind is skipped with a warning` (Review Focus 1); `apply` không đổi entry đó.
  - `update keeps apiKey when baseUrl differs only by trailing slash`; `update drops apiKey when baseUrl changes` và `plan.providers[i].keyDropped === true`; `config.json` sau áp dụng có `apiKey: ""` cho provider đó (đọc bằng `readCustomProvider`).
  - `new provider gets apiKey "" and needKey follows hadKey`.
  - `apply merges`: config có `library: "/x"`, `foo: 1`, provider chỉ có ở máy, entry `kind: "video"` ở máy; sau áp dụng tất cả còn nguyên (so `readUserConfig`), thứ tự provider hiện có giữ, provider mới nối cuối theo thứ tự file.
  - `skip leaves that provider untouched`; một `ai` trỏ provider bị bỏ qua mà máy không có → bỏ có cảnh báo.
  - `ai: wrong-kind or unknown id is dropped with a warning; valid id written in the same write` (đếm `updateUserConfig` bằng cách kiểm file chỉ đổi một lần: `mtime` không cần; thay vào đó khẳng định `providers` và `ai` cùng có mặt sau một `await`, và spy `vi.spyOn` trên module `../user-config` gọi đúng 1 lần).
  - `apply twice: second plan is all "same", ai empty` (Review Focus 3).
  - `apply refuses a corrupt config.json` → `UserConfigError`, nội dung file giữ nguyên từng byte (Review Focus 5).
  - `round trip`: xuất từ config A, áp dụng vào thư mục rỗng B → `listCustomProviders` hai bên bằng nhau (trừ `hasKey`) và `readAiChoice` bằng nhau.

- [ ] **Step 2: Run to verify fail.**

- [ ] **Step 3: Implement** a private `planFromConfig(file, cur: UserConfig, choices?)` shared by `planProviderImport` (với `readUserConfig`) and by the callback in `applyProviderImport`. So sánh nội dung bằng cách chuẩn hóa entry (bỏ `apiKey`, `baseUrl` bỏ `/` cuối, so sâu `extra`/`voices` bằng `JSON.stringify` với khóa đã sắp xếp). Dựng `providers` mới theo cách `writeEntry` làm: giữ entry có `kind` (kể cả lạ), bỏ entry không `kind`, thay tại chỗ, nối entry mới; `ai` chỉ ghi khi là provider đúng loại (`AI_SLOTS`) có trong kết quả cuối. Khi toàn bộ kế hoạch không có thay đổi nào, trả `cur` y nguyên (không đổi nội dung) — `updateUserConfig` vẫn ghi lại, chấp nhận được.

- [ ] **Step 4: Run to verify pass.**

- [ ] **Step 5: Commit** — `git commit -m "feat(core): kế hoạch và áp dụng nhập provider, giữ key theo baseUrl"` (thêm file đã đổi).

---

### Task 3: Ghép giọng mặc định (core/library)

**Files:**
- Create: `src/core/library/settings-transfer.ts`, `src/core/library/settings-transfer.test.ts`
- Modify: `src/core/library/index.ts` (export)

**Interfaces:**
- Consumes: Task 1–2; `Library` (`getDefaults`, `previewDefaults({provider, voice, rate})`, `setDefaults`, `setSettings`), `normalizeRate`, `getProvider`/`readCustomProvider` để biết provider tồn tại.
- Produces:
  - `exportSettings(lib: Library | null, env?: Env, now?: Date): SettingsFile` — `buildProviderExport` + `defaults` từ `lib.getDefaults()` khi có `lib` (provider `edge`/`fake` hợp lệ).
  - `type DefaultsChange = { provider: string; voice: string; rate: number; autoJob: boolean; changed: boolean; affectedChapters: number; affectedStories: number }`
  - `type SettingsPlan = ProviderPlan & { defaults: DefaultsChange | null }`
  - `planSettingsImport(file: SettingsFile, lib: Library | null, env?: Env): SettingsPlan` — `defaults` null và cảnh báo "Chưa mở thư viện nên chưa nhập giọng mặc định; mở thư viện rồi nhập lại" khi `lib` null; bỏ `defaults` có cảnh báo khi `rate` không qua `normalizeRate` hoặc `provider` không có trong file lẫn máy (và không phải `edge`).
  - `type ImportChoices = ProviderChoices & { defaults: boolean }`
  - `type ImportReport = { added: number; updated: number; unchanged: number; defaultsApplied: boolean; warnings: string[]; needKey: string[] }` (`needKey` = nhãn provider)
  - `applySettingsImport(file: SettingsFile, choices: ImportChoices, lib: Library | null, env?: Env): Promise<ImportReport>` — config trước, giọng mặc định sau; lỗi ở bước sau → vẫn trả báo cáo với `defaultsApplied: false` và cảnh báo "đã nhập provider, chưa đổi giọng mặc định: <lý do>" (không ném).

- [ ] **Step 1: Write the failing tests** (dùng helper `test-helpers.ts` mở thư viện tạm như `library.test.ts`; provider fake bằng `N2A_PROVIDER=fake` theo mẫu các test hiện có)
  - `export includes defaults when a library is open, omits them without`.
  - `plan without a library: defaults null and warning`.
  - `plan counts affected chapters equal to previewDefaults` cho cùng `{provider, voice, rate}`.
  - `apply changes provider+voice, rate and autoJob` (đọc lại bằng `lib.getDefaults()`).
  - `apply with choices.defaults false leaves defaults alone`.
  - `defaults pointing at a provider imported in the same file works` (config ghi trước nên `checkVoice` thấy provider).
  - `defaults voice not in provider voices → provider kept, defaultsApplied false, warning` (Review Focus 4).
  - `defaults pointing at a skipped provider is dropped with a warning`.
  - `unchanged defaults: changed false, no write needed`.

- [ ] **Step 2: Run to verify fail** — `npx vitest run src/core/library/settings-transfer.test.ts`.

- [ ] **Step 3: Implement.** Gọi `setDefaults({provider, voice, rate})` rồi `setSettings({autoJob})` (không `keep`). Bắt `InputError`/lỗi từ `setDefaults` để tạo báo cáo một phần.

- [ ] **Step 4: Run to verify pass**; chạy cả `npx vitest run src/boundaries` để chắc không vi phạm ranh giới.

- [ ] **Step 5: Commit** — `git commit -m "feat(core): nhập/xuất kèm giọng mặc định, báo cáo một phần"`

---

### Task 4: Main: hộp thoại, ba lệnh API, token

**Files:**
- Modify: `src/main/controller.ts` (kiểu `Dialogs`, `READS`), `src/main/index.ts` (dialogs thật), `src/main/api.ts`, `src/main/controller.test.ts`

**Interfaces:**
- Consumes: Task 3.
- Produces:
  - `Dialogs.pickSettingsFile(): Promise<string | null>` (`showOpenDialog`, filter `json`); `Dialogs.saveSettingsFile(defaultName: string): Promise<string | null>` (`showSaveDialog`).
  - API: `exportSettings(): Promise<{ file: string; providers: number; includesKeys: false } | null>` (null = hủy); `previewImportSettings(): Promise<{ token: string; source: string; exportedAt: string | null; plan: SettingsPlan } | null>`; `applyImportSettings(token: unknown, choices: unknown): Promise<ImportReport>`.
  - `exportSettings` và `previewImportSettings` thêm vào `READS` (không phát `changed`); `applyImportSettings` thì có.

- [ ] **Step 1: Write the failing tests** (`controller.test.ts`, thêm `pickSettingsFile`/`saveSettingsFile` vào `dialogs` giả, trả đường dẫn trong thư mục tạm; mở rộng mock sẵn có)
  - `exportSettings: cancelled dialog does nothing` (không file, trả null).
  - `exportSettings writes a file without keys; no "changed" event`.
  - `previewImportSettings: cancelled returns null`; file quá 1 MiB bị từ chối (`InputError`) trước khi đọc hết.
  - `apply with a wrong token is refused`; `apply fails if the file changed after the preview` (sửa file giữa hai lệnh).
  - `apply imports providers, emits "changed", returns the report`.
  - `corrupt config.json → error code ProcessingError, file unchanged` (Review Focus 5; `UserConfigError` đi qua `providerCall`).
  - Renderer không có đối số đường dẫn: chữ ký `exportSettings()` và `previewImportSettings()` không nhận tham số (khẳng định `.length === 0`).

- [ ] **Step 2: Run to verify fail** — `npx vitest run src/main/controller.test.ts`.

- [ ] **Step 3: Implement** in `api.ts`: một biến cục bộ `pending: { token: string; path: string; digest: string } | null` (token = `randomUUID()`; `digest` = sha256 hex của văn bản file sau `readSettingsFile`). `previewImportSettings` mở hộp thoại, đọc (`readSettingsFile`), `parseSettingsFile`, `planSettingsImport(file, libOrNull, c.env)` — `lib` null khi chưa mở thư viện. `applyImportSettings` kiểm token, đọc lại file, so `digest` (khác → `InputError("File đã thay đổi sau khi xem trước, hãy chọn lại.")`), parse lại và `applySettingsImport`, xóa `pending`. Choices lọc: `skip` là mảng chuỗi, `skipAi` là mảng slot hợp lệ, `defaults` boolean. Mọi lỗi qua `providerCall`. Tên file mặc định `n2a-settings-${yyyy-mm-dd}.json`. Đây là chỗ giữ kế hoạch: spec để người xây quyết, đã chọn băm văn bản file (đơn giản, không phụ thuộc số chương lệch vốn có thể đổi hợp lệ).

- [ ] **Step 4: Run to verify pass.**

- [ ] **Step 5: Commit** — `git commit -m "feat(app): API xuất/nhập cài đặt với hộp thoại và token"`

---

### Task 5: Giao diện

**Files:**
- Modify: `src/renderer/src/view.ts`, `view.test.ts`, `SettingsScreen.tsx`, `styles.css`
- Create: `src/renderer/src/ImportSettingsDialog.tsx`

**Interfaces:**
- Consumes: Task 4 (`api.exportSettings`, `api.previewImportSettings`, `api.applyImportSettings`); `Modal`, `useUi` từ `ui.tsx`; mẫu `RemoveProviderDialog.tsx`.
- Produces: trong `view.ts`: `importActionLabel(a: "add" | "update" | "same"): string` (`"Thêm"`, `"Cập nhật"`, `"Không đổi"`), `importDefaultChecked(a): boolean` (`same` → false, còn lại true), `importChangeNote(c: ProviderChange): string[]` (các dòng: `"baseUrl đổi"`, `"Key sẽ bị xóa vì địa chỉ đổi. Nhập lại key."` khi `keyDropped`, `"Audio đã cache của provider này sẽ không dùng lại"` khi `cacheLost`).

- [ ] **Step 1: Write the failing tests** (`view.test.ts`): ba hàm trên với các trường hợp `add`, `update` có `keyDropped`+`cacheLost`, `same`.

- [ ] **Step 2: Run to verify fail** — `npx vitest run src/renderer/src/view.test.ts`.

- [ ] **Step 3: Implement** `view.ts`, rồi `ImportSettingsDialog` (props `{ preview, onClose(applied: boolean) }`: danh sách provider có hộp chọn theo `importDefaultChecked`, dòng `ai`, ô "Giọng mặc định" kèm số chương lệch (ẩn khi `plan.defaults` null), danh sách cảnh báo, nút Hủy/Nhập; sau Nhập hiện báo cáo gồm "Cần nhập key: …" và cảnh báo một phần). `SettingsScreen`: thêm `section.surface.settings-section` cuối, tiêu đề "Sao lưu và chuyển máy", hai nút "Xuất cài đặt..." và "Nhập cài đặt...", dòng cố định "File này không chứa key API. Bạn sẽ phải nhập lại key ở máy nhận. Kiểm tra cả phần tham số thêm của provider nếu bạn có dán token vào đó." Hủy hộp thoại file → không làm gì. Chạy lại `npx vitest run src/renderer/src/style-guard.test.ts`.

- [ ] **Step 4: Run to verify pass** — `npx vitest run src/renderer`.

- [ ] **Step 5: Commit** — `git commit -m "feat(app): mục Sao lưu và chuyển máy, hộp xác nhận nhập cài đặt"`

---

### Task 6: Tài liệu và kiểm tra cuối

**Files:**
- Modify: `AGENTS.md` (một dòng trong mục Providers: lõi ở `core/providers/transfer.ts` + `core/library/settings-transfer.ts`, file không chứa key, nhập là gộp, key bị xóa khi `baseUrl` đổi), `docs/thiet-ke-he-thong.md` (nếu có bảng module), spec (đánh dấu giai đoạn 1 xong).

- [ ] **Step 1:** Cập nhật các tài liệu trên.
- [ ] **Step 2:** `npm run check` → thành công (typecheck, test, build CLI và app, smoke), gồm `src/boundaries/repo.test.ts`.
- [ ] **Step 3:** `npm run build:cli && npm run build:app && xvfb-run -a npm run test:e2e:app` (Electron có màn hình); nếu môi trường không chạy được, ghi rõ chưa chạy.
- [ ] **Step 4:** Commit — `git commit -m "docs: xuất/nhập cài đặt (giai đoạn 1)"`.
