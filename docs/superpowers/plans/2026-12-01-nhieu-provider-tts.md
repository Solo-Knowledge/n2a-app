# Nhiều provider TTS — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cho phép cấu hình Azure, Google và OpenAI bên cạnh Edge (cố định), chọn giọng = cặp provider + giọng cho mặc định và từng truyện, với hộp xác nhận khi đổi giọng mặc định và khi xóa provider.

**Architecture:**
- Key nằm trong `config.json` của người dùng. Một module core cấp thấp lo đọc và ghi kiểu gộp.
- Registry provider tạo provider từ cấu hình đó. Provider chưa cấu hình thì báo lỗi `ProviderNotConfigured`.
- Database thư viện lưu `provider` cạnh `voice`, cả trong `settings` và `stories`.
- Worker chọn provider theo từng chương, đọc cấu hình mới mỗi lần.
- App thêm các lệnh API và giao diện Cài đặt mới. CLI thêm `--provider` và `--keep`.

**Tech Stack:** TypeScript, Node 24 (`fetch` sẵn có), `node:sqlite`, Electron 45, React, vitest.

**Spec:** `docs/superpowers/specs/2026-12-01-nhieu-provider-tts-design.md`

## Global Constraints

**Ngôn ngữ**
- Mọi chữ người dùng thấy (CLI, UI, lỗi) đều bằng tiếng Việt.

**Ranh giới module**
- `core` không import `electron`, `cli`, `main` hay `renderer`.
- Module core cấp thấp (`core/providers`, `core/user-config.ts`) không import `core/library`.
- Gọi REST bằng `fetch`, **không thêm SDK hay dependency mới**.

**Database**
- Migration mới thêm vào cuối `MIGRATIONS` trong `src/core/library/store.ts`. Không sửa bước cũ.
- Bất biến: `stories.provider` và `stories.voice` cùng null hoặc cùng khác null.

**Cấu hình người dùng**
- Ghi `config.json` luôn gộp (đọc → sửa → ghi file tạm → đổi tên).
- Trên nền không phải Windows, đặt quyền `0600`.

**Provider**
- Edge luôn có, không xóa được, không cần cấu hình.
- Tên provider: `edge`, `azure`, `google`, `openai` (và `fake` cho test).
- Câu nghe thử, đúng từng chữ: `Xin chào, đây là giọng đọc thử của n2a.`
- Thông điệp khi provider chưa cấu hình, đúng từng chữ: `Chưa cấu hình provider <Nhãn>. Vào Cài đặt › Provider để nhập key.` (Nhãn: `Azure AI Speech`, `Google Cloud TTS`, `OpenAI TTS`).

**Biến môi trường**
- `N2A_PROVIDER=fake`: provider giả đóng vai **mọi** provider (app và worker). Chương ghi `video_provider` bằng tên provider *hiệu lực*, không phải `fake`.
- `N2A_CONFIG_DIR`: thư mục cấu hình dùng trong test.

**UI**
- Dùng token và class trong `styles.css`, icon `lucide-react`, không emoji trong `*.tsx` (`style-guard.test.ts` kiểm tra).

**Kiểm tra cuối:** `N2A_OUT_DIR=<tmpdir> npm run check` phải qua.

## Review Focus

1. **Đổi thư viện không được làm mất key, lưu key không được làm mất thư viện.**
   - `controller.chooseLibrary` và `initLibrary` gọi `writeConfiguredLibrary`. Hàm này hiện ghi đè cả file.
   - Test nằm ở Task 1.
2. **Thư viện cũ mở bằng bản mới.**
   - Truyện có `voice` cũ phải thành `provider='edge'`.
   - Video đã có **không** bị đánh dấu lệch.
   - Test nằm ở Task 6.
3. **Provider chưa cấu hình giữa hàng đợi.**
   - Chỉ chương của truyện đó lỗi, có thông điệp chuẩn.
   - Chương kế tiếp dùng Edge vẫn chạy.
   - Hàng đợi không tạm dừng.
   - Test nằm ở Task 9.
4. **`keep` chứa slug của truyện đang ghim giọng riêng, hoặc slug không tồn tại.** Phải báo `InputError` và không đổi gì. Test nằm ở Task 7.
5. **Lưu key với ô bí mật để trống khi sửa.** Phải giữ key cũ, không ghi chuỗi rỗng. Test nằm ở Task 10.

---

### Task 1: Module cấu hình người dùng (đọc và ghi gộp)

**Files:**
- Create: `src/core/user-config.ts`
- Create: `src/core/user-config.test.ts`
- Modify: `src/core/library/config.ts` (dùng module mới; `configDir` và `configFile` chuyển sang đây và được re-export lại)

**Interfaces:**
- Produces:
  - `configDir(env?)` và `configFile(env?)`: dời nguyên từ `library/config.ts`.
  - `readUserConfig(env?): Record<string, unknown>`: file thiếu hoặc hỏng thì trả `{}`.
  - `updateUserConfig(fn: (cur: Record<string, unknown>) => Record<string, unknown>, env?): Promise<void>`: ghi gộp, ghi file tạm rồi đổi tên, quyền `0600` khi không phải Windows.
- `library/config.ts`:
  - `readConfiguredLibrary` đọc qua `readUserConfig`;
  - `writeConfiguredLibrary` ghi qua `updateUserConfig((c) => ({ ...c, library: path }))`.

