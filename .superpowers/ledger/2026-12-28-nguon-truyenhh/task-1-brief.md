### Task 1: `robots.txt`: ký tự đại diện và ngoại lệ có chủ ý

**Files:**
- Modify: `src/core/sources/robots.ts`, `src/core/sources/http.ts`
- Test: `src/core/sources/robots.test.ts`, `src/core/sources/http.test.ts`

**Interfaces:**
- Produces: `PoliteClient.getText(url: string, o: ReqOpts & { ignoreRobots?: true })`, kiểu trả về không đổi. `parseRobots(text, agent)` giữ nguyên chữ ký.

- [ ] **Step 1: Viết test hỏng cho `parseRobots`**

```ts
test("* matches any run of characters, $ anchors the end, other characters are literal", () => {
  const ok = parseRobots("User-agent: *\nAllow: /wp-content/uploads/\nDisallow: /?s=*\nDisallow: *?replytocom\nDisallow: */attachment/*\nDisallow: /*.pdf$\n", "n2a");
  expect(ok("/?s=abc")).toBe(false);
  expect(ok("/xs=abc")).toBe(true); // "?" is not a wildcard
  expect(ok("/a/?replytocom=1")).toBe(false);
  expect(ok("/a/attachment/b")).toBe(false);
  expect(ok("/a/b.pdf")).toBe(false);
  expect(ok("/a/b.pdf?x=1")).toBe(true);
  expect(ok("/truyen/a/?tc=2")).toBe(true);
  expect(ok("/wp-content/uploads/a.jpg")).toBe(true);
});
```

- [ ] **Step 2: Viết test hỏng cho `ignoreRobots`** trong `http.test.ts`, dùng `rig` sẵn có với robots `User-agent: *\nDisallow: /?s=*\nDisallow: /w/`

```ts
test("ignoreRobots lets that one request through; the next one still follows robots.txt")
// getText("https://a.test/?s=x", { priority: "interactive", ignoreRobots: true }) resolves "hi"
// the same url without the flag rejects with SourceRefused

test("ignoreRobots keeps the gap and the User-Agent")
// two ignoreRobots calls in a row start >= 1000 ms apart; every call has ua "n2a/1.2.3"

test("ignoreRobots does not follow a redirect into a disallowed path")
// /?s=x answers 302 to /w/x -> rejects with SourceRefused, and /w/x is never requested
```

- [ ] **Step 3: Chạy, thấy hỏng**

Run: `npx vitest run src/core/sources/robots.test.ts src/core/sources/http.test.ts`
Expected: các test mới FAIL, test cũ PASS.

- [ ] **Step 4: Sửa `robots.ts`**

Khớp luật bằng cách tách theo `*` rồi dò từng mảnh bằng `indexOf` từ trái sang (không dựng `RegExp` từ dữ liệu của trang). `$` chỉ có nghĩa ở cuối luật: mảnh cuối phải nằm đúng cuối đường dẫn. Luật dài nhất vẫn thắng, bằng nhau thì `Allow`.

- [ ] **Step 5: Sửa `http.ts`**

Chuyển `ignoreRobots` qua `get` tới `run`. Trong `run`, chỉ bỏ qua `allowed()` ở lượt đầu (`hops === 0`); sau chuyển hướng thì kiểm như thường. `getBytes` không nhận cờ này.

- [ ] **Step 6: Chạy lại lệnh ở Step 3**

Expected: PASS toàn bộ.

- [ ] **Step 7: Commit** `feat(sources): robots.txt hiểu ký tự đại diện, thêm ngoại lệ ignoreRobots`

---

