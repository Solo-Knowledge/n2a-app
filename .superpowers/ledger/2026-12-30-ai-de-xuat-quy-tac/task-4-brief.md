### Task 4: API

**Files:**
- Modify: `src/main/api.ts`, `src/main/controller.ts`
- Test: `src/main/controller.test.ts` hoặc file test API hiện có của `cleanView`/`textConfig`

**Interfaces:**
- Consumes: Task 3.
- Produces (renderer gọi qua `api`):

```ts
textProposals(slug): { pending: Proposal[]; kept: number; dismissed: number; provider: string | null } // READS; provider = label of the text provider in use, null = none or not chosen
prepareProposals(slug, requestId): { phrases: number; calls: number; remaining: number }            // READS; the items stay in the main process
proposeNext(slug, requestId): { proposed: number; kept: number; callsLeft: number }                  // one call
addProposals(slug, items): { added: number; failed: { key: string; message: string } | null }
dismissProposals(slug, keys): null
resetProposals(slug): null
```

- `prepareProposals` và `proposeNext` chạy trong `withAbort`, huỷ bằng `cancelAi`. Danh sách đã chuẩn bị giữ trong bộ nhớ main theo **đối tượng thư viện và slug**; đổi thư viện thì coi như chưa chuẩn bị ("Hãy tìm đề xuất lại."). Mỗi lượt lấy khỏi danh sách trước khi gọi.
- `N2A_PROVIDER=fake`: `provider` là `"Giả"`.
- Kiểm kiểu tham số như các lệnh cạnh đó (`str`, mảng, đối tượng).

- [ ] **Step 1: Test (fail):** `textProposals` và `prepareProposals` không phát `changed`, `proposeNext` có phát; 61 cụm → `calls: 2`, lượt một trả `callsLeft: 1`, lượt hai `0`; `cancelAi` giữa lượt → lỗi "Đã huỷ."; chuẩn bị ở thư viện A, mở thư viện B có cùng slug, `proposeNext` → lỗi, B không có dòng nào; chưa cấu hình provider → `provider: null`; log vận hành sau một vòng đầy đủ (kể cả lượt lỗi định dạng) không chứa cụm "Arthur".
- [ ] **Step 2: Viết, chạy `npx vitest run src/main`, PASS; commit** `feat(app): API đề xuất quy tắc`