- [ ] **Step 1: Write failing tests** trong `user-config.test.ts` (mỗi test dùng `N2A_CONFIG_DIR` trỏ vào thư mục tạm riêng):
  - `writeConfiguredLibrary keeps providers`:
    - ghi tay `{"providers":{"google":{"apiKey":"k"}}}`;
    - gọi `writeConfiguredLibrary("/x", env)`;
    - kỳ vọng `readUserConfig(env)` bằng `{ providers: { google: { apiKey: "k" } }, library: "/x" }`.
  - `updateUserConfig keeps library`: ngược lại với test trên.
  - `broken json reads as empty`: kỳ vọng `readUserConfig` trả `{}`.
  - `file mode is 0600` (dùng `test.skipIf(process.platform === "win32")`): kỳ vọng `statSync(file).mode & 0o777` bằng `0o600`.
- [ ] **Step 2:** `npx vitest run src/core/user-config.test.ts`. Expected: FAIL (module chưa có).
- [ ] **Step 3:** Implement `user-config.ts` và chuyển `library/config.ts` sang dùng nó. Các export hiện có của `core/library/index.ts` giữ nguyên tên.
- [ ] **Step 4:** `npx vitest run src/core/user-config.test.ts src/core/library/open.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(core): cấu hình người dùng ghi gộp, quyền 0600`.

### Task 2: Khung provider (registry có cấu hình, lỗi chưa cấu hình, HTTP, kiểm tra kết nối)

**Files:**
- Modify: `src/core/providers/base.ts`
- Modify: `src/core/providers/index.ts`
- Create: `src/core/providers/config.ts`
- Create: `src/core/providers/http.ts`
- Test: `src/core/providers/registry.test.ts`
- Test: `src/core/providers/http.test.ts`
- Modify: `src/cli/main.ts` (`--provider` dùng `getProvider(name)` mới; không đổi hành vi)

**Interfaces:**
- Produces trong `base.ts`:
  - `TTSProvider.testConnection?(signal?: AbortSignal): Promise<void>`: thêm vào interface, là phương thức tùy chọn.
  - `class ProviderNotConfigured extends PermanentProviderError`.
  - `type ProviderField = { id: string; label: string; secret: boolean }`.
  - `type ProviderMeta = { name: string; label: string; free: boolean; removable: boolean; fields: ProviderField[] }`.
  - `type ProviderSettings = Record<string, string>`.
  - `registerProvider(meta: ProviderMeta, factory: (cfg: ProviderSettings) => TTSProvider)`: đổi chữ ký. `fields` rỗng nghĩa là không cần cấu hình.
  - `providerMeta(name): ProviderMeta` (tên lạ thì ném `UnknownProviderError`).
  - `providerMetas(): ProviderMeta[]` theo thứ tự: edge, azure, google, openai. `fake` không có trong danh sách hiển thị (đánh dấu `hidden`).
- Produces trong `config.ts`:
  - `readProviderSettings(name, env?): ProviderSettings | null`, đọc `providers[name]` từ `readUserConfig`;
  - `writeProviderSettings(name, cfg: ProviderSettings | null, env?)`: giá trị `null` thì xóa mục.
- Produces trong `index.ts`:
  - `getProvider(name, env = process.env): TTSProvider`:
    - `N2A_PROVIDER` có giá trị và khác `name` thì trả provider đó (đóng vai);
    - provider cần cấu hình mà thiếu bất kỳ trường nào thì ném `ProviderNotConfigured` với thông điệp chuẩn.
  - `providerFromSettings(name, cfg, env?)`: dùng cho bản nháp chưa lưu, cũng tôn trọng `N2A_PROVIDER`.
  - `testProvider(p: TTSProvider, signal?)`: gọi `p.testConnection()` nếu có, nếu không thì gọi `p.listVoices("vi")`.
- Produces trong `http.ts`:
  - `type Fetch = typeof fetch`;
  - `requestBytes(fetchFn, label, url, init, signal?): Promise<Uint8Array>`;
  - `requestJson<T>(...)`: cùng tham số, trả `Promise<T>`.
  - Phân loại lỗi:
    - 401 và 403 → `PermanentProviderError` với `${label}: key không hợp lệ hoặc không có quyền (HTTP 401)`;
    - 400 và 404 → lỗi cố định kèm nội dung lỗi rút gọn tối đa 200 ký tự;
    - 408, 429, 5xx và lỗi `fetch` (trừ `AbortError`) → `TransientProviderError`;
    - `AbortError` ném lại nguyên.

- [ ] **Step 1: Write failing tests**
  - `registry.test.ts`:
    - `providerMetas()` trả `["edge","azure","google","openai"]`. Edge có `removable: false` và `fields: []`.
    - `getProvider("google", env)` với thư mục cấu hình rỗng ném `ProviderNotConfigured`, khớp `/Chưa cấu hình provider Google Cloud TTS\. Vào Cài đặt › Provider để nhập key\./`.
    - Với `N2A_PROVIDER: "fake"`, `getProvider("google", env).name` bằng `"fake"`.
    - `getProvider("edge", env)` không cần cấu hình.
    - Giữ hai test hiện có.
  - `http.test.ts`: dùng `fetch` giả trả lần lượt 401, 429, 500, `TypeError("fetch failed")` và 200. Kỳ vọng lần lượt `PermanentProviderError`, `TransientProviderError`, `TransientProviderError`, `TransientProviderError` và các byte trả về.
