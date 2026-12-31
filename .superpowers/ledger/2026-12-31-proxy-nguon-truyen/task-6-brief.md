### Task 6: Dừng nguồn, lệnh, thông báo hệ thống, log

**Files:**
- Create: `src/shared/source-text.ts`, `src/shared/source-text.test.ts`
- Modify: `src/core/library/source-stop.ts`, `library.ts`, `src/main/{controller,api,index,oplog,queue-notify}.ts`, `src/shared/ipc.ts`, `src/renderer/src/api.ts`
- Test: `source-stop.test.ts`, `sourced.test.ts`, `controller.test.ts`, `oplog.test.ts`, `queue-notify.test.ts`

**Interfaces:**
- Consumes: Task 2–5; `sourceStops`, `resumeSource`, `DownloadStatus.wait` của nhánh trước.
- Produces:

```ts
type StopKind = "limited" | "network" | "broken" | "refused" | "layout" | "proxy"; // broken: 5xx; proxy: SourceNoExit
type BlockView = { ip: string; status: number; at: number; m: number; h: number; suggestion: Suggestion | null }; // via openSuggestion
type SourceLimitView = { source: string; name: string; limit: SourceLimit; isDefault: boolean; proxy: boolean; ipCount: number; stopped: boolean; block: BlockView | null };
// commands
sourceLimits(): SourceLimitView[]
setSourceLimit(source: string, patch: Partial<SourceLimit>): void
resetSourceLimit(source: string): void
applySuggestion(source: string, seen: { field: LimitField; value: number }, resume: boolean): void
dismissSuggestion(source: string): void
retrySource(source: string): void // Discover's "Thử lại": gate.resumeEarly only
// sourceStops() items also carry `block: BlockView | null`
// AppEvent adds
{ type: "source-ip"; source: string; name: string; from: string; to: string; kind: FaultKind } | { type: "sources-changed" }
// src/shared/source-text.ts (new): used by main (system notice) and the renderer
export const FAULT_NAME: Record<FaultKind, string>;
export function ipText(ip: string): string; // HOME_IP → "IP nhà"
export function limitText(field: LimitField, value: number): string; // "16 lượt/phút"
export function suggestionText(b: BlockView, limit: SourceLimit, ipCount: number, clock: (ms: number) => string): string;
```

  `FAULT_NAME`: `Gọi quá nhanh (429)`, `Trang từ chối IP (403)`, `Không kết nối được`, `Quá giờ`, `Sai chứng chỉ`, `Sai tài khoản proxy (407)`. Câu của `suggestionText`:

| Trường hợp | Chữ |
|---|---|
| Đề xuất đặt số | `Đề xuất: 16 lượt/phút cho mỗi IP (đang để trống). IP 1.2.3.4 bị chặn lúc 10:36 sau 20 lượt.` |
| Có nhiều IP | thêm ` Cả nguồn tối đa 240 lượt/phút với 15 IP.` |
| `wholeSource` | thêm ` Trang có thể giới hạn cả nguồn, đổi IP có thể không giúp.` |
| `few-calls` | `Nên giữ nguyên giới hạn: IP này có thể đã bị chặn từ trước.` |
| `shared-ip` | `Nên giữ nguyên giới hạn: IP này có thể đang có người dùng chung.` |
| `refused` | `Nên giữ nguyên giới hạn: trang từ chối IP hoặc nhận ra bot, giảm tốc có thể không giúp.` |
| `lowest` | `Giới hạn đã ở mức thấp nhất, nên nạp thêm proxy.` |

- [ ] **Step 1: Viết test hỏng.**
  - `sourceStopOf`: `SourceTransient` 503 → `broken`; không có mã → `network`; `SourceNoExit` → `proxy`; `SourceBusy` → `null`.
  - `queueDailyChecks` chỉ tự bỏ dấu `network` và `broken`; `limited`, `refused`, `proxy`, `layout` ở lại, kể cả khi `retryAt` đã qua. Sửa test cũ của nhánh trước theo luật này.
  - `a stopped source makes no call after reopening, after midnight, or after a limit change, until the user continues`; chương đang dở vẫn `chua-tai`; nguồn kia tải hết việc.
  - `every continue button calls resumeEarly once` (`test.each`: `resumeSource`, `resumeFetch`, `retryFetch`, `downloadChapters`), và `opening another library calls it zero times`.
  - `applySuggestion saves only the field shown`; `resume: true` thì tải tiếp. `a suggestion that changed since it was shown is refused` (Review Focus 4): `InputError` "Đề xuất vừa đổi, hãy xem lại.", config không đổi.
  - `nothing writes a limit without a command`: chạy tới khi bị 429 và dừng → `config.json` không đổi một byte.
  - `source-text.test.ts`: từng dòng của bảng trên.
  - `sourceLimits` cập nhật ngay sau lần 429 đầu, khi nguồn còn đang tải.
  - Thông báo hệ thống: `limited`/`refused`/`proxy` khi cửa sổ ẩn → tiêu đề `Đã dừng tải từ truyenhh.com`, nội dung là đề xuất nếu có; cửa sổ đang hiện → `null`; hai truyện cùng nguồn → một thông báo.
  - Log: `["warn", "source.ip-fault", { source, host, ip, kind, until }]`, `["info", "source.switched", { source, from, to, kind }]`.
- [ ] **Step 2:** `npx vitest run src/main src/core/library src/shared`. Expected: FAIL.
- [ ] **Step 3: Cài đặt.** Controller nhớ tập nguồn đang dừng của thư viện đang mở, lấy lại sau khi mở thư viện và sau `dailyChecks`. `wakeDownloads()` so với `lib.sourceStops()`: nguồn nào vừa hết dừng thì gọi `gate.resumeEarly` cho nguồn đó. Mọi lệnh sửa giới hạn gọi `gate.touch()`. Lệnh mới thêm vào allow-list IPC.
- [ ] **Step 4:** `npx vitest run src && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(app): lệnh giới hạn và đề xuất, dừng nguồn chờ người dùng`.

