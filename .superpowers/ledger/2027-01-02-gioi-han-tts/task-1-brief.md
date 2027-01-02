### Task 1: Cấu hình giới hạn

**Files:**
- Create: `src/core/providers/limits.ts`, `src/core/providers/limits-config.ts`
- Modify: `src/core/providers/config.ts` (`writeEntry`, chỗ xoá `pauses` khi gỡ provider)
- Test: `src/core/providers/limits-config.test.ts`

**Interfaces:**
- Consumes: `SourceLimit`, `LimitField`, `LIMIT_MAX` từ `core/sources/limits.ts`; `readUserConfig`, `updateUserConfig`; `InputError` từ `core/text/loader`.
- Produces, trong `limits.ts`:
  ```ts
  export type TtsLimit = SourceLimit & { parallel: number };
  export type TtsLimitPatch = Partial<TtsLimit>;
  export const DEFAULT_TTS_LIMIT: TtsLimit; // { parallel: 2, perSecond: null, perMinute: null, perHour: null }
  export const maxParallel: (providerId: string) => number; // "edge" → 8, khác → 32
  ```
- Produces, trong `limits-config.ts`:
  ```ts
  export function readTtsLimit(id: string, env?: Env): TtsLimit; // không bao giờ ném lỗi
  export function ttsLimitIsDefault(id: string, env?: Env): boolean;
  export function saveTtsLimit(id: string, patch: TtsLimitPatch | null, env?: Env): Promise<void>; // null = về mặc định
  ```

- [ ] **Step 1: Viết test hỏng.** Dùng `cfgEnv`, `write`, `fileOf` như `pauses.test.ts`.

```ts
const D = { parallel: 2, perSecond: null, perMinute: null, perHour: null };

test("no entry: the default, for edge and for a custom provider", () => {
  const env = cfgEnv();
  expect(readTtsLimit("edge", env)).toEqual(D);
  expect(readTtsLimit("c-ab12cd", env)).toEqual(D);
  expect(ttsLimitIsDefault("edge", env)).toBe(true);
});

test("a bad field falls back alone, the good ones stay", () => {
  const env = cfgEnv();
  write(env, { ttsLimits: { edge: { parallel: 9, perSecond: 1.5, perMinute: 40, perHour: "x" } } });
  expect(readTtsLimit("edge", env)).toEqual({ ...D, perMinute: 40 });
});

test.each([[[1]], ["x"], [{ edge: 3 }]])("a broken ttsLimits %j gives the default", (bad) => {
  const env = cfgEnv();
  write(env, { ttsLimits: bad });
  expect(readTtsLimit("edge", env)).toEqual(D);
});

test("a patch keeps the other fields; only what differs from the default is stored", async () => {
  const env = cfgEnv();
  write(env, { library: "/x" });
  await saveTtsLimit("edge", { parallel: 4 }, env);
  await saveTtsLimit("edge", { perMinute: 40 }, env);
  expect(fileOf(env)).toEqual({ library: "/x", ttsLimits: { edge: { parallel: 4, perMinute: 40 } } });
  expect(ttsLimitIsDefault("edge", env)).toBe(false);
  await saveTtsLimit("edge", { parallel: 2, perMinute: null }, env);
  expect(fileOf(env)).toEqual({ library: "/x" });
});

test("null removes only that provider's entry", async () => {
  const env = cfgEnv();
  write(env, { ttsLimits: { edge: { parallel: 3 }, "c-ab12cd": { parallel: 32 } } });
  await saveTtsLimit("edge", null, env);
  expect(fileOf(env)).toEqual({ ttsLimits: { "c-ab12cd": { parallel: 32 } } });
});

test("out of range is refused and nothing is written", async () => {
  const env = cfgEnv();
  await expect(saveTtsLimit("edge", { parallel: 9 }, env)).rejects.toThrow("Số đoạn cùng lúc phải là số nguyên từ 1 đến 8.");
  await expect(saveTtsLimit("c-ab12cd", { parallel: 33 }, env)).rejects.toThrow("Số đoạn cùng lúc phải là số nguyên từ 1 đến 32.");
  await expect(saveTtsLimit("edge", { perSecond: 0 }, env)).rejects.toThrow("Giới hạn lượt/giây phải là số nguyên từ 1 đến 100.");
  await expect(saveTtsLimit("edge", { perMinute: 6001 }, env)).rejects.toThrow("Giới hạn lượt/phút phải là số nguyên từ 1 đến 6.000.");
  await expect(saveTtsLimit("edge", { perHour: 1.5 }, env)).rejects.toThrow("Giới hạn lượt/giờ phải là số nguyên từ 1 đến 360.000.");
  expect(existsSync(configFile(env))).toBe(false);
});
```

  Thêm test "removing a provider removes its limits in the same write": file có provider custom `c-ab12cd` cùng `pauses` và `ttsLimits` của nó và của `edge`; sau `removeCustomProvider("c-ab12cd", env)` thì cả hai khoá chỉ còn `edge`.

- [ ] **Step 2:** `npx vitest run src/core/providers/limits-config.test.ts`. Mong đợi: FAIL vì chưa có module.
- [ ] **Step 3: Cài đặt.** Khoá `ttsLimits` rỗng thì bỏ hẳn khỏi file, như `savePauses`. Mọi lỗi giá trị là `InputError`. Trong `writeEntry`, xoá cả `pauses[id]` và `ttsLimits[id]`.
- [ ] **Step 4:** `npx vitest run src/core/providers` và `npm run typecheck`, chạy song song. Mong đợi: PASS.
- [ ] **Step 5:** Commit `feat(tts): đọc và lưu giới hạn tốc độ của từng provider`.