- [ ] **Step 2:** `npx vitest run src/core/providers`. Expected: FAIL.
- [ ] **Step 3:** Implement các module trên. Edge và fake đăng ký với `fields: []`. Ba provider mới chưa đăng ký ở task này: Task 3–5 sẽ đăng ký. Test meta của chúng chỉ qua khi Task 5 xong, nên tạm dùng `test.todo` hoặc chỉ kiểm tra edge, rồi mở lại ở Task 5.
- [ ] **Step 4:** `npx vitest run src/core/providers src/cli`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(providers): registry có cấu hình, lỗi chưa cấu hình, HTTP dùng chung`.

### Task 3: Provider Azure

**Files:**
- Create: `src/core/providers/azure.ts`
- Create: `src/core/providers/azure.test.ts`
- Create: `src/core/providers/azure.network.test.ts`
- Modify: `src/core/providers/index.ts` (đăng ký)

**Interfaces:**
- Consumes: `requestBytes` và `requestJson` (Task 2).
- Produces:
  - `new AzureProvider({ key, region, fetch? })`, `name = "azure"`, `maxChunkChars = 3000`.
  - Meta: `{ name: "azure", label: "Azure AI Speech", free: false, removable: true, fields: [{ id: "key", label: "Key", secret: true }, { id: "region", label: "Vùng (region)", secret: false }] }`.
  - Hàm thuần `azureSsml(text, voice, rate): string`.

**Giá trị cố định**
- Synthesize: `POST https://{region}.tts.speech.microsoft.com/cognitiveservices/v1`, với các header:
  - `Ocp-Apim-Subscription-Key`;
  - `Content-Type: application/ssml+xml`;
  - `X-Microsoft-OutputFormat: audio-24khz-48kbitrate-mono-mp3`;
  - `User-Agent: n2a`.
- Kết quả trả về: `{ format: "mp3", sampleRate: 24000, sentences: null }`.
- Danh sách giọng: `GET https://{region}.tts.speech.microsoft.com/cognitiveservices/voices/list`.
- SSML: `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="vi-VN"><voice name="{voice}"><prosody rate="{+N%}">{text đã escape &<>"'}</prosody></voice></speak>`.
  - `rate` bị kẹp trong `[0.5, 2]`, chuyển sang phần trăm bằng `toEdgeRate` đã có (export từ `edge.ts`, tái dùng).
- `listVoices(lang)` giữ các giọng có `Locale` bắt đầu bằng `lang`, hoặc có `SecondaryLocaleList` chứa locale bắt đầu bằng `lang`.
  - Giọng đa ngôn ngữ có `name` thêm hậu tố ` (đa ngôn ngữ)` và được xếp sau giọng bản địa.
  - `id = ShortName`. `gender` lấy từ `Gender`.

- [ ] **Step 1: Write failing tests** (`fetch` giả ghi lại request):
  - `azureSsml("a<b", "vi-VN-HoaiMyNeural", 1.25)` chứa `<prosody rate="+25%">a&lt;b</prosody>`.
  - `azureSsml(…, 5)` chứa `rate="+100%"`.
  - `synthesize` gửi đúng URL vùng và các header nêu trên.
  - `listVoices("vi")` trên dữ liệu mẫu gồm 1 giọng `vi-VN`, 1 giọng đa ngôn ngữ có `SecondaryLocaleList: ["vi-VN"]` và 1 giọng `en-US`:
    - trả 2 giọng, giọng bản địa đứng trước;
    - tên giọng thứ hai kết thúc bằng `(đa ngôn ngữ)`.
  - HTTP 401 → `PermanentProviderError`.
- [ ] **Step 2:** `npx vitest run src/core/providers/azure.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement và đăng ký.
- [ ] **Step 4:** Chạy lại. Expected: PASS.
- [ ] **Step 5:** Viết `azure.network.test.ts`:
  - chạy `providerContract("azure", …, "vi-VN-HoaiMyNeural")`;
  - đọc `N2A_AZURE_KEY` và `N2A_AZURE_REGION`, bọc trong `describe.skipIf(!key)`.
- [ ] **Step 6:** Commit `feat(providers): Azure AI Speech qua REST`.

### Task 4: Provider Google

**Files:**
- Create: `src/core/providers/google.ts`
- Create: `src/core/providers/google.test.ts`
- Create: `src/core/providers/google.network.test.ts`
- Modify: `src/core/providers/index.ts`

**Interfaces:**
- `new GoogleProvider({ apiKey, fetch? })`, `name = "google"`, `maxChunkChars = 1500` (giới hạn 5000 byte, tiếng Việt UTF-8 tới 3 byte mỗi ký tự).
- Meta: `{ name: "google", label: "Google Cloud TTS", free: false, removable: true, fields: [{ id: "apiKey", label: "API key", secret: true }] }`.

**Giá trị cố định**
- Synthesize: `POST https://texttospeech.googleapis.com/v1/text:synthesize?key={apiKey}`, body:
  - `{ input: { text }, voice: { languageCode, name: voice }, audioConfig: { audioEncoding: "MP3", speakingRate } }`;
  - `languageCode` là hai phần đầu của tên giọng (`vi-VN-Neural2-A` → `vi-VN`);
  - `speakingRate` là `rate` kẹp trong `[0.25, 4]`.
