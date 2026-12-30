# Sửa chọn lọc các lỗi kiến trúc do deslop-please báo

> 2026-12-30. Chờ người dùng duyệt. Người dùng đã chọn hướng A. Mục ghi *(quyết định của Claude)* là chỗ người dùng chưa chọn, đổi được.

## Vì sao

[`deslop-please`](https://github.com/deterministic-machines/deslop-please) 0.3.0 chạy trên phần TypeScript báo 36 lỗi. Đối chiếu với code, phần lớn là lựa chọn thiết kế hoặc nhiễu. Đáng sửa ngay là hai vòng import lúc chạy và ba test không chắc kiểm đúng tình huống chúng nêu.

## Mục tiêu

- Không còn vòng import lúc chạy `downloads` ↔ `source-check` và `library` ↔ `text-rules`.
- Ba test nêu ở phần 3 chờ đúng sự kiện, không chờ một khoảng thời gian cố định.
- Lỗi còn lại được ghi vào file allow, để lần chạy sau chỉ hiện lỗi mới.

**Không làm:** thu hẹp `Library.db`; chia nhỏ `library.ts` hay `controller.test.ts`; sắp lại thư mục; sửa vòng chỉ có ở kiểu dữ liệu; đưa công cụ vào CI hay `npm run check`.

**Hỏng nếu:** hành vi app, schema, sự kiện hay thông báo thay đổi; hoặc code bị dời chỗ chỉ để công cụ im lặng.

## Các hướng đã cân nhắc

| Hướng | Đánh đổi | |
|---|---|---|
| **A. Sửa chọn lọc** | Ít rủi ro, sửa đúng lỗi đã rõ; `Library` vẫn lớn | **Người dùng chọn** |
| B. A + thu hẹp `Library` | Đổi schema chạm ít nơi hơn; nhiều đợt, đụng code job và dữ liệu người dùng | |
| C. Chỉ ghi nhận | Gần như không tốn công; vòng import và test yếu vẫn còn | |

## Thiết kế

### 1. Tách `chapter-fetch.ts` khỏi `downloads.ts`

`downloads.ts` vừa điều phối lượt tải vừa giữ phần tải từng chương mà `source-check.ts` cần. Phần sau chuyển sang `src/core/library/chapter-fetch.ts`:

```
downloads ──▶ source-check ──▶ chapter-fetch
    └──────────────────────────────▲
```

| Module | Giữ |
|---|---|
| `chapter-fetch.ts` (mới) | `drainPending`, `DrainMemo`, `lockedBefore` (nội bộ), `acceptChapterText`, `storyExists`, `isStop`, `LOCKED_STREAK`, `TRANSIENT_STREAK`, `MIN_CHAPTER_CHARS`; kiểu `DownloadEvent`, `CheckSummary`, `SyncSummary` |
| `source-check.ts` | `checkStory`, `syncStory`, `takeFromSource` |
| `downloads.ts` | `saveFromSource`, `runDownloads`, `downloadStory`, `RunOptions` |

- `CheckSummary` và `SyncSummary` đi cùng `DownloadEvent`, vì sự kiện này chứa chúng. Để lại thì vẫn còn vòng.
- `drainPending`, `checkStory` và `syncStory` chỉ cần `signal` và `onEvent`. `chapter-fetch.ts` có kiểu riêng cho hai trường đó, thay cho `Pick<RunOptions, …>`; `RunOptions` mở rộng kiểu này. *(quyết định của Claude)*
- Thân hàm giữ nguyên. `core/library/index.ts` vẫn xuất đúng những tên như hiện nay. Nơi import thẳng từ file cũ (test, `StoryScreen.tsx`) đổi sang file mới, không để lại dòng xuất chuyển tiếp. *(quyết định của Claude)*

### 2. Chuyển `normalizeStoredText` sang `stored-text.ts`

Hàm không phụ thuộc gì, nên chuyển nguyên từ `library.ts` sang `src/core/library/stored-text.ts`. Năm module đang dùng nó (`library`, `text-rules`, `rule-proposals`, `downloads`/`chapter-fetch`, `source-check`) import từ đó. `text-rules.ts` khi ấy chỉ còn `import type { Library }`.

Công cụ **vẫn báo** vòng `assets, library, text-rules, video, worker`, vì nó tính cả import kiểu. Vòng này nằm trong file allow.

### 3. Ba test

| Test | Hiện nay | Sửa thành |
|---|---|---|
| `jobs.test.ts`, "two runs at once: the second gets Busy" | Chờ 100 ms, provider giả chạy 300 ms. Máy chậm thì lượt đầu có thể xong trước, test đỏ | Chờ tới khi provider được gọi, giữ nó mở cho tới khi lượt hai bị từ chối `Busy`, rồi mới cho chạy tiếp |
| `controller.test.ts`, "cancelAi stops a cover call that is still running" | Chờ 20 ms rồi huỷ. Máy chậm thì có thể huỷ trước khi provider được gọi, test vẫn xanh | Chờ tới khi provider ảnh được gọi rồi mới huỷ |
| `controller.test.ts`, test `cancelAi` của `proposeNext` | Như trên | Chờ tới khi provider chữ được gọi rồi mới huỷ |

Cổng giữ provider phải được mở cả khi test hỏng, để test không treo. Các chỗ dùng thời gian khác giữ nguyên: vòng chờ có điều kiện, đo tốc độ, tạo mốc thời gian, và chờ để chắc rằng không có gì xảy ra.

### 4. File allow và tài liệu

- `.deslop-please.allow` ở gốc repo, tạo **sau** khi sửa xong, bằng `deslop-please --lang ts --ignore wide-directory --update-allow .deslop-please.allow`. Hiện nay lệnh này ghi 28 mục; sau khi sửa còn 27, không có mục `downloads,source-check`.
- `wide-directory` bị bỏ qua hẳn, vì repo đặt test cạnh code nên thư mục luôn vượt ngưỡng 15. *(quyết định của Claude)*
- `AGENTS.md`: một mục ngắn gồm lệnh kiểm (`deslop-please --lang ts --ignore wide-directory --allow .deslop-please.allow`), phiên bản 0.3.0, ghi rõ đây là bước tuỳ chọn, và lỗi mới phải xem nguyên nhân chứ không tự thêm vào file allow. *(quyết định của Claude)*
- `docs/thiet-ke-he-thong.md` và các dòng `AGENTS.md` nói về tải truyện: thêm hai module mới.

**Giới hạn:** mục `time-in-test` tính theo cả file. File test đã có trong danh sách mà thêm một chỗ chờ mới thì công cụ không báo.

## Kiểm chứng

- `npm run check` qua. Ngoài ba test ở phần 3, test chỉ đổi dòng import, không đổi phép so sánh.
- Flow e2e tải truyện và `scripts/e2e/flows/source-check.mjs` qua.
- Với hai test `cancelAi`: tạm bỏ lệnh huỷ thì test phải đỏ. Với test `Busy`: tạm bỏ kiểm tra khoá thì test phải đỏ.
- `chapter-fetch.ts` không import `downloads` hay `source-check`; `source-check.ts` không import `downloads`; `text-rules.ts` chỉ import kiểu từ `library`.
- Lệnh kiểm với file allow thoát mã 0.

## Để người làm quyết định

Thứ tự commit, cách viết cổng giữ provider trong test, và lời văn trong tài liệu. Phần 1, 2 và 3 độc lập nhau; phần 4 làm cuối.
