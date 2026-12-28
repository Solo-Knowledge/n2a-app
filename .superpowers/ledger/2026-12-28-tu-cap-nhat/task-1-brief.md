### Task 1: Máy trạng thái cập nhật

**Files:**
- Create: `src/main/updater.ts`
- Modify: `src/shared/ipc.ts`
- Test: `src/main/updater.test.ts`

**Interfaces:**
- Produces, trong `src/shared/ipc.ts`:

```ts
export type UpdateState =
  | { kind: "unsupported" }
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "latest" }
  | { kind: "available"; version: string; canInstall: boolean; dismissed: boolean }
  | { kind: "downloading"; version: string; percent: number }
  | { kind: "ready"; version: string }
  | { kind: "installing"; version: string }
  // version null = a check by hand failed; else the download of that version failed
  | { kind: "failed"; version: string | null; message: string; dismissed: boolean };
export type UpdateStatus = { current: string; state: UpdateState };
// AppEvent gains: { type: "update"; status: UpdateStatus }
```

- Produces, trong `src/main/updater.ts`:

```ts
export type UpdateBackend = {
  /** The newer version, or null when this one is the latest. */
  check(): Promise<string | null>;
  /** Rejects on failure, and when `signal` aborts. */
  download(onPercent: (percent: number) => void, signal: AbortSignal): Promise<void>;
  /** Starts the installer and quits the app; `onError` when it could not start. */
  install(onError: (e: unknown) => void): void;
};
export type UpdatesDeps = {
  current: string;
  backend: UpdateBackend | null; // null = unsupported
  canInstall: boolean;           // false = portable
  emit(status: UpdateStatus): void;
  beforeInstall(): Promise<void>;
  relaunch(): void;
  openUrl(url: string): Promise<void>;
  log?: Pick<OpLog, "write">;
  now?: () => number;
};
export const RECHECK_MS = 6 * 60 * 60 * 1000;
export class Updates {
  constructor(deps: UpdatesDeps);
  status(): UpdateStatus;
  autoCheck(): Promise<void>; // skipped within RECHECK_MS of the last check that was started
  check(): Promise<void>;     // by hand: shows "checking", then latest/available/failed; clears `dismissed`
  download(): Promise<void>;
  cancel(): void;
  install(): Promise<void>;
  dismiss(): void;
  openPage(): Promise<void>;
}
```

- [ ] **Step 1: Viết test hỏng** với backend giả có `check`/`download` điều khiển bằng deferred, `emit` gom vào mảng, `now` chỉnh được. Mỗi dòng là một test:

  - `autoCheck finds 0.2.0`: `{ kind: "available", version: "0.2.0", canInstall: true, dismissed: false }`, và không phát `checking`.
  - `autoCheck runs again only after 6 hours`: gọi ở 0, `RECHECK_MS - 1`, `RECHECK_MS` → `backend.check` chạy 2 lần.
  - `a failed autoCheck keeps the available state and only logs`: trạng thái vẫn `available`; log có `warn`, `update-check-failed`.
  - `a failed check by hand is shown`: `{ kind: "failed", version: null, message: "Không kiểm tra được bản mới. Kiểm tra kết nối mạng rồi thử lại.", dismissed: false }`.
  - `check by hand with nothing new gives latest`.
  - `a check by hand during an autoCheck`: chỉ một lượt `backend.check`, phát `checking`, và lỗi được hiện như kiểm tra tay.
  - `download reports whole percents once`: 10.2, 10.9, 11 → phát `percent` 0, 10, 11; xong thì `ready`.
  - `download twice starts one download`.
  - `cancel returns to available and ignores the old run`: huỷ, tải lại, lượt cũ báo 90 rồi reject → trạng thái vẫn là `downloading` của lượt mới, `percent: 0`.
  - `a failed download can be retried`: `failed` với `version: "0.2.0"`, `message: "Không tải được bản cập nhật. Chi tiết có trong log."`; `download()` lần nữa thành `downloading`.
  - `checks do nothing while downloading, ready or installing`.
  - `install closes the app's work first`: thứ tự gọi là `["beforeInstall", "install"]`; gọi hai lần vẫn chỉ một lượt; `beforeInstall` reject thì ghi log và vẫn cài.
  - `an installer that cannot start relaunches the app`: `onError` → `relaunch` được gọi đúng một lần, log `error`, `update-install-failed`.
  - `install does nothing unless ready`.
  - `dismiss hides this version, a newer one shows again`: 0.2.0 dismissed, `autoCheck` lại ra 0.2.0 vẫn `dismissed: true`, ra 0.3.0 thì `false`. `dismiss` cũng dùng được ở `failed`.
  - `portable: download opens nothing and starts nothing`: `canInstall: false` → `backend.download` không chạy.
  - `openPage`: mở `https://github.com/Solo-Knowledge/n2a-app/releases/tag/v0.2.0`; chưa biết phiên bản mới thì mở `https://github.com/Solo-Knowledge/n2a-app/releases/latest`.
  - `no backend is unsupported and every method is harmless`.

- [ ] **Step 2:** `npx vitest run src/main/updater.test.ts` → FAIL vì chưa có `./updater`.
- [ ] **Step 3: Viết kiểu và `Updates`.** Các phương thức không ném lỗi ra ngoài, trừ `openPage`. Ghi log `info` cho `update-available`, `update-downloaded`, `update-installing` (kèm `version`); lỗi dùng `errorFields`.
- [ ] **Step 4:** Chạy lại lệnh ở Step 2 → PASS; `npm run typecheck` → không lỗi.
- [ ] **Step 5: Commit** `feat(update): máy trạng thái cập nhật`

---