- Kết quả: giải base64 trường `audioContent` thành `{ format: "mp3", sampleRate: null, sentences: null }`.
- Danh sách giọng: `GET https://texttospeech.googleapis.com/v1/voices?languageCode=vi-VN&key=…`.
  - `id = name`.
  - `gender`: `FEMALE` → `"Female"`, `MALE` → `"Male"`, còn lại → `null`.
  - `language` lấy `languageCodes[0]`.
  - Lọc theo `lang` truyền vào.

- [ ] **Step 1: Write failing tests**:
  - body gửi đi có `languageCode: "vi-VN"` và `speakingRate: 4` khi `rate = 9`;
  - `audioContent` `"AAEC"` giải ra `[0,1,2]`;
  - danh sách giọng được ánh xạ đúng;
  - HTTP 403 → lỗi cố định.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement và đăng ký.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Viết test mạng với `N2A_GOOGLE_KEY`, dùng giọng `vi-VN-Standard-A`.
- [ ] **Step 6:** Commit `feat(providers): Google Cloud TTS qua REST`.

### Task 5: Provider OpenAI

**Files:**
- Create: `src/core/providers/openai.ts`
- Create: `src/core/providers/openai.test.ts`
- Create: `src/core/providers/openai.network.test.ts`
- Modify: `src/core/providers/index.ts`
- Modify: `src/core/providers/registry.test.ts` (mở lại test meta đủ 4 provider)

**Interfaces:**
- `new OpenAIProvider({ apiKey, fetch? })`, `name = "openai"`, `maxChunkChars = 4000`.
- Meta: `{ name: "openai", label: "OpenAI TTS", free: false, removable: true, fields: [{ id: "apiKey", label: "API key", secret: true }] }`.
- Mã giọng có dạng `"<model>/<voice>"`. Mã sai dạng hoặc ngoài danh sách thì ném `PermanentProviderError` với `Không có giọng '<id>'.`

**Danh sách giọng cố định** (`language: "vi"`, tên `"<voice> · <model> (đa ngôn ngữ)"`, `gender: null`):
- `gpt-4o-mini-tts`: alloy, ash, ballad, coral, echo, fable, onyx, nova, sage, shimmer, verse, marin, cedar;
- `tts-1-hd`: alloy, ash, coral, echo, fable, onyx, nova, sage, shimmer.

**Giá trị cố định**
- Synthesize: `POST https://api.openai.com/v1/audio/speech`, header `Authorization: Bearer …`, body `{ model, voice, input, speed, response_format: "mp3" }`.
  - `speed` là `rate` kẹp trong `[0.25, 4]`.
  - Kết quả: `{ format: "mp3", sampleRate: null, sentences: null }`.
- `testConnection`: `GET https://api.openai.com/v1/models`.

- [ ] **Step 1: Write failing tests**:
  - `synthesize("x", synthesisSettings("tts-1-hd/nova", { rate: 0.1 }))` gửi body có `model: "tts-1-hd"`, `voice: "nova"`, `speed: 0.25`;
  - giọng `"nova"` (thiếu model) bị từ chối với lỗi cố định;
  - `listVoices("vi")` có 22 giọng;
  - `testConnection` gọi `/v1/models`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement và đăng ký.
- [ ] **Step 4:** `npx vitest run src/core/providers` → PASS (gồm cả test meta đủ 4 provider).
- [ ] **Step 5:** Viết test mạng với `N2A_OPENAI_KEY`, giọng `gpt-4o-mini-tts/nova`.
- [ ] **Step 6:** Commit `feat(providers): OpenAI TTS`.

### Task 6: Giọng = cặp provider + giọng trong thư viện

**Files:**
- Modify: `src/core/library/store.ts` (migration mới)
- Modify: `src/core/library/library.ts`
- Modify: `src/cli/library-cli.ts` (`--provider` cho `defaults set`, `story add`, `story set`; hiện provider trong `defaults show`/`story show`)
- Modify: `src/main/api.ts` (truyền `provider` trong `addStory`/`setStory`/`previewStory`/`overview`)
- Test: `src/core/library/library.test.ts`
- Test: `src/cli/library-cli.test.ts`

**Migration (bước mới)**

```sql
ALTER TABLE settings ADD COLUMN provider TEXT NOT NULL DEFAULT 'edge';
ALTER TABLE stories ADD COLUMN provider TEXT;
UPDATE stories SET provider = 'edge' WHERE voice IS NOT NULL;
```

**Interfaces:**
- Produces:
  - `LibraryOptions.voiceProvider?: (name: string) => TTSProvider`. Mặc định là `getProvider` (Task 2). Các test đang truyền `() => new FakeProvider()` vẫn hợp lệ.
  - `effective(story, defaults?)` → `{ provider: string; voice: string; rate: number }`.
  - `reasonsFor` thêm điều kiện `eff.provider !== ch.video_provider`. Chương có `video_provider` null coi như `'edge'`.
  - `checkVoice(provider: string, voice: string, warnings: string[])`:
    - tên provider lạ → `InputError` (từ `UnknownProviderError`);
    - provider chưa cấu hình → `InputError` với thông điệp chuẩn;
    - không lấy được danh sách giọng → cảnh báo như cũ.
  - `getDefaults()` → `{ provider, voice, rate, autoJob }`.
  - `addStory`, `setStory` và `previewStory` nhận thêm `provider?: string | null`:
    - `voice` có giá trị mà không có `provider` → provider hiện tại của truyện, nếu truyện đang theo mặc định thì lấy `settings.provider`;
    - `voice: null` → `provider` cũng thành null.
  - `storyInfo` thêm `provider` và `effectiveProvider`.
  - CLI: `--provider P`. Với `story set`, `--voice default` xóa cả hai.
