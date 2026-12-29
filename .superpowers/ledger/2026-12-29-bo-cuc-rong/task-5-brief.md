### Task 5: Chú thích, màu, xung đột tại chỗ và gập đoạn

**Files:**
- Create: `src/renderer/src/speech-notes.ts`, `speech-notes.test.ts`
- Modify: `src/renderer/src/speech-merge.ts`, `SpeechEditor.tsx`, `styles.css`, `scripts/e2e/flows/speech.mjs`, `AGENTS.md`, `docs/nghiep-vu.md`, `docs/thiet-ke-he-thong.md`, `docs/ROADMAP.md`

**Interfaces:**
- Consumes: `traceSpeech`, `SpeechTrace`, `Reason`, `handEdits`, `undoHandEdit`, `HandEdit` (Task 1).
- Produces:

```ts
// speech-notes.ts — pure
export const REASON_TEXT: Record<Reason, string>;
export type SpeechNote =
  | { kind: "auto"; line: number; text: string }                    // below mine[line]
  | { kind: "hand"; line: number; edit: HandEdit }                  // below mine[line], the edit's last line
  | { kind: "cut"; before: number; text: string; edit?: HandEdit }; // in front of mine[before]; mine.length = the end
export function speechNotes(trace: SpeechTrace, mine: string[]): SpeechNote[];
// speech-merge.ts
export type SpeechStatus = { differences: number; auto: number; edits: number; conflicts: SpeechConflict[]; dirty: boolean };
// SpeechMerge gains:  onlyChanges(on: boolean): void;  showConflict(): void;
```

`REASON_TEXT`: `cat` "Cắt dòng rác", `che` "Khôi phục từ bị che", `thay` "Thay từ theo quy tắc", `cham` "Bỏ dòng chỉ có dấu chấm", `noi-dong` "Nối dòng bị ngắt giữa câu", `noi-hai-cham` "Nối câu sau dấu hai chấm", `ket-cau` "Thêm dấu chấm cuối câu", `khac` "App tự chuẩn hoá". Nhiều lý do nối bằng ` · `.

- [ ] **Step 1: Test hỏng cho `speechNotes`** (trace viết tay, `base` = `trace.lines` lấy `text`):
  - Không sửa tay: dòng có lý do cho một `auto`, `dropped` cho một `cut` với chữ `"Không đọc đoạn này · Bỏ dòng chỉ có dấu chấm"`; `count: 3` → `"Không đọc 3 đoạn này · …"`.
  - Dòng sửa tay chỉ có `hand`, không có `auto`, dù dòng tự động có lý do.
  - Người dùng xoá một dòng → `cut` `"Không đọc đoạn này · Sửa tay"` có `edit`, `before` đúng vị trí trong `mine`.
  - Có dòng thêm và bớt phía trước thì `line` và `before` theo chỉ số của `mine`; đoạn bị bỏ ở cuối → `before === mine.length`.
  - Một dòng tách thành hai → một `hand` ở dòng thứ hai.
- [ ] **Step 2: Làm `speechNotes`**, test PASS.
- [ ] **Step 3: Sửa và thêm e2e trong `speech.mjs`** (chạy, thấy hỏng). Trạng thái viết là `N tự chuẩn hoá · M sửa tay`, thêm ` · K chỗ cần chọn` khi có xung đột. Với `TEXT` hiện có, lúc mở là `4 tự chuẩn hoá · 0 sửa tay`. Thêm:
  - Bốn chú thích đúng chữ. Phép đo `aligned()` hiện có phải không lệch: lúc mở, khi có chú thích sửa tay, khi có khung xung đột, khi gập đoạn, và ở cả bề rộng 1100 lẫn 2560.
  - Chú thích không đè lên chữ: hình chữ nhật của nó không cắt dòng nào có chữ ở cột phải quá 3px.
  - Chạy lại phần mở màn hình với một chương nối bằng `\n` thay cho `\n\n`, có `...` ở giữa và ở cuối.
  - Sửa một dòng rồi "Về bản tự động" → `0 sửa tay`; Ctrl+Z trong cột phải → `1 sửa tay`. Xoá một dòng bên phải → có "Không đọc đoạn này · Sửa tay" và nút "Lấy lại".
  - Khung xung đột nằm ngay dưới đoạn liên quan; bấm "1 chỗ cần chọn" thì khung nằm trong tầm nhìn; cả hai nút đều cho đúng nội dung.
  - "Chỉ hiện chỗ khác" → có "N dòng giống nhau", mọi chú thích vẫn còn khi cuộn hết; bấm vào thì mở ra; tắt thì hiện lại đủ.
  - Văn bản lưu ra không chứa chữ nào của chú thích.
