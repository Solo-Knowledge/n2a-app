# Provider custom — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bỏ Azure/Google/OpenAI, giữ Edge, cho người dùng khai báo nhiều provider custom theo chuẩn OpenAI thuộc hai loại (TTS và tạo ảnh), dùng TTS custom ở mọi chỗ đang dùng provider, và chuyển dữ liệu cũ về an toàn.

**Architecture:**
- `config.json` giữ mục custom dưới `providers.<id>` có `kind`. `src/core/providers/config.ts` đọc có kiểu, kiểm tra và ghi (ghi luôn dọn mục cũ không hợp lệ).
- Registry `base.ts` chỉ còn provider có code riêng (`edge`, `fake`). `getProvider(id)` / `getImageGenerator(id)` trong `index.ts` đọc mục custom từ file mỗi lần gọi và dựng `OpenAICompatibleTTS` / `OpenAICompatibleImage`.
- Khóa cache chunk thêm `cacheTag` (băm cấu hình provider); Edge không có nên khóa cũ giữ nguyên.
- Migration thư viện đưa truyện/mặc định dùng ba provider cũ về mặc định/Edge, để lại `settings.notice` hiện một lần.
- App: API mới (`createProvider`, `testProvider(id|null, kind, draft)`, `generateTestImage`, `takeNotice`), màn Cài đặt hai nhóm provider.

**Tech Stack:** TypeScript, Node 24 (`fetch`), `node:sqlite`, Electron 45, React, vitest.

**Spec:** `docs/superpowers/specs/2026-12-03-provider-custom-design.md` (thay phần provider làm sẵn của `2026-12-01-nhieu-provider-tts-design.md`).

## Global Constraints

- Hợp đồng với teammate nối (`docs/superpowers/specs/2026-12-03-noi-anh-bia-provider-custom-design.md` mục 2.1): tên `ImageGenerator`/`getImageGenerator`/`FakeImageGenerator` (không dùng `ImageProvider`, vốn là tên của `core/ai`); body ảnh `{...extra, model, prompt, n: 1}` và `n` là khóa cấm; `CUSTOM_KINDS` + `listCustomProviders(kind?, env)` không trả key; ghi `config.json` chỉ đụng khóa `providers`; không lớp nào tự thử lại `POST /images/generations` (tải `url` được thử lại 1 lần khi lỗi tạm thời, tối đa 20 MB, cùng `signal`); `core/providers` không import `core/ai`; migration của nhánh này sẽ là số 6 sau khi rebase, test hạ cấp ghi cứng số phiên bản, không dùng `SCHEMA_VERSION - 1`.

- Mọi chữ người dùng thấy bằng tiếng Việt.
- `core/providers` và `core/user-config.ts` không import `core/library` (được import `core/text/loader` để dùng `InputError`). Không thêm dependency, chỉ `fetch` qua `http.ts`.
- Không tạo hay sửa `src/core/ai/` (vùng của teammate khác). API ảnh custom phải gọi được từ đó: thuần, không import UI hay library.
- Id provider custom: `c-` + 6 ký tự `[a-z0-9]`, sinh khi tạo, không đổi, không trùng id đã có.
- Khóa `extra` cấm — TTS: `model`, `input`, `voice`, `speed`; ảnh: `model`, `prompt`, `n`.
- `maxChunkChars`: mặc định 4000, nguyên trong 200–10000.
- Giọng đặc biệt `*`, tên `Giọng mặc định của model`, khi danh sách `voices` rỗng; khi đó không gửi `voice`.
- `speed` chỉ gửi khi `rate ≠ 1`, kẹp 0.25–4. `response_format` mặc định `"mp3"` khi `extra` không đặt.
- Thông điệp cố định:
  - `Provider '<id>' không còn tồn tại. Hãy chọn giọng khác cho truyện.`
  - `Gateway trả về định dạng audio không hỗ trợ (chỉ nhận mp3/wav)`
  - `Gateway không có /models nên chưa kiểm tra được key và model. Hãy bấm Tạo ảnh thử.`
  - `N truyện dùng Azure/Google/OpenAI đã chuyển về giọng mặc định.`
  - `Giọng mặc định (Azure/Google/OpenAI) đã đổi về Edge · vi-VN-HoaiMyNeural; M truyện theo mặc định sẽ đọc bằng giọng này.`
  - `Đổi model hoặc tham số chỉ áp dụng cho chương làm sau; video đã có không bị đánh dấu làm lại.`