- `setDefaults` ở task này chỉ nhận thêm `provider`; `keep` để Task 7.

- [ ] **Step 1: Write failing tests** (`library.test.ts`):
  - `old library migrates to edge`:
    - mở một DB ở schema cũ (dựng bằng `DatabaseSync` chạy các bước cũ, hoặc dùng helper sẵn có trong `open.test.ts`), trong đó có truyện `voice='vi-VN-NamMinhNeural'` và chương có video với `video_provider='edge'`;
    - sau khi mở: `showStory(slug).provider === "edge"` và chương ở trạng thái `co-video`, không lệch.
  - `story with voice but no provider takes default provider`.
  - `changing story provider marks outdated`: `previewStory(slug, { provider: "fake", voice: "fake-vi" }).affectedChapters === 1`.
  - `unconfigured provider is InputError`: dùng `voiceProvider` mặc định với `N2A_CONFIG_DIR` rỗng, gọi `setStory(slug, { provider: "google", voice: "x" })`, kỳ vọng ném lỗi khớp `/Chưa cấu hình provider Google Cloud TTS/`.
- [ ] **Step 2:** `npx vitest run src/core/library` → FAIL.
- [ ] **Step 3:** Implement migration, `library.ts`, CLI và `api.ts`. Cập nhật `format` của CLI để hiện `provider · giọng`.
- [ ] **Step 4:** `npx vitest run src/core/library src/cli src/main` → PASS.
- [ ] **Step 5:** Commit `feat(library): giọng gồm provider, migration cho thư viện cũ`.

### Task 7: Đổi giọng mặc định có ghim truyện (`keep`) và xem trước

**Files:**
- Modify: `src/core/library/library.ts`
- Modify: `src/cli/library-cli.ts` (`defaults set --keep <slug>`, lặp được)
- Test: `src/core/library/library.test.ts`
- Test: `src/cli/library-cli.test.ts`

**Interfaces:**
- Produces:
  - `previewDefaultVoice(p: { provider: string; voice: string })` → `{ old: { provider, voice }, stories: { slug, name, affectedChapters }[] }`:
    - chỉ gồm các truyện đang theo mặc định (`stories.voice IS NULL`), sắp theo `sort_order`;
    - `affectedChapters` = số chương có video sẽ bị lệch thêm nếu truyện đi theo cặp mới.
  - `setDefaults(p: { provider?; voice?; rate?; keep?: string[] })`:
    - **kiểm tra trước giao dịch:** mỗi slug trong `keep` phải tồn tại và đang theo mặc định, nếu không thì `InputError("Truyện '<slug>' không dùng giọng mặc định.")` và không đổi gì;
    - **trong một giao dịch:** các truyện trong `keep` nhận `provider/voice` của cặp cũ, rồi `settings` được đổi.
- CLI: `--keep` dùng `multiple: true` của `parseArgs`.

- [ ] **Step 1: Write failing tests**:
  - 3 truyện, trong đó A và B theo mặc định, C ghim `fake-en`.
  - `previewDefaultVoice({provider:"fake", voice:"fake-en"}).stories.map(s=>s.slug)` bằng `["a","b"]`.
  - `setDefaults({ provider: "fake", voice: "fake-en", keep: ["b"] })`:
    - A: `voice` null, `effectiveVoice` là `fake-en`;
    - B: `provider` là `edge`, `voice` là giọng mặc định cũ;
    - C không đổi.
  - `keep: ["c"]` ném `InputError` và settings giữ nguyên.
  - `keep: ["khong-co"]` ném `InputError`.
  - CLI: `n2a defaults set --provider fake --voice fake-en --keep b --json` trả JSON có `provider: "fake"`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(library): đổi giọng mặc định, ghim truyện vào giọng cũ`.

### Task 8: Gỡ provider khỏi truyện (chuẩn bị xóa)

**Files:**
- Modify: `src/core/library/library.ts`
- Test: `src/core/library/library.test.ts`

**Interfaces:**
- Produces:
  - `previewRemoveProvider(name: string)` → `{ blockedByDefault: boolean; stories: { slug, name, voice, affectedChapters }[] }`. Chỉ gồm các truyện có `stories.provider = name`.
  - `moveStoriesToDefault(name: string)`:
    - **kiểm tra trước:** nếu `settings.provider = name` thì `InputError("Hãy chọn giọng mặc định thuộc provider khác trước khi xóa.")`;
    - **trong một giao dịch:** đặt `provider` và `voice` về null cho các truyện đó, giữ nguyên `rate`;
    - trả `{ moved: number }`.

- [ ] **Step 1: Write failing tests**:
  - truyện ghim provider `fake` với tốc độ 1.2 → sau `moveStoriesToDefault("fake")` thì `voice` null, `provider` null, `rate` vẫn 1.2;
  - khi `settings.provider` bằng `fake` thì `previewRemoveProvider("fake").blockedByDefault` là `true` và `moveStoriesToDefault` ném lỗi;
  - `affectedChapters` đếm đúng các chương có video.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(library): chuyển truyện về giọng mặc định khi gỡ provider`.