- [ ] **Step 4: Vẽ chú thích** bằng một `StateField` decoration ở trình soạn thảo bên phải, tính lại trong `report()`. Đổi chỉ số `mine` sang dòng của tài liệu, vì `speechLines` bỏ dòng trống. Cách đặt dưới đây đã đo là thẳng hàng:
  - `auto`, `hand`, xung đột: widget khối, `side: 1`, ở cuối dòng.
  - `cut` khi vị trí nằm trong một chunk có nội dung bên phải (`fromB < toB`): widget khối, `side: -1` ở đầu dòng `before` (cuối tài liệu: `side: 1`).
  - `cut` khi chunk rỗng bên phải (`fromB === toB`): widget nội dòng ở đầu dòng `before`, bên trong là phần tử `position: absolute; bottom: 100%; white-space: nowrap` (`.cm-line` là `position: relative`), không chiếm chiều cao. Ở cuối tài liệu thì `top: 100%` tại dòng cuối.
  - Mọi widget có `estimatedHeight` gần đúng, `eq` theo nội dung, và gọi `settle()` sau khi đổi. Nút trong widget dùng được bằng bàn phím.
  - Một chunk nhiều đoạn có thể lệch **bên trong** chunk như hiện nay; `aligned()` chỉ đo dòng giống nhau.
- [ ] **Step 5: Màu.** Cột trái: không nền, từ đổi có nền xám. Cột phải: dòng tự chuẩn hoá nền `#7c8cff` 8%, từ đổi 25%, chữ chú thích `#a9b8ff`; dòng sửa tay nền `--warn` 8%, vạch trái 3px `--warn`, từ đổi 25%, chú thích "Sửa tay" màu `--warn`. Bỏ đỏ và xanh lá. Vùng bù không còn gạch chéo.
- [ ] **Step 6: Nút.** "Về bản tự động" và "Lấy lại" gọi `undoHandEdit` rồi `setRight`, để vào lịch sử hoàn tác. Khung xung đột giữ nguyên câu chữ và hai nút hiện nay, thay cho danh sách ở cuối. "Chỉ hiện chỗ khác" (`aria-pressed`) gọi `reconfigure({ collapseUnchanged: { margin: 1, minSize: 2 } })`, tắt thì truyền `undefined`; dịch bằng `EditorState.phrases.of({ "$ unchanged lines": "$ dòng giống nhau" })` ở cả hai cột.
- [ ] **Step 7: Tài liệu.** `AGENTS.md`: mục App UI (menu, `--menu`, `--drawer`, ngưỡng) và mục Reading (`explain.ts`, `speech-notes.ts`, `data-holds-text`). `nghiep-vu.md`: phần "Sửa bản đọc bằng tay". `thiet-ke-he-thong.md`: bản đồ module. `ROADMAP.md`: nhật ký 2026-12-29 và liên kết spec.
- [ ] **Step 8: Kiểm toàn bộ:** `npm run check`, `xvfb-run -a npm run test:e2e:app`, `xvfb-run -a npm run test:e2e:flows`: đều OK.
- [ ] **Step 9: Commit** `feat(ui): chú thích lý do, xung đột tại chỗ và gập đoạn ở màn hình so sánh`