- Timeout tạo ảnh 120 giây. `testConnection` TTS = synthesize `Xin chào.` với giọng đầu tiên; ảnh = `GET {baseUrl}/models`.
- `N2A_PROVIDER=fake`: thay mọi provider TTS; với custom TTS chỉ thay `synthesize`/`testConnection`, `listVoices` vẫn trả giọng đã cấu hình. Provider ảnh dùng `FakeImageGenerator` (PNG cố định).
- Kiểm tra cuối: `N2A_OUT_DIR=<tmpdir> npm run check`.

## Review Focus

1. `config.json` có mục `google` cũ + một mục custom: đọc bỏ qua mục cũ, lần ghi kế tiếp xóa nó, mục custom và `library` còn nguyên. Test ở Task 1.
2. Base URL có dấu `/` cuối (`http://localhost:20128/v1/`) không được thành `//audio/speech`. Test ở Task 2 và Task 3.
3. Sửa provider mà ô key để trống: giữ key cũ; bấm "Xóa key" thì ghi key rỗng và không gửi header `Authorization`. Test ở Task 2 (header) và Task 6 (merge).
4. Thư viện mở bằng bản mới mà truyện dùng `openai`: truyện về mặc định, tốc độ riêng giữ, notice đúng số, `takeNotice()` lần hai trả null. Test ở Task 5.
5. Id provider ảnh dùng làm giọng (`story set --provider c-img`, `getProvider`) phải bị từ chối, kể cả khi `N2A_PROVIDER=fake`. Test ở Task 4.

---

### Task 1: Cấu hình provider custom trong `config.json`

**Files:**
- Modify: `src/core/providers/config.ts` (viết lại)
- Test: `src/core/providers/config.test.ts` (mới); sửa `src/core/library/config.test.ts`, `src/core/user-config.test.ts` chỗ dùng `readProviderSettings`/`writeProviderSettings`

**Interfaces — Produces (`config.ts`):**
- `type CustomKind = "tts" | "image"`
- `type CustomTTSConfig = { id: string; kind: "tts"; label: string; baseUrl: string; apiKey: string; model: string; extra: Record<string, unknown>; voices: string[]; maxChunkChars: number }`
- `type CustomImageConfig = { id: string; kind: "image"; label: string; baseUrl: string; apiKey: string; model: string; extra: Record<string, unknown> }`
- `type CustomProviderConfig = CustomTTSConfig | CustomImageConfig`
- `type CustomDraft = Omit<CustomTTSConfig, "id" | "kind">` / `Omit<CustomImageConfig, "id" | "kind">` (union theo kind, dùng khi validate)
- `RESERVED_EXTRA: Record<CustomKind, string[]>`, `DEFAULT_MAX_CHUNK_CHARS = 4000`
- `parseCustomEntry(id: string, raw: unknown): CustomProviderConfig | null` — sai kiểu/thiếu kind/kind lạ → null.
- `readCustomProviders(env?, kind?: CustomKind): CustomProviderConfig[]` theo thứ tự trong file.
- `readCustomProvider(id: string, env?): CustomProviderConfig | null`
- `validateCustomProvider(cfg: CustomProviderConfig): CustomProviderConfig` — chuẩn hóa (trim, bỏ `/` cuối baseUrl, voices trim + bỏ trùng + bỏ rỗng) và ném `InputError` (từ `../text/loader`) khi: label rỗng, baseUrl không phải `http(s)://`, extra không phải object, khóa cấm (`Tham số thêm không được chứa khóa 'voice' (app tự đặt).`), maxChunkChars ngoài 200–10000.
- `saveCustomProvider(cfg: CustomProviderConfig, env?): Promise<void>` — validate rồi ghi qua `updateUserConfig`; mọi lần ghi (cả remove) chỉ đụng khóa `providers`, xóa các mục **không có `kind`** (azure/google/openai cũ) và giữ nguyên mục có `kind` lạ (vd `"text"` của nhánh nối).
- `newProviderId(env?, rand?): string` — id mới tránh mọi khóa trong `providers` (cả mục bị bỏ qua) và `edge`/`fake`.
- `CUSTOM_KINDS`, `type CustomProviderEntry` (không có `apiKey`, có `hasKey`), `listCustomProviders(kind?, env?)`.
- `removeCustomProvider(id: string, env?): Promise<void>`
- `newCustomId(taken: Iterable<string>, rand?: () => number): string`