### Task 9: Worker chọn provider theo từng chương

**Files:**
- Modify: `src/core/library/worker.ts`
- Modify: `src/main/worker-process.ts`
- Modify: `src/main/index.ts` (bỏ `PROVIDER` cố định)
- Modify: `src/cli/library-cli.ts` (`run`)
- Modify: `src/renderer/src/view.ts` (`queueView` cho mọi tên provider)
- Test: `src/core/library/jobs.test.ts`
- Test: `src/renderer/src/view.test.ts`
- Test: `src/cli/library-cli.test.ts`

**Interfaces:**
- `RunOptions`:
  - `provider?: TTSProvider`: đóng vai mọi provider. Chương ghi `video_provider = eff.provider`.
  - `providerFor?: (name: string) => TTSProvider`: mặc định là `(n) => getProvider(n)`, được gọi **mỗi chương**, nên cấu hình luôn được đọc mới.
  - Phải có ít nhất một trong hai.
- `pause_reason` và `RunSummary.pauseReason`: `"tay"` hoặc tên provider (`string`).
- `QueueEvent queue-paused.reason`: cùng kiểu.
- `edgeBlocked` giữ tên trong JSON (hợp đồng `docs/cli-json.md`), nhưng nghĩa là "dịch vụ đọc có vẻ bị chặn".
- Bộ đếm `counter` reset về 0 khi provider hiệu lực của chương khác chương trước.
- `ProviderNotConfigured` (và mọi lỗi khi tạo provider) xảy ra **bên trong** khối `try` của `runChapter`:
  - chương chuyển `loi` với thông điệp của lỗi;
  - không tạm dừng hàng đợi.
- `worker-process.ts`:
  - tin nhắn `start` có `provider?: string`;
  - có giá trị (từ `N2A_PROVIDER`) thì truyền `provider: getProvider(x)`, nếu không thì không truyền gì (dùng `providerFor` mặc định).
- `main/index.ts`: `libraryOptions.voiceProvider` là `(n) => getProvider(n)`. `getProvider` đã tự tôn trọng `N2A_PROVIDER`.
- CLI `run --provider X` → `provider: getProvider(X)`. Không có cờ thì không truyền.
- `queueView`: `pauseReason` khác `"tay"` hiện `Không gửi được tới <Nhãn provider>. Kiểm tra mạng rồi bấm Tiếp tục.` (`"edge"` → `Edge`). Nhãn lấy từ map tĩnh trong `view.ts`: `{ edge: "Edge", azure: "Azure AI Speech", google: "Google Cloud TTS", openai: "OpenAI TTS" }`.

- [ ] **Step 1: Write failing tests** (`jobs.test.ts`):
  - `providerFor per story`:
    - truyện A theo mặc định (edge), truyện B ghim `google`;
    - `providerFor` là `(n) => n === "google" ? (() => { throw new ProviderNotConfigured("Chưa cấu hình provider Google Cloud TTS. Vào Cài đặt › Provider để nhập key."); })() : new FakeProvider()`.
    - Kỳ vọng: chương của B ở trạng thái `loi` với đúng thông điệp; chương của A `xong`; `summary.paused` là `false`.
  - `override records effective provider`: chạy với `provider: new FakeProvider()`, kỳ vọng chương ở trạng thái `co-video`, không lệch.
  - `pause reason is provider name`: `providerFor` trả một `FakeProvider` với `failures` tạm thời mọi chunk và `name` bị ghi đè thành `"azure"`, kỳ vọng `pauseReason === "azure"`.
  - `view.test.ts`: `pauseReason: "google"` → detail khớp `/Google Cloud TTS/`. Test `"edge"` hiện có được cập nhật theo câu chữ mới.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Sửa các nơi gọi `runQueue` (`controller.test.ts`, `test-helpers.ts`) nếu kiểu dữ liệu đổi.
- [ ] **Step 4:** `npx vitest run src/core src/cli src/main src/renderer` → PASS.
- [ ] **Step 5:** Cập nhật `docs/cli-json.md`: `pauseReason: "tay" | <tên provider> | null`, các trường `provider` mới, `--keep`.
- [ ] **Step 6:** Commit `feat(worker): chọn provider theo truyện, đọc cấu hình mỗi chương`.

### Task 10: API app cho provider và giọng mặc định

**Files:**
- Modify: `src/main/api.ts`
- Modify: `src/main/controller.ts` (thêm dep `providers`)
- Modify: `src/main/index.ts`
- Test: `src/main/controller.test.ts`

**Interfaces:**
- `ControllerDeps.providers?: { create(name: string, draft?: ProviderSettings): TTSProvider }`:
  - mặc định: có `draft` thì `providerFromSettings(name, draft, env)`, không thì `getProvider(name, env)`;
  - test truyền bản trả `FakeProvider`.
