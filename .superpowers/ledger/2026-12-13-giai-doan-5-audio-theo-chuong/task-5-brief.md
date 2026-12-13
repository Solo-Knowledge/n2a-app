### Task 5: Đổi tên "giọng đọc đã lưu"

**Files:**
- Modify: `src/core/library/library.ts` (`AudioState` → `VoiceCacheState`, `ChapterStatus.audio` → `voiceCache`, `audioExpiresAt` → `voiceCacheExpiresAt`, `audioOf` → `voiceCacheOf`, `noteAudioReady` → `noteVoiceReady`), `src/core/pipeline.ts` (`onAudioReady` → `onVoiceReady`), `src/core/library/worker.ts:263`
- Modify: `src/renderer/src/view.ts` (`audioBadge` → `voiceCacheBadge`, `videoBadge` → `chapterBadge`; nhãn theo Global Constraints), `src/renderer/src/StoryScreen.tsx`, `src/shared/ipc.ts`
- Test: `src/renderer/src/view.test.ts` (`voiceCacheBadge`, `chapterBadge`), các test lõi dùng `.audio`

**Interfaces:**
- Produces: `ChapterStatus.voiceCache: "dang-xu-ly" | "san-sang" | "mot-phan" | "can-tao"`, `ChapterStatus.voiceCacheExpiresAt: number | null`; `chapterBadge(c)`, `voiceCacheBadge(c, now)`.

- [ ] **Step 1: Write the failing test** `view.test.ts`:
  ```ts
  expect(voiceCacheBadge({ voiceCache: "san-sang", voiceCacheExpiresAt: null }, 0).text).toBe("Đã lưu giọng đọc");
  expect(voiceCacheBadge({ voiceCache: "san-sang", voiceCacheExpiresAt: 5 * 3_600_000 }, 0).text).toBe("Đã lưu giọng đọc · còn ~5 giờ");
  expect(voiceCacheBadge({ voiceCache: "mot-phan", voiceCacheExpiresAt: 1 }, 0).text).toBe("Giọng đọc lưu chưa đủ");
  expect(chapterBadge({ state: "co-audio", reasons: [], notes: [] }).text).toBe("Có audio");
  expect(chapterBadge({ state: "chua-co-audio", reasons: [], notes: [] }).text).toBe("Chưa có audio");
  expect(chapterBadge({ state: "mat-file", reasons: [], notes: [] }).text).toBe("Mất file audio");
  ```
- [ ] **Step 2:** Run `npx vitest run src/renderer/src/view.test.ts` → FAIL.
- [ ] **Step 3:** Implement đổi tên theo Files.
- [ ] **Step 4:** Run `npm run typecheck && npx vitest run` → PASS; `rg -n "audioBadge|audioExpiresAt|noteAudioReady|onAudioReady|Có âm thanh|Âm thanh chưa đủ" src` → không kết quả.
- [ ] **Step 5:** Commit `refactor: "giọng đọc đã lưu" tách tên khỏi audio của chương`.

