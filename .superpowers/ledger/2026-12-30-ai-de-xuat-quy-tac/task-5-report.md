# Task 5 report: Tab "AI đề xuất"

Status: DONE_WITH_CONCERNS (minor)
Commit: c428c3f feat(ui): tab AI đề xuất trong hộp Làm sạch

## Done
- `src/renderer/src/view.ts`: `sendQuestion`, `proposalPlaces`, `ProposalDraft`, `mergeDrafts` (returns the same object when nothing changed, so the effect does not loop), plus `addedNote(picked, added)` so the toast never calls items the story already had "new rules" (carry-over: `added` excludes already-done items): "Đã thêm 3 quy tắc." / "Đã thêm 1 quy tắc. 2 mục đã có sẵn quy tắc." / "Truyện đã có sẵn quy tắc cho 2 mục này."
- `src/renderer/src/ProposalsTab.tsx` (new): `useProposals(slug)` hook (state) + `ProposalsTab` (view).
  - `useLive(api.textProposals, keep: true)`; drafts merged with `mergeDrafts` on every reload.
  - Run: one `Run { id, cancelled }` per click; the same requestId for `prepareProposals` and every `proposeNext`. `current` ref is cleared only in the run's `finally` (after its last call settled), so "Tìm đề xuất" cannot re-prepare while a call of the old run is in flight (the Task 4 resend case), even right after "Huỷ" (phase "Đang huỷ…", button disabled until it settles). Double click: ref guard, the question is asked once (checked in a real run).
  - Phases: "Đang quét các chương…" → `confirm(sendQuestion(...), "Gửi")` → "Đang hỏi AI, lượt n/N…", list reloads after each call. Error: stop, toast, results kept. 0 phrases: toast "Không tìm thấy cụm nào cần xét." Leftover: "Còn N cụm chưa xét, bấm Tìm đề xuất để xét tiếp."
  - Close/unmount: `cancelAi(id)`, `run.cancelled = true`; every late answer/error is checked against `cancelled` and dropped silently.
  - Items: checkbox (`aria-label` "Chọn “phrase”"), kind "Cách đọc"/"Sửa chữ"/"Cắt", input with `aria-label` "Chữ thay cho “phrase”" (none for Cắt; typing ticks the item), "N chỗ, M chương" + " · AI không chắc", first snippet (not for Cắt, whose snippet is the line itself). "Thêm N quy tắc" disabled when N = 0 or a picked non-cut item has an empty box. `failed` → error toast naming the phrase, item gets a red border + message; cleared when that item is edited or a later add works. "Bỏ qua mục đã chọn", "Chọn hết"/"Bỏ chọn hết". "Xét lại từ đầu" only when kept+dismissed > 0, asks, disabled during a run. Fixed line "Phụ đề .srt cũng ghi theo chữ đã thay."
  - `provider === null`: "Tìm đề xuất" is replaced by "Chưa có provider văn bản." + "Mở Cài đặt" → Settings section `set-providers`.
  - `dirty` = a pending item whose box differs from the AI value.
- `CleanDialog.tsx`: holds `useProposals(slug)` (tab switches keep the run and the drafts), third tab "AI đề xuất" with the pending count, close guard = `dirty || proposals.dirty` (same message), `openTextSettings(section?)`. The staleAudio footer / "Tạo lại audio" stays as before and updates on `changed`.
- `StoryScreen.tsx` / `App.tsx`: `openTextSettings` takes an optional section (default `set-text`).
- `styles.css`: `.ai-*` classes; items use `content-visibility: auto` + `contain-intrinsic-size` for long lists; `min-width: 0` / `overflow-wrap: anywhere` against horizontal overflow.

## TDD evidence
- 5 new tests in `view.test.ts` failed first ("sendQuestion/proposalPlaces/mergeDrafts is not a function"), then `addedNote` test failed before its function existed; all pass after.
- `npm run typecheck` clean; `npx vitest run src/renderer src/boundaries`: 9 files, 142 passed; `npm run build:app` OK.

## Checked in the real app (Electron + xvfb, throw-away script in /tmp, fake provider, not committed)
- Double click "Tìm đề xuất": one question "Gửi 8 cụm kèm câu trích tới Giả trong 1 lượt gọi?"; list of 8 with tab count; edited "A-thơ" survives a tab switch; "Đóng" with edited text asks; "Thêm 6 quy tắc" → toast "Đã thêm 6 quy tắc." and rules in the DB (incl. Arthur → A-thơ).
- "Xét lại từ đầu" asks, hides afterwards, and the next run proposes the kept phrase again; declining the send question sends nothing; "Bỏ qua mục đã chọn" works.
- Without `N2A_PROVIDER=fake` and no provider: "Chưa có provider văn bản." + "Mở Cài đặt" closes the dialog and shows Settings with `#set-providers` visible.
- No horizontal overflow of `.modal` (scrollWidth == clientWidth) at 1100 and 800 px wide. Screenshots looked right to me.

## Needs a human eye / not checked
- Smooth scrolling with 300 items at the 960×600 minimum window (only 8 items tried).
- "Huỷ" mid-scan and mid-call, "Đang huỷ…", and an error on call 2/3 (the fake answers instantly; logic only reviewed). Task 6 e2e should cover it.
- The `failed` marking path (hard to trigger with the fake).
- Multi-call progress text "Đang hỏi AI, lượt 2/4…" (only 1-call runs were tried).

## Concerns / notes
- Add/dismiss stay allowed while a run is in progress (review while AI works); only reset is blocked. Backend handles it; say if that should be blocked too.
- The "còn N cụm chưa xét" count is only known after a finished run (`prepareProposals.remaining`); it is shown as the line under the bar, not also in the header (to avoid saying it twice), and cleared on the next run, cancel or error.
- Pre-existing: on opening the dialog the Modal focuses the first tab ("Cần xem"), whose focus look resembles the selected look; not changed.
