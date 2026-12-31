### Task 4: Tính đề xuất

**Files:**
- Modify: `src/core/sources/suggest.ts`
- Create: `src/core/sources/suggest.test.ts`

**Interfaces:**
- Consumes: `SourceLimit` (Task 2), `Suggestion`, `BlockRecord` (Task 3).
- Produces:

```ts
export type SuggestInput = {
  status: number; limit: SourceLimit;
  m: number; h: number; last10: number; otherBestHour: number;
  crowd: { blockedEarly: number; lastMinute: number }; usableIps: number;
};
export function suggest(i: SuggestInput): Suggestion;
/** What Settings and the notice show; null once dismissed, or once the limit is at or below the suggested value. */
export function openSuggestion(b: BlockRecord | null, limit: SourceLimit): Suggestion | null;
```

- [ ] **Step 1: Viết test hỏng**, `test.each`. Không ghi gì thêm thì `status 429`, `last10 = 0`, `otherBestHour = 0`, `crowd {0,0}`, `usableIps 1`, giới hạn `(5,–,–)`:

| `m`, `h` | Khác | Kết quả |
|---|---|---|
| 20, 20 | | `perMinute` 16 |
| 12, 20 | | `perMinute` 9 |
| 28, 28 | `last10` 28, giới hạn `(5,60,–)` | `perSecond` 2 |
| 16, 60 | giới hạn `(5,16,–)` | `perHour` 48 |
| 10, 10 | `last10` 10, giới hạn `(5,60,–)` (ô giây ra 0) | `perMinute` 8 |
| 28, 28 | `last10` 28, giới hạn `(2,60,–)` | giữ, `lowest` |
| 2, 2 | | giữ, `few-calls` |
| 20, 20 | `status` 403 | giữ, `refused` |
| 20, 20 | `otherBestHour` 30 | giữ, `shared-ip` |
| 20, 20 | `otherBestHour` 29 | `perMinute` 16 |
| 1, 1 | `crowd {3, 40}`, `usableIps` 4 | `perMinute` 8, `wholeSource` |
| 5, 5 | giới hạn `(5,1,–)` | giữ, `lowest` |

  Thêm: `openSuggestion` trả `null` khi `dismissed`, khi giới hạn đã bằng hoặc thấp hơn số đề xuất; đề xuất `keep` vẫn được trả về.
- [ ] **Step 2:** `npx vitest run src/core/sources/suggest.test.ts`. Expected: FAIL.
- [ ] **Step 3: Cài `suggest`** đúng thứ tự bảng "Cách tính đề xuất" của spec. Ô giây = `floor(0.8 * last10 / 10)`. Mọi số ra: làm tròn xuống, ít nhất 1, và phải thấp hơn ô đang đặt, không thì `lowest`.
- [ ] **Step 4:** Chạy lại. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sources): đề xuất giới hạn khi IP bị chặn`.