- Lệnh mới trong `makeApi` (tên chính xác; renderer gọi qua proxy `api`):
  - `providers()` → `{ name, label, free, removable, fields, configured: boolean, values: Record<string,string> }[]`. Trường bí mật trả `""`, còn `configured` cho biết đã có key.
  - `testProvider(name, draft)` → `{ voices: Voice[] }`:
    - `draft` được gộp với cấu hình đã lưu, ô bí mật để `""` thì giữ giá trị cũ;
    - gọi `testProvider` rồi `listVoices("vi")`.
  - `providerVoices(name)` → `Voice[]` (`listVoices("vi")` theo cấu hình đã lưu).
  - `previewVoice(name, voice, draft?)` → `{ dataUrl: string }` (`data:audio/mpeg;base64,…` hoặc `audio/wav`). Dùng câu mẫu cố định và `synthesisSettings(voice)`, không đi qua cache.
  - `saveProvider(name, draft)`:
    - gộp như `testProvider` rồi gọi `writeProviderSettings`;
    - Edge thì `InputError("Edge không cần cấu hình.")`.
  - `previewRemoveProvider(name)` → kết quả của Task 8, cộng `inConfig: boolean`.
  - `removeProvider(name)`:
    - Edge → `InputError("Không xóa được Edge.")`;
    - gọi `moveStoriesToDefault(name)`, rồi `writeProviderSettings(name, null)`;
    - ghi cấu hình lỗi thì ném `ProcessingError("Đã chuyển các truyện về giọng mặc định nhưng chưa xóa được provider: <lỗi>")`.
  - `previewDefaultVoice(p)`, và `setDefaults(p)` nhận `provider`, `voice`, `rate`, `keep` (mảng slug).
  - Bỏ `previewDefaults` cũ nếu renderer không còn dùng. Lưu tốc độ vẫn dùng `previewDefaults({ rate })`, nên giữ lại và chỉ bỏ tham số `voice`.

- [ ] **Step 1: Write failing tests** (`controller.test.ts`, `N2A_CONFIG_DIR` là thư mục tạm):
  - `saveProvider("google", { apiKey: "k" })` rồi `saveProvider("google", { apiKey: "" })` → `readProviderSettings("google")` vẫn là `{ apiKey: "k" }` (Review Focus 5).
  - Sau khi lưu, `providers()` có google ở trạng thái `configured: true` và `values.apiKey === ""`.
  - `removeProvider("edge")` bị từ chối.
  - `removeProvider("google")` chuyển truyện ghim google về mặc định và gỡ mục khỏi cấu hình.
  - `previewVoice("google", "fake-vi")` trả `dataUrl` bắt đầu bằng `data:audio/wav;base64,`.
  - `chooseLibrary` sau `saveProvider` không làm mất key (Review Focus 1, mức tích hợp).