- [ ] **Step 1: Write failing tests** (`config.test.ts`):
  - `ignores entries without a known kind, including the old azure/google/openai ones` → file `{providers:{google:{apiKey:"k"}, x:{kind:"lạ"}, "c-aaaaaa":{kind:"tts",…}}}` → `readCustomProviders(env)` chỉ có `c-aaaaaa`.
  - `the next write drops the old entries and keeps library` → sau `saveCustomProvider(img)` file còn `library`, không còn `google`.
  - `typed fields are checked`: `voices: "alloy"` (không phải mảng) → entry null; `maxChunkChars` thiếu → 4000; `extra` thiếu → `{}`.
  - `reserved extra keys are refused with their name` → `extra:{voice:"x"}` TTS → `InputError` khớp `/'voice'/`; `extra:{prompt:"x"}` ảnh → InputError; `extra:{voice:"x"}` ảnh → OK.
  - `baseUrl trailing slash is trimmed`; `maxChunkChars 100 is refused`.
  - `newCustomId avoids taken ids and matches /^c-[a-z0-9]{6}$/` (rand giả trả cùng chuỗi lần đầu).
  - `removeCustomProvider removes only that entry`.
  - `saving into an unparsable config.json is refused and the file is unchanged` (giữ ý test cũ).
- [ ] **Step 2:** `npx vitest run src/core/providers/config.test.ts` → FAIL.
- [ ] **Step 3:** Implement. Xóa `readProviderSettings`/`writeProviderSettings`, sửa các test cũ dùng chúng.
- [ ] **Step 4:** `npx vitest run src/core` → PASS (trừ test sẽ đổi ở Task 4: được phép đỏ tạm ở registry/ui nếu phụ thuộc hàm cũ — sửa ngay trong task này nếu chỉ là import).
- [ ] **Step 5:** Commit `feat(core): cấu hình provider custom trong config.json`.

### Task 2: `OpenAICompatibleTTS` và khóa cache theo cấu hình

**Files:**
- Create: `src/core/providers/openai-compatible.ts`, test `openai-compatible.test.ts`
- Modify: `src/core/providers/base.ts` (`TTSProvider.cacheTag?: string`), `src/core/providers/http.ts` (lỗi HTTP mang `status`), `src/core/pipeline.ts` (khóa cache)
- Test: `src/core/pipeline.test.ts` (khóa cache)

**Interfaces — Produces:**
- `http.ts`: `class HttpStatusError extends PermanentProviderError { readonly status: number }` cho mọi lỗi cố định có mã HTTP (401/403 và 4xx khác); thông điệp giữ nguyên.
- `openai-compatible.ts`:
  - `const DEFAULT_VOICE_ID = "*"`
  - `customCacheTag(cfg: { baseUrl: string; model: string; extra: Record<string, unknown> }): string` (sha256 16 hex của JSON ổn định)
  - `class OpenAICompatibleTTS implements TTSProvider` — `constructor(cfg: CustomTTSConfig, o?: { fetch?: Fetch })`; `name = cfg.id`; `maxChunkChars = cfg.maxChunkChars`; `cacheTag`; `synthesize`, `listVoices`, `testConnection`.
  - `detectAudioFormat(b: Uint8Array): "mp3" | "wav" | null`
- Pipeline: khóa = `provider.cacheTag ? name\0cacheTag\0part\0text : name\0part\0text`.

- [ ] **Step 1: Write failing tests** (fetch giả như `openai.test.ts` cũ):
  - body = `{...extra, model, input}` + `response_format:"mp3"` khi extra không đặt; extra đặt `response_format:"wav"` thì giữ wav.
  - giọng `*` → không có `voice`; giọng `nova` → `voice:"nova"`.
  - `rate=1` → không có `speed`; `rate=9` → 4; `rate=0.1` → 0.25.
  - key rỗng → headers không có `Authorization`; key `K` → `Bearer K`.
  - URL `http://h/v1/` + `/audio/speech` → `http://h/v1/audio/speech`.
  - bytes `RIFF…` → `wav`; `ID3…` và `0xFF 0xFB…` → `mp3`; `{"x":1}` → `PermanentProviderError` đúng thông điệp.
  - `listVoices()` với voices rỗng → `[{id:"*",name:"Giọng mặc định của model",language:"vi",gender:null}]`; với `["alloy"]` → language `vi`.
  - `testConnection` gọi `/audio/speech` với input `Xin chào.` và giọng đầu tiên.
  - `cacheTag` đổi khi model hoặc extra đổi, không đổi khi apiKey/label đổi.
  - `providerContract("openai-compatible (fetch giả)", …, "alloy")` với fetch giả trả WAV im lặng (`silentWav`).
  - `pipeline.test.ts`: `a provider cacheTag changes the chunk cache key; none keeps the old key` — chạy convert hai lần với FakeProvider có `cacheTag` khác nhau → lần hai không lấy từ cache; không có cacheTag → `chunksFromCache` như cũ.
