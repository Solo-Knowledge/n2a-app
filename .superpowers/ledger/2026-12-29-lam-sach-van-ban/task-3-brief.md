### Task 3: Thao tác duyệt, API và quét nền

**Files:**
- Modify: `src/core/library/text-rules.ts`, `src/core/library/library.ts` (`storyInfo`), `src/main/api.ts`, `src/main/controller.ts`
- Test: `src/core/library/text-rules.test.ts`, `src/main/controller.test.ts`

**Interfaces:**
- Consumes: Task 2.
- Produces, trong `text-rules.ts`, mỗi hàm có lệnh IPC cùng tên trong `api.ts` (bỏ tham số `lib`):

```ts
export type RuleRow = { id: number; kind: RuleKind; pattern: string; replacement: string };
export type IssueGroup = {
  kind: IssueKind; key: string; phrase: string; suggestions: string[];
  count: number; places: { chapterId: number; position: number; line: number; snippet: string }[]; // the first 20
};
export function cleanView(lib, slug: string): {
  groups: IssueGroup[];                 // most places first
  staleAudio: number[];                 // chapter ids: has audio, reason "noi-dung", not in an unfinished job
  source: { key: string; name: string; stories: number; builtinCuts: number; builtinMasks: string[]; rules: RuleRow[] };
  story: { rules: RuleRow[]; ignored: { id: number; key: string }[]; off: { cat: boolean; che: boolean } };
  provider: { key: string; name: string; stories: number; rules: RuleRow[] };
};
export function addTextRule(lib, slug: string, p: { scope: RuleScope; kind: RuleKind | "bo-qua"; pattern: string; replacement: string }): { id: number };
export function removeTextRule(lib, id: number): void;
export function setRulesOff(lib, slug: string, off: { cat: boolean; che: boolean }): void;
export function fixIssueHere(lib, p: { chapterId: number; line: number; phrase: string; replacement: string }): Promise<void>;
```

- `storyInfo` có thêm `textIssues: number` = số nhóm (`kind`, `key`) khác nhau của truyện.

- [ ] **Step 1: Viết test hỏng cho các hàm trên**

Mỗi dòng một test:
- `cleanView` gộp `Nh*c nh*i` và `nh*c nh*i` ở hai chương thành một nhóm, `count` 2, đúng `position`.
- Chương lệch chỉ vì đổi tốc độ không có trong `staleAudio`; chương đang trong job cũng không.
- `addTextRule` cấp `nguon` cho truyện truyenhh.com ghi `scope_key` `truyenhh-com`, và làm lệch chương khớp của truyện **khác** cùng nguồn sau `scanStale`.
- Từ chối bằng `InputError`: `pattern` trống sau khi trim; trùng quy tắc (`Quy tắc này đã có.`); cấp `provider` với loại khác `thay`; `bo-qua` ngoài cấp `truyen`; `che` có chứa `*` hoặc không có chữ cái; `pattern` hay `replacement` có xuống dòng hoặc dài hơn 200 ký tự.
- `replacement` rỗng ở loại `thay` được chấp nhận (xoá cụm từ) và chương còn chữ để đọc.
- `fixIssueHere` đổi đúng dòng đó, chỗ giống ở dòng khác còn nguyên, chương thành sửa tay; dòng không còn chứa `phrase` thì báo `Chỗ này đã thay đổi, hãy xem lại danh sách.` và không ghi gì.
- `bo-qua` làm nhóm biến mất, xoá quy tắc đó thì nhóm hiện lại sau khi quét.

- [ ] **Step 2: Viết test hỏng cho `Controller`**

- Mở thư viện có chương chưa quét: chương được quét mà không cần thao tác gì, và chỉ phát **một** sự kiện `changed` cho cả lượt.
- Gọi `addTextRule` qua `invoke`: chương khớp được quét lại.
- `shutdown` trong lúc quét chờ lượt quét dừng rồi mới đóng DB.
- `cleanView` nằm trong `READS`: gọi nó không phát `changed`.
- Log của `addTextRule` không chứa `pattern`.

- [ ] **Step 3: Chạy, thấy hỏng**

Run: `npx vitest run src/core/library/text-rules.test.ts src/main/controller.test.ts`
Expected: FAIL.

- [ ] **Step 4: Viết các hàm và lệnh IPC**

`pattern` và `replacement` chuẩn hoá NFC; `pattern` được trim. `fixIssueHere` đi qua `chapterReading` và `saveReading`, không tự ghi bảng `chapter_speech`. Kiểm tham số trong `api.ts` bằng `str`, `int` sẵn có.

- [ ] **Step 5: Thêm `scheduleTextScan` / `stopTextScan` vào `Controller`**

Theo đúng mẫu `scheduleAssetPrep` / `stopAssetPrep`: chạy nối tiếp, có cờ `again`, gọi `scanStale`, phát `changed` một lần khi kết quả lớn hơn 0. Gọi khi mở hoặc đổi thư viện, và mỗi khi phát `changed` hoặc `downloads`. Lượt quét không tìm thấy gì thì không phát sự kiện, nên không lặp vô hạn. Gọi `stopTextScan` ở mọi chỗ đang gọi `stopAssetPrep`.

- [ ] **Step 6: Chạy lại, thấy qua, rồi commit**

Run: `npm run typecheck && npx vitest run src/core/library src/main`
Expected: PASS.

```bash
git add src && git commit -m "feat(app): API danh sách duyệt, quản lý quy tắc và quét nền"
```

---