- [ ] **Step 2:** `npx vitest run src/main` → FAIL.
- [ ] **Step 3:** Implement. Trong `index.ts`, không truyền `providers`: mặc định đã tôn trọng `N2A_PROVIDER`.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(app): lệnh cấu hình provider, nghe thử, đổi giọng mặc định`.

### Task 11: Màn Cài đặt (danh sách provider, hộp cấu hình, hai hộp xác nhận)

**Files:**
- Modify: `src/renderer/src/SettingsScreen.tsx`
- Create: `src/renderer/src/ProviderDialog.tsx`
- Create: `src/renderer/src/DefaultVoiceDialog.tsx`
- Create: `src/renderer/src/RemoveProviderDialog.tsx`
- Modify: `src/renderer/src/view.ts`
- Modify: `src/renderer/src/styles.css` (nếu cần)
- Test: `src/renderer/src/view.test.ts`

**Interfaces:**
- Consumes: các lệnh của Task 10 và `Modal`/`useUi` trong `ui.tsx`.
- Hàm thuần mới trong `view.ts`:
  - `selectAllState(checked: number, total: number): "all" | "none" | "some"`: điều khiển checkbox ba trạng thái qua `ref.indeterminate`.
  - `providerStatus(p: { name: string; configured: boolean }, lastTest: "ok" | "fail" | undefined): Badge`:
    - edge → `Sẵn sàng` (ok);
    - chưa cấu hình → `Chưa cấu hình` (none);
    - `lastTest === "fail"` → `Lỗi kết nối` (err);
    - còn lại → `Đã cấu hình` (ok).
  - `voiceLabel(provider: string, voice: string): string` → `"<Nhãn> · <voice>"`, dùng chung map nhãn của Task 9.

**Hành vi (theo spec §5–6)**
- **Mục "Giọng mặc định"**: hiện `voiceLabel` của mặc định và ô Tốc độ. Luồng lưu tốc độ giữ nguyên.
- **Mục "Provider"**:
  - một hàng cho mỗi meta, Edge đứng đầu và không có nút Xóa;
  - nút `Cấu hình` / `Sửa` mở `ProviderDialog`; Edge mở cùng hộp nhưng không có ô key.
- **`ProviderDialog`**:
  - các ô lấy từ `fields`, ô bí mật là `type="password"` với placeholder `đã lưu` khi đã cấu hình;
  - nút `Kiểm tra kết nối` hiện `Kết nối được · N giọng` hoặc lý do lỗi;
  - danh sách giọng có ô tìm (lọc theo `id`/`name`), radio chọn giọng, nút `Nghe thử` cho từng giọng, và dấu sao cho giọng mặc định hiện tại;
  - nghe thử: chỉ một phần tử `<audio>`; bấm giọng khác thì dừng giọng cũ;
  - nút `Lưu` chỉ bật sau khi kiểm tra thành công, kèm nút phụ `Lưu dù chưa kiểm tra được`;
  - nút `Đặt giọng đã chọn làm mặc định`: lưu cấu hình nếu có thay đổi, rồi mở `DefaultVoiceDialog`.
- **`DefaultVoiceDialog`**:
  - gọi `previewDefaultVoice`. Danh sách rỗng thì gọi `setDefaults` luôn, không hiện hộp;
  - tích sẵn tất cả, có hàng `Chọn tất cả (N)`;
  - mỗi hàng: tên truyện và `N chương sẽ làm lại` (ẩn nếu 0);
  - chú thích `Truyện không chọn sẽ giữ giọng cũ (<voiceLabel cũ>).`;
  - nút `Đổi giọng` gọi `setDefaults({ provider, voice, keep: <slug bỏ tích> })`.
- **`RemoveProviderDialog`**:
  - `blockedByDefault` → chỉ hiện thông báo chặn;
  - không có truyện → `confirm` đơn giản;
  - có truyện → danh sách (tên, giọng, số chương làm lại), chú thích `Khi xóa, các truyện này sẽ chuyển sang dùng giọng mặc định (<voiceLabel mặc định>).`, nút `Chuyển và xóa`.

- [ ] **Step 1: Write failing tests** (`view.test.ts`):
  - `selectAllState(0,3)` → `"none"`, `(2,3)` → `"some"`, `(3,3)` → `"all"`, `(0,0)` → `"none"`;
  - các nhánh của `providerStatus`;
  - `voiceLabel("google","vi-VN-Neural2-A")` → `"Google Cloud TTS · vi-VN-Neural2-A"`.
- [ ] **Step 2:** `npx vitest run src/renderer` → FAIL.
- [ ] **Step 3:** Implement các hàm trong `view.ts` và các component.
- [ ] **Step 4:** `npx vitest run src/renderer` → PASS (gồm `style-guard.test.ts`). Chạy `npm run typecheck`.
- [ ] **Step 5:** Commit `feat(app): màn Cài đặt quản lý provider và giọng mặc định`.

### Task 12: Chọn giọng của truyện theo provider

**Files:**
- Modify: `src/renderer/src/StoryDialog.tsx`
- Modify: `src/renderer/src/StoryScreen.tsx` (hiện `voiceLabel` của giọng hiệu lực nếu đang hiện giọng)

**Interfaces:**
- Consumes:
  - `providers()` và `providerVoices(name)` (Task 10);
  - `addStory`/`setStory`/`previewStory` với `provider` (Task 6);
  - `voiceLabel` (Task 11).
- `StoryForEdit` thêm `provider: string | null`.

**Hành vi**
- Ô chọn có các mục:
  - `Theo mặc định`;
  - một `<optgroup>` cho mỗi provider đã cấu hình (gồm Edge), các `<option>` là giọng tải bằng `providerVoices`. Provider tải lỗi thì bỏ qua nhóm đó;
  - `Mã giọng khác…`: chọn provider và gõ mã tay.
- Giữ hai giọng Edge cố định làm dự phòng khi Edge không tải được danh sách.
- Giá trị gửi đi: `{ provider, voice }`, hoặc cả hai `null` (với `setStory`).

- [ ] **Step 1:** Implement và xóa hằng `VOICES` cũ (chuyển phần dự phòng thành `EDGE_FALLBACK` trong cùng file).
- [ ] **Step 2:** `npm run typecheck && npx vitest run src/renderer` → PASS.
- [ ] **Step 3:** Commit `feat(app): chọn giọng truyện theo provider`.

### Task 13: E2E và tài liệu

**Files:**
- Modify: `scripts/e2e/app.mjs`
- Modify: `AGENTS.md`
- Modify: `docs/thiet-ke-he-thong.md`
- Modify: `docs/nghiep-vu.md`
- Modify: `docs/superpowers/specs/2026-11-30-n2a-roadmap-design.md`
- Modify: `README.md` (nếu có mục provider/CLI)

- [ ] **Step 1:** Thêm vào e2e (đã chạy với `N2A_PROVIDER=fake`; đặt `N2A_CONFIG_DIR` là thư mục tạm):
  - mở Cài đặt, kiểm tra hàng Edge không có nút Xóa;
  - mở Google, nhập key `test`, bấm `Kiểm tra kết nối` và thấy `Kết nối được`;
  - bấm `Nghe thử` mà không có hộp lỗi;
  - `Đặt giọng đã chọn làm mặc định`: hộp xác nhận liệt kê truyện mẫu, bỏ tích, bấm `Đổi giọng`, rồi kiểm tra truyện hiện giọng cũ.
- [ ] **Step 2:** `npm run build:cli && npm run build:app && xvfb-run -a npm run test:e2e:app` → PASS.
- [ ] **Step 3:** Cập nhật tài liệu:
  - `AGENTS.md`: key nằm trong `config.json` (`core/user-config.ts`, `core/providers/config.ts`); provider gọi REST bằng `fetch`, không SDK; biến môi trường test mạng `N2A_AZURE_KEY`/`N2A_AZURE_REGION`/`N2A_GOOGLE_KEY`/`N2A_OPENAI_KEY`; `N2A_PROVIDER` đóng vai mọi provider;
  - `thiet-ke-he-thong.md`: schema và luồng worker;
  - `nghiep-vu.md`: giọng = cặp provider + giọng, quy tắc ghim và gỡ;
  - roadmap: dòng "Sau" ghi đã làm Azure, Google, OpenAI.
- [ ] **Step 4:** `N2A_OUT_DIR=$(mktemp -d) npm run check` → PASS.
- [ ] **Step 5:** Commit `test(e2e)+docs: nhiều provider TTS`.