- [ ] **Step 2:** `npx vitest run src/core/providers/openai-compatible.test.ts src/core/pipeline.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Chạy lại → PASS.
- [ ] **Step 5:** Commit `feat(core): provider TTS tương thích OpenAI, khóa cache theo cấu hình`.

### Task 3: Provider ảnh `OpenAICompatibleImage`

**Files:**
- Create: `src/core/providers/image-base.ts`, `src/core/providers/openai-compatible-image.ts`, `src/core/providers/fake-image.ts`, test `openai-compatible-image.test.ts`

**Interfaces — Produces:**
- `image-base.ts`: `type ImageFormat = "png" | "jpeg" | "webp"`; `type GeneratedImage = { data: Uint8Array; format: ImageFormat }`; `interface ImageGenerator { readonly name: string; generate(prompt: string, signal?: AbortSignal): Promise<GeneratedImage>; testConnection(signal?: AbortSignal): Promise<{ note: string | null }> }`; `detectImageFormat(b: Uint8Array): ImageFormat | null`.
- `openai-compatible-image.ts`: `const IMAGE_TIMEOUT_MS = 120_000`; `class OpenAICompatibleImage implements ImageGenerator` — `constructor(cfg: CustomImageConfig, o?: { fetch?: Fetch; timeoutMs?: number })`.
  - `generate`: `POST {baseUrl}/images/generations` body `{...extra, model, prompt}`; `data[0].b64_json` → giải mã; `data[0].url` → GET url **không** gửi key; không có ảnh → `PermanentProviderError` `Gateway không trả về ảnh.`; định dạng lạ → `PermanentProviderError` `Gateway trả về định dạng ảnh không hỗ trợ (chỉ nhận png/jpeg/webp)`.
  - `testConnection`: `GET {baseUrl}/models` có key; 2xx → `{note:null}`; `HttpStatusError` 404/405 → `{note: <thông điệp cố định>}`; còn lại ném.
- `fake-image.ts`: `class FakeImageGenerator implements ImageGenerator` (name `fake`, trả PNG 1×1 cố định, `testConnection` → `{note:null}`); `export const FAKE_PNG: Uint8Array`.

- [ ] **Step 1: Write failing tests:** b64 PNG → `{format:"png"}` đúng byte; url → lần gọi thứ hai GET url đó, không có Authorization; JPEG (`FF D8 FF`) và WebP (`RIFF....WEBP`) nhận đúng; byte lạ → lỗi cố định; `data: []` → lỗi; timeout: `timeoutMs: 20` + fetch treo tới khi abort → `TransientProviderError`; testConnection 404 → note, 401 → `PermanentProviderError`; `FakeImageGenerator` trả PNG.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(core): provider tạo ảnh tương thích OpenAI`.

### Task 4: Registry mới, bỏ Azure/Google/OpenAI, CLI

**Files:**
- Delete: `src/core/providers/{azure,google,openai}.ts` và các `*.test.ts`, `*.network.test.ts` của chúng
- Create: `src/core/providers/openai-compatible.network.test.ts`
- Modify: `src/core/providers/base.ts` (bỏ `ProviderField`, `ProviderSettings`, `DISPLAY_ORDER`, `providerMetas`, `createProvider`, `notConfiguredMessage`), `src/core/providers/index.ts`, `src/core/providers/registry.test.ts`, `src/cli/main.ts`, `src/cli/main.test.ts`, `src/core/library/library.test.ts` (thông điệp mới), `src/core/providers/edge.test.ts`

