### Task 6: Main: cài đặt nguồn, `Controller` chạy tải, lệnh Discover

**Files:**
- Create: `src/core/sources/config.ts`
- Modify: `src/main/controller.ts`, `src/main/api.ts`, `src/shared/ipc.ts`, `src/main/index.ts` (truyền `VERSION` và `env`), `src/core/providers/transfer.ts` + `src/core/library/settings-transfer.ts` (xuất/nhập `sources`)
- Test: `src/main/controller.test.ts`, `src/core/sources/config.test.ts`, `src/core/providers/transfer.test.ts`

**Interfaces:**
- Consumes: `builtinSources`, `sourceById` (Task 3); `PoliteClient` (Task 2); `saveFromSource`, `runDownloads`, `DownloadEvent`, `retryFetch`… (Task 4, 5).
- Produces:
  - `config.ts`: `sourceEnabled(id: string, env?): boolean` (thiếu = `true`), `setSourceEnabled(id: string, on: boolean, env?): Promise<void>` (qua `updateUserConfig`), `readSourceSettings(env?): Record<string, { enabled: boolean }>`.
  - `ControllerDeps` thêm `sources?: () => Source[]` và `http?: PoliteClient` (test truyền vào; mặc định là `builtinSources(env)` và `new PoliteClient({ userAgent: \`n2a/${VERSION}\` })`).
  - `Controller.wakeDownloads(): void`. Chạy `runDownloads` nếu chưa chạy và đang `ready`. Được gọi khi mở hay chọn thư viện, sau `discoverSave`/`retryFetch*`/`resumeFetch`/`setSourceEnabled`, và mỗi `tick`. `stopDownloads(): Promise<void>` abort rồi chờ; được gọi trong `shutdown`, `tryOpen`, `chooseLibrary` trước khi đóng thư viện.
  - `AppEvent` thêm `{ type: "downloads"; event: DownloadEvent }`. Sự kiện `chapter-done`/`story-done`/`story-error` còn phát thêm `{ type: "changed" }`.
  - Lệnh IPC (spec 4.9):
    - `discoverSources(): { id; name; home; enabled }[]`
    - `discoverSuggestions(sourceId, refresh?)`: cache 1 giờ trong bộ nhớ.
    - `discoverSearch(sourceId, query)`
    - `discoverStory(sourceId, url)`: trả `StoryInfo & { savedSlug: string | null }`.
    - `discoverCover(url)`: trả data URL. Cache LRU 200 ảnh. URL phải thuộc host của một nguồn hoặc là ảnh bìa nó trả về (nhận `https:` bất kỳ host nhưng chỉ `content-type` `image/*`, tối đa 2 MB).
    - `discoverSave(sourceId, url)`: trả `{ slug; created; warnings }`.
    - `setSourceEnabled(sourceId, on)`
    - `retryFetch(chapterId)`, `retryFetchFailed(slug)`, `resumeFetch(slug)`
    - `downloadsStatus()`: trả `{ slug; name; phase; page?; pages?; counts }[]`.

    Các lệnh đọc (`discover*` trừ `discoverSave`, và `downloadsStatus`) vào `READS`. Lượt Discover dùng `priority: "interactive"`. Không cần thư viện mở cho `discoverSources`/`discoverSuggestions`/`discoverSearch`/`discoverStory`/`discoverCover`.

- [ ] **Step 1: Viết test hỏng** (`controller.test.ts` với nguồn giả và `PoliteClient` có `fetch` giả):
  - `discover calls refuse a url the source does not own` (Review Focus 4): `discoverStory("webnovel-vn", "file:///etc/passwd")` và `"https://evil.example/x/"` → envelope `InputError`, `fetch` giả không được gọi.
  - `discoverSave creates the story, starts downloads and emits downloads events; the story ends with text`.
  - `discoverStory marks savedSlug for a saved story`.
  - `disabling the source hides it from search and stops its downloads; enabling resumes`.
  - `shutdown aborts a running download before closing the library` (không có lỗi "database is not open" sau `shutdown`).
  - `switching library stops downloads of the old one`.
  - `config.test.ts`: `a missing sources key means enabled; setSourceEnabled keeps other keys`.
  - `transfer.test.ts`: `sources round-trip through export and import; a file without sources is still valid`.
- [ ] **Step 2:** Chạy `npx vitest run src/main src/core/sources src/core/providers/transfer.test.ts` → FAIL.
- [ ] **Step 3:** Cài đặt theo Interfaces.
- [ ] **Step 4:** Chạy `npm run typecheck && npx vitest run` → PASS.
- [ ] **Step 5:** Commit `feat(main): Controller chạy hàng chờ tải, lệnh Discover, bật/tắt nguồn`.

