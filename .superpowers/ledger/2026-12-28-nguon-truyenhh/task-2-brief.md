### Task 2: Fixture của truyenhh.com

**Files:**
- Create: `scripts/capture-fixtures-truyenhh.mjs`, `src/core/sources/fixtures/truyenhh-com/*`

**Interfaces:**
- Produces: các file `robots.txt`, `home.html`, `search.html`, `search-empty.html`, `story.html`, `story-long.html`, `toc-last.html`, `chapter-open.html`.

- [ ] **Step 1: Viết script**, theo khuôn của `scripts/capture-fixtures-webnovel.mjs` (cùng user-agent, nghỉ 2 giây giữa hai lượt, bỏ qua đường dẫn bị `robots.txt` cấm). Riêng `/?s=` được miễn, kèm comment dẫn tới spec.

| File | Đường dẫn |
|---|---|
| `home` | `/` |
| `search` | `/?s=` + `encodeURIComponent("ngôn triều mộ")` |
| `search-empty` | `/?s=zzqqxxyy` |
| `story` | `/truyen/tien-nhiem-deu-la-alpha/` (10 chương, không phân trang) |
| `story-long` | `/truyen/muc-than-ky/` (1.988 chương, 40 trang) |
| `toc-last` | `/truyen/muc-than-ky/?tc=40` |
| `chapter-open` | `/truyen/tien-nhiem-deu-la-alpha/chuong-1/` |

Làm sạch mỗi trang:
- Trong `<body>` chỉ giữ `#th-main`. Riêng `home` chỉ giữ `.home-decu` và `.home-hot` bên trong đó.
- Bỏ `script, style, svg, noscript, link, iframe, form, .cmt-wrap, .th-aff-slot`.
- Các thẻ meta mô tả, `.truyen-intro-body` và `.sr-intro` thành "Mô tả giả.".
- `.chuong-content` của `chapter-open` thành 12 thẻ `<p>Đoạn giả số N. Đây là văn bản giả dùng cho thử nghiệm.</p>`; thiếu `.chuong-content` thì script báo lỗi.

- [ ] **Step 2: Chạy script**

Run: `node scripts/capture-fixtures-truyenhh.mjs`
Expected: 7 dòng `saved …`.

- [ ] **Step 3: Kiểm không còn văn bản thật**

Run: `grep -rlE "Hạ Lâm|Khải Ân|Beta chính hiệu|Tần Mục|Đại Khư" src/core/sources/fixtures/truyenhh-com; grep -c "Đoạn giả số" src/core/sources/fixtures/truyenhh-com/chapter-open.html`
Expected: lệnh đầu không in gì, lệnh sau in số lớn hơn 0. Đọc lướt thêm từng file để chắc chắn.

- [ ] **Step 4: Commit** `test(sources): fixture truyenhh.com đã thay nội dung`

---