**Interfaces — Produces (`index.ts`):**
- `registerProvider(meta: { name: string; label: string; hidden?: boolean }, factory: () => TTSProvider)` (base.ts) ; `builtinProviders(): { name: string; label: string }[]` (không hidden) — Edge.
- `getProvider(id: string, env?): TTSProvider` — builtin → registry (tôn trọng `N2A_PROVIDER`); custom `kind:"tts"` → `ttsFromConfig`; custom khác kind → `UnknownProviderError`; không có → `UnknownProviderError("Provider '<id>' không còn tồn tại. Hãy chọn giọng khác cho truyện.")`, trừ khi `N2A_PROVIDER` đặt (khi đó trả provider đóng vai, như cũ).
- `ttsFromConfig(cfg: CustomTTSConfig, env?): TTSProvider` — có `N2A_PROVIDER`: object `{ name: <tên đóng vai>, maxChunkChars, listVoices: thật, synthesize/testConnection: của provider đóng vai }`.
- `getImageGenerator(id: string, env?): ImageGenerator`; `imageGeneratorFromConfig(cfg: CustomImageConfig, env?): ImageGenerator` (`N2A_PROVIDER=fake` → `FakeImageGenerator`).
- `listCustomImageGenerators(env?): CustomImageConfig[]` (tái xuất `readCustomProviders(env,"image")`) — cho `src/core/ai`.
- `testProvider(p: TTSProvider, signal?)` giữ.
- CLI `voices`: `--provider` không mặc định; không có thì liệt kê Edge rồi mọi custom TTS, mỗi dòng `provider\tid\tgender\tname`; có `--provider` thì giữ định dạng cũ. `--json` (mới) in mảng `{provider,id,name,language,gender}`.

- [ ] **Step 1: Write failing tests** (`registry.test.ts` viết lại):
  - `getProvider of a missing id says it no longer exists` (khớp thông điệp cố định).
  - `an image provider id is not a TTS provider` → `UnknownProviderError`, kể cả với `N2A_PROVIDER: "fake"`.
  - `a saved tts entry builds OpenAICompatibleTTS named by its id`, đọc lại file mỗi lần (lưu → đổi model → `cacheTag` khác).
  - `N2A_PROVIDER=fake keeps the configured voices of a custom provider` → `listVoices()` là `alloy, nova`; `synthesize` trả wav giả; `edge` → `fake`.
  - `getImageGenerator` ngược lại: tts id → Unknown; image id + fake → `FakeImageGenerator`.
  - `main.test.ts`: `voices without --provider lists Edge and every custom tts provider` (`N2A_PROVIDER=fake`, cfg có một tts `c-aaaaaa` voices `alloy`) → chứa `edge\tfake-vi` và `c-aaaaaa\talloy`; `--json` → mảng có `provider`.
  - `library.test.ts`: chỗ cũ mong `Chưa cấu hình provider …` đổi sang `không còn tồn tại`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement; network test dùng `N2A_OAI_BASE_URL`, `N2A_OAI_KEY`, `N2A_OAI_MODEL`, `N2A_OAI_VOICE` (tùy, mặc định `*`) và `describe.skipIf`.
- [ ] **Step 4:** `npm run typecheck` sẽ còn đỏ ở `src/main`/`renderer` — để Task 6/7. `npx vitest run src/core src/cli src/boundaries` → PASS.
- [ ] **Step 5:** Commit `feat(core)!: provider custom thay Azure/Google/OpenAI trong registry và CLI`.

### Task 5: Migration dữ liệu cũ và thông báo một lần

**Files:**
- Modify: `src/core/library/store.ts` (migration mới cuối `MIGRATIONS`), `src/core/library/library.ts` (`takeNotice`), `src/cli/library-cli.ts` (in notice ra stderr khi mở thư viện)
- Test: `src/core/library/open.test.ts`, `src/cli/library-cli.test.ts`

**Interfaces — Produces:** `Library.takeNotice(): string | null` (đọc và xóa `settings.notice` trong một transaction).

Migration (một chuỗi SQL): `ALTER TABLE settings ADD COLUMN notice TEXT;` → tính notice bằng `CASE`/subquery trước khi đổi dữ liệu (M = số truyện `provider IS NULL OR provider IN (...)`, hai câu nối bằng một dấu cách, không có gì → NULL) → `UPDATE stories SET provider=NULL, voice=NULL WHERE provider IN ('azure','google','openai')` → `UPDATE settings SET provider='edge', voice='vi-VN-HoaiMyNeural' WHERE provider IN (...)`.

