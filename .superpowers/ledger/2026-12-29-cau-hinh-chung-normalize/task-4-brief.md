### Task 4: API cho Cài đặt và cho truyện

**Files:**
- Modify: `src/core/library/text-rules.ts`, `src/core/library/index.ts`, `src/main/api.ts`, `src/main/controller.ts` (`READS`)
- Test: `src/core/library/text-rules.test.ts`, `src/main/controller.test.ts`

**Interfaces:**
- Consumes: Task 3.
- Produces:

```ts
export type SharedScope = "chung" | "nguon" | "provider";
export type TextConfigView = {
  switches: Switches;
  builtinMasks: string[];
  groups: { scope: SharedScope; key: string; name: string; stories: number; rules: RuleRow[] }[];
};
/** `known` = the sources and the voice providers that exist now; a level that only has rules left is added after them. */
export function textConfigView(lib: Library, known: { sources: { key: string; name: string }[]; providers: { key: string; name: string }[] }): TextConfigView;
export function addSharedRule(lib: Library, p: { scope: SharedScope; key: string; kind: RuleKind; pattern: string; replacement: string }): { id: number };
/** Stories the change would touch. A rule is judged as if it existed already. */
export function textImpact(lib: Library, p: { switch: SwitchId } | { scope: SharedScope; key: string; kind: RuleKind; pattern: string }): number;
// addTextRule(lib, slug, p): p.scope also accepts "chung"
// cleanView(lib, slug).story: { id, rules, ignored, switches: Partial<Switches>, inherited: (InheritedRule & { levelName: string })[], off: { kind: RuleKind; pattern: string }[] }
// cleanView(...) also returns: globalSwitches: Switches, source: { key, name }, provider: { key, name }, builtinMasks: string[]
```

  - IPC mới: `textConfig()`, `textImpact(p)` (cả hai trong `READS`), `setGlobalSwitch(id, on)`, `addSharedRule(p)`, `setRuleOff(slug, p)`.

Quy định:
- Thứ tự `groups`: Chung (`name: "Chung"`), các nguồn, `FILE_SOURCE` (`"Tệp văn bản"`), các giọng đọc (Edge trước). `known` do `api.ts` lấy từ `c.sources()` và `readCustomProviders(c.env, "tts")` cộng Edge. Cấp mồ côi dùng `key` làm tên.
- `addSharedRule` và `addTextRule` dùng chung một bộ kiểm tra. `provider` chỉ nhận `thay`; `chung` nhận `cat`, `che`, `thay`; `bo-qua` chỉ cho `truyen`. `chung` luôn lưu `scope_key` rỗng.
- `textImpact` của công tắc: số truyện không đặt riêng công tắc đó. Của quy tắc: số truyện mà quy tắc này có mặt trong `inheritedRules`, tính như thể nó đã tồn tại.

- [ ] **Step 1: Viết test** trong `text-rules.test.ts`:
  - `textConfigView` có đủ nhóm theo thứ tự trên; quy tắc của provider `c-gone` không có trong `known` vẫn có nhóm và `removeTextRule` xoá được;
  - `addSharedRule` từ chối `provider` + `cat`, `chung` + cụm trùng (`Quy tắc này đã có.`), cụm trống;
  - `textImpact`: ba truyện, một truyện có quy tắc riêng `%`, một truyện đã tắt `%` → quy tắc `chung` `%` cho 1; công tắc `dots` với một truyện đặt riêng cho 2; quy tắc `provider` chỉ đếm truyện đang dùng provider đó, kể cả theo mặc định; quy tắc `cat` khi `cat` tắt toàn bộ cho 0;
  - `cleanView` trả `inherited` kèm `levelName`, và `off` gồm cả cụm mà quy tắc gốc đã bị xoá.
- [ ] **Step 2: Viết test** trong `controller.test.ts`: `textConfig` và `textImpact` không phát `changed`; `setGlobalSwitch` phát `changed` và quét nền làm chương có dòng `...` thành lệch (theo mẫu test quét nền gần dòng 1954); tham số sai kiểu báo lỗi tiếng Việt.
- [ ] **Step 3: Chạy** `npx vitest run src/core/library src/main` → FAIL ở test mới.
- [ ] **Step 4: Cài đặt.** `CleanDialog` sửa vừa đủ để chạy với dạng mới của `cleanView`; giao diện đầy đủ ở Task 6.
- [ ] **Step 5: Chạy** `npm run check` → PASS.
- [ ] **Step 6: Commit** `feat(app): API cấu hình normalize chung`

---

