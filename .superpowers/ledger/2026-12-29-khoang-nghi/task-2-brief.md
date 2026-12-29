### Task 2: Áp dụng lúc ghép chương, phụ đề dời theo

**Files:**
- Modify: `src/core/text/chunker.ts`, `src/core/pipeline.ts`, `src/core/media/ffmpeg.ts`, `src/core/providers/fake.ts`
- Test: `src/core/text/chunker.test.ts`, `src/core/pipeline.pauses.test.ts` (tạo mới)

**Interfaces:**
- Consumes: Task 1.
- Produces:

```ts
// chunker.ts: Chunk has one more field
/** Code-point offsets in `text` right after the last character of every paragraph that ends in this chunk. */
paragraphEnds: number[];
// pipeline.ts
export type ConvertOptions = { /* … */ pauses?: Pauses | null }; // absent or null = as the provider read it
// fake.ts
export type FakeOptions = { /* … */ tone?: boolean }; // audible: a tone per clause, with edge-like pauses
```

- [ ] **Step 1: Viết test hỏng cho `paragraphEnds`**

```ts
test("paragraphEnds marks where each paragraph of the chunk ends", () => {
  const ends = (s: string, max: number) => chunkParagraphs(splitParagraphs(cleanText(s)), max).map((c) => [c.text, c.paragraphEnds]);
  expect(ends("Tên\n\nMột hai.\n\nBa bốn.", 100)).toEqual([["Tên.", [4]], ["Một hai. Ba bốn.", [8, 16]]]);
  expect(ends("Tên\n\nMột hai ba. Bốn năm sáu.", 12)).toEqual([["Tên.", [4]], ["Một hai ba.", []], ["Bốn năm sáu.", [12]]]);
  expect(ends("Tên\n\n***\n\nHết.", 100)[1]).toEqual(["***", []]);
});
```

Test nào so sánh nguyên `Chunk` thì thêm trường mới. Test fingerprint và golden phải qua mà **không sửa** giá trị mong đợi.

- [ ] **Step 2: Cho `FakeProvider` chế độ `tone`**

Mỗi lượt gồm: 140 ms im; mỗi vế (tách ở `,;:` và cuối câu) là sóng 440 Hz biên độ 8000, 60 ms mỗi chữ-số chia cho `rate`; 300 ms im sau vế giữa câu, 900 ms sau câu, 840 ms ở cuối lượt. `sentences` trả đúng lúc bắt đầu và độ dài phần có tiếng của từng câu. `getProvider` tạo provider giả với `tone: true` khi `env.N2A_FAKE_TONE === "1"`. Không đặt thì đầu ra của provider giả giữ nguyên từng byte.

- [ ] **Step 3: Viết test hỏng** trong `pipeline.pauses.test.ts`, theo cách dựng của `pipeline.subtitles.test.ts`

Văn bản: `Chương 1: Tên`, `Câu một, vế hai. Câu hai.`, `Câu ba.`, `***`, `Câu bốn.` Đọc lại mp3 thành PCM rồi đo bằng `findSilences`, sai số 60 ms vì mã hoá mp3.
- `pauses` = 450/650/1200: các chỗ nghỉ lần lượt là 1200 (sau tiêu đề), 300 (phẩy), 450 (hết câu), 650 (hết đoạn), 1200 (ngắt cảnh).
- Mốc bắt đầu của từng cue cách lúc tiếng của câu đó bắt đầu không quá 60 ms; cue không chồng nhau; cue cuối không vượt `durationS`.
- `maxChunkChars: 12` (đoạn bị chia nhiều lượt): chỗ nối ở cuối câu là 450, không có chỗ nghỉ nào dài hơn 1200.
- `sentences: false`: chỗ nghỉ trong lượt không quá 450, `chunksSelfSplit` bằng `chunksTotal`, cue vẫn không chồng nhau.
- `pauses: null` và không truyền `pauses`: `.srt` và mp3 giống hệt nhau từng byte.
- Chạy lần một không có `pauses`, lần hai có, cùng `workRoot` và `keepWork`: lần hai `provider.calls` rỗng, `chunksFromCache` bằng `chunksTotal`, audio ngắn hơn, nội dung file trong cache không đổi.
- Provider giả mặc định (im hoàn toàn) với `pauses`: `durationS` và `.srt` giống khi không có `pauses`.

Run: `npx vitest run src/core/pipeline.pauses.test.ts src/core/text`
Expected: FAIL.

- [ ] **Step 4: Nối vào `convert`**

- Tách phần giải nén một file của `decodeToPcm` thành hàm dùng chung. Không có `pauses` thì đi đúng đường hiện nay.
- `after` của một lượt: `scene` khi `pauseAfterMs` là `LONG_PAUSE_MS` hoặc ngay sau nó là dòng ngắt cảnh; `paragraph` khi là `PARAGRAPH_PAUSE_MS`; bằng 0 thì `sentence` nếu `endsSentence(text)`, ngược lại `null`.
- `marks` lấy từ `alignSentences`: giữa hai câu liền nhau, mức là `paragraph` khi vị trí cuối câu trước (bỏ khoảng trắng cuối) nằm trong `paragraphEnds`, ngược lại `sentence`. `alignSentences` trả `null` thì `marks` là `null`.
- Phụ đề: đưa `timeChunk` các mốc câu đã qua `at`, cùng `startMs` và `audioMs` mới.

- [ ] **Step 5: Chạy lại, thấy qua, rồi commit**

Run: `npm run typecheck && npx vitest run src/core`
Expected: PASS, các test pipeline cũ không phải sửa.

```bash
git add src/core && git commit -m "feat(pipeline): rút khoảng nghỉ lúc ghép chương, phụ đề dời theo"
```

---