- [ ] **Step 1: Write failing tests** (`open.test.ts`; dựng thư viện "cũ" bằng cách tạo thư viện mới, `ALTER TABLE settings DROP COLUMN notice`, `PRAGMA user_version = 4` (số ghi cứng), ghi dữ liệu azure/google/openai bằng SQL, rồi mở lại):
  - `stories on azure/google/openai go back to the default, their rate stays` + notice `2 truyện dùng Azure/Google/OpenAI đã chuyển về giọng mặc định.`
  - `a default on openai becomes edge HoaiMy and the notice counts stories on the default` → cả hai câu.
  - `nothing to move leaves no notice`; `takeNotice returns it once`.
  - `library-cli.test.ts`: `a library notice is printed once to stderr, never into --json`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** `npx vitest run src/core/library src/cli` → PASS.
- [ ] **Step 5:** Commit `feat(library): chuyển truyện dùng Azure/Google/OpenAI về mặc định, báo một lần`.

### Task 6: API main / IPC

**Files:**
- Modify: `src/main/api.ts`, `src/main/controller.ts`, `src/main/controller.test.ts`

**Interfaces — Produces (renderer gọi qua `api.*`):**
- Controller deps: `providers?: { tts(id: string, draft?: CustomTTSConfig): TTSProvider; image(id: string, draft?: CustomImageConfig): ImageGenerator }`; method `ttsProvider(id, draft?)`, `imageProvider(id, draft?)` (mặc định `getProvider`/`ttsFromConfig`, `getImageGenerator`/`imageGeneratorFromConfig`).
- `type ProviderDraftIn = { label: string; baseUrl: string; apiKey: string; clearKey?: boolean; model: string; extra: Record<string, unknown>; voices?: string[]; maxChunkChars?: number }`
- `providers(): { id: string; kind: CustomKind; label: string; builtin: boolean; configured: boolean; values: null | { label; baseUrl; model; extra; voices: string[]; maxChunkChars: number | null; hasKey: boolean } }[]` — Edge đầu, `values: null`.
- `createProvider(kind, draft) → { id }`; `saveProvider(id, draft) → null`; `testProvider(id | null, kind, draft) → { voices: Voice[]; note: string | null }`; `generateTestImage(id | null, draft, prompt) → { dataUrl: string; format: ImageFormat; ms: number }`; `providerVoices(id)`; `previewVoice(id, voice, draft?)`; `previewRemoveProvider(id)` (ảnh → `{ blockedByDefault:false, stories:[], inConfig }`); `removeProvider(id)`; `takeNotice() → string | null`.
- Merge nháp: key trống và không `clearKey` → key đã lưu; `clearKey` → `""`.
- `READS` thêm `generateTestImage`, `takeNotice` không (nó ghi).

- [ ] **Step 1: Write failing tests** (viết lại khối provider của `controller.test.ts`):
  - `createProvider saves a tts entry and providers() lists it after Edge without its key` (`hasKey:true`, không có `apiKey` ở đâu trong JSON trả về).
  - `saveProvider with a blank key keeps the saved one; clearKey empties it`.
  - `testProvider(null, "tts", draft) tries the draft and saves nothing`; `testProvider(id, …)` merge key đã lưu.
  - `a reserved extra key is an InputError naming the key`.
  - `testProvider for an image provider returns its note`; `generateTestImage returns a png data URL` (provider ảnh giả).
  - `previewRemoveProvider of an image provider has no stories`; `removeProvider` xóa mục; Edge không xóa được.
  - `takeNotice returns the library notice once`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** `npx vitest run src/main` → PASS.
- [ ] **Step 5:** Commit `feat(app): API provider custom (TTS và ảnh)`.

### Task 7: Màn Cài đặt và nhãn provider trong app

**Files:**
- Modify: `src/renderer/src/SettingsScreen.tsx`, `ProviderDialog.tsx` (Edge + TTS custom), `RemoveProviderDialog.tsx`, `DefaultVoiceDialog.tsx`, `StoryDialog.tsx`, `StoryScreen.tsx`, `JobsScreen.tsx`/`Sidebar.tsx` (nơi dùng `queueView`), `App.tsx` (toast notice), `view.ts`, `view.test.ts`, `api.ts` (`useProviderLabels`), `styles.css` (nếu cần)
- Create: `src/renderer/src/ImageGeneratorDialog.tsx`, `src/renderer/src/CustomFields.tsx`

