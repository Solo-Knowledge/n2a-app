### Task 3: Cấu hình theo provider, worker và IPC

**Files:**
- Create: `src/core/providers/pauses.ts`
- Modify: `src/core/providers/config.ts` (`writeEntry`), `src/core/library/worker.ts`, `src/main/api.ts`, `src/main/controller.ts`
- Test: `src/core/providers/pauses.test.ts`, `src/core/library/jobs.test.ts`, `src/main/controller.test.ts`

**Interfaces:**
- Consumes: `Pauses` (Task 1), `ConvertOptions.pauses` (Task 2).
- Produces:

```ts
export const PAUSE_MIN_MS = 100, PAUSE_MAX_MS = 3000;
export const SHORT_PAUSES: Pauses; // 450 / 650 / 1200
export function defaultPauses(id: string): Pauses | null;                    // edge → SHORT_PAUSES, others → null
export function readPauses(id: string, env?: Env): Pauses | null;            // the saved entry when valid, else the default
export function savePauses(id: string, value: Pauses | null, env?: Env): Promise<void>;
// worker RunOptions
pausesFor?: (providerId: string) => Pauses | null; // default: readPauses
// IPC
pauses(id): { value: Pauses | null; default: Pauses | null; suggested: Pauses }
savePauses(id, value: Pauses | null): null
```

- [ ] **Step 1: Viết test hỏng cho `pauses.ts`**

- Không có file, không có khoá: `edge` cho 450/650/1200, `c-ab12cd` cho `null`.
- Đã lưu `null` cho `edge`: trả `null`, không trả mặc định.
- `test.each` các mục hỏng: `"x"`, `[]`, `{ sentence: 450 }`, `{ sentence: -1, paragraph: 650, scene: 1200 }`, `{ sentence: 450.5, … }`, `{ sentence: 3001, … }`, và `pauses` là mảng: trả mặc định, không ném lỗi.
- `savePauses` giữ nguyên `library`, `providers`, `ai`, khoá lạ và mục của provider khác.
- Lưu giá trị bằng mặc định thì xoá mục của provider đó; khoá `pauses` rỗng thì bỏ luôn khoá.
- `savePauses` với giá trị ngoài khoảng ném `InputError` `Mỗi mức nghỉ phải từ 0,1 đến 3 giây.` và không ghi gì.
- `removeCustomProvider` xoá mục `pauses` của nó trong cùng một lần ghi.

- [ ] **Step 2: Viết test hỏng cho worker** trong `jobs.test.ts`

Dùng `FakeProvider({ tone: true })`:
- Truyện dùng Edge: worker đưa mức của `edge` vào `convert`, audio ngắn hơn khi `pausesFor` trả `null`.
- Đổi mức giữa hai chương của cùng một job: chương sau dùng mức mới.
- Tạo xong, đổi mức: chương vẫn `co-audio`, `voiceCache` vẫn `san-sang`. Tạo lại chương đó: provider không bị gọi, `durationS` đổi.

- [ ] **Step 3: Viết test hỏng cho IPC** trong `controller.test.ts`

- `pauses("edge")` trả đủ ba trường, không phát `changed` (thêm vào `READS`).
- `savePauses` từ chối id không phải provider TTS bằng `InputError`, và giá trị sai kiểu bằng câu tiếng Việt ở Step 1.

- [ ] **Step 4: Chạy, thấy hỏng; viết code; chạy lại, thấy qua; commit**

`pausesFor` được gọi theo `eff.provider` trong `runChapter`, cùng chỗ tạo provider.

Run: `npm run typecheck && npx vitest run src/core/providers src/core/library src/main src/boundaries`
Expected: PASS.

```bash
git add src && git commit -m "feat(provider): cấu hình khoảng nghỉ theo provider, worker áp dụng từng chương"
```

---