**Interfaces — Produces (`view.ts`, thuần, có test):**
- `providerLabel(id: string, labels?: Record<string, string>): string` (Edge mặc định "Edge"); `voiceLabel(provider, voice, labels?)` — giọng `*` hiện `Giọng mặc định của model`.
- `parseExtra(text: string): { ok: true; value: Record<string, unknown> } | { ok: false; error: string }` (rỗng → `{}`; không phải object → `Tham số thêm phải là một JSON object.`; sai cú pháp → `JSON không hợp lệ: …`).
- `parseVoices(text: string): string[]` (tách theo dấu phẩy/xuống dòng, trim, bỏ rỗng/trùng).
- `removedVoicesWarning(saved: string[], next: string[], usage: { storiesByVoice: Record<string, number>; defaultVoice: string | null }): string | null`.
- `providerStatus(p: { id: string; builtin: boolean }, lastTest)` → Edge `Sẵn sàng`, custom `Đã cấu hình`/`Lỗi kết nối`.
- `api.ts`: `useProviderLabels(): Record<string, string>`.

UI: hai nhóm “Provider đọc (TTS)” / “Provider tạo ảnh”, mỗi nhóm có nút thêm; hàng có `data-provider=<id>`; hộp TTS gồm Tên, Base URL, API key (+ nút “Xóa key” khi `hasKey`), Model, Giọng, Độ dài chunk tối đa, Tham số thêm (JSON, lỗi hiện ngay dưới ô), Kiểm tra kết nối, danh sách giọng nghe thử, đặt làm mặc định, Lưu / Lưu dù chưa kiểm tra được, ghi chú cố định về model/tham số khi sửa; hộp ảnh: các trường chung + Prompt thử (mặc định `A cute cat wearing a hat`) + Tạo ảnh thử (ảnh `data:` + `W×H · format · x,y s`), tạo ảnh thử thành công cũng tính là kiểm tra thành công. Xóa provider ảnh: `confirm` đơn giản. App hiện `takeNotice()` bằng toast `warn` khi thư viện ở trạng thái ready.

- [ ] **Step 1: Write failing tests** (`view.test.ts`): `parseExtra` (rỗng, object, mảng, sai cú pháp); `parseVoices("alloy, nova\nalloy,") → ["alloy","nova"]`; `voiceLabel("c-x","*",{"c-x":"Gateway"}) → "Gateway · Giọng mặc định của model"`; `removedVoicesWarning(["alloy","nova"],["alloy"],{storiesByVoice:{nova:2},defaultVoice:null})` chứa `nova` và `2 truyện`; không bỏ giọng nào → null; `providerStatus` mới.
- [ ] **Step 2:** FAIL. **Step 3:** Implement view + màn hình. **Step 4:** `npm run typecheck && npx vitest run src/renderer` → PASS.
- [ ] **Step 5:** Commit `feat(app): màn Cài đặt quản lý provider custom TTS và ảnh`.

### Task 8: E2E và tài liệu

**Files:**
- Modify: `scripts/e2e/app.mjs` (thay đoạn Google bằng: thêm provider TTS custom, kiểm tra kết nối, nghe thử, đặt mặc định; thêm provider ảnh, tạo ảnh thử), `AGENTS.md`, `docs/thiet-ke-he-thong.md`, `docs/nghiep-vu.md`, `docs/cli-json.md`, `docs/superpowers/specs/2026-11-30-n2a-roadmap-design.md`, ghi chú đầu `docs/superpowers/specs/2026-12-01-nhieu-provider-tts-design.md`, `README.md` nếu nhắc ba provider cũ, `.github/workflows/network.yml` không sửa (bot không sửa workflow; ghi chú trong báo cáo).

- [ ] **Step 1:** Sửa e2e, chạy `npm run build:cli && npm run build:app && xvfb-run -a npm run test:e2e:app` nếu môi trường có; nếu không chạy được thì ghi rõ.
- [ ] **Step 2:** Cập nhật tài liệu (Providers, biến `N2A_OAI_*`, khóa cache gồm cấu hình provider, không đánh dấu lệch khi sửa provider, `voices --json`, notice).
- [ ] **Step 3:** `N2A_OUT_DIR=$(mktemp -d) npm run check` → PASS.
- [ ] **Step 4:** Commit `test(e2e)+docs: provider custom`.
