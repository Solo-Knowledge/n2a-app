# Skill thêm nguồn truyện Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Skill `/them-nguon-truyen <địa chỉ>` đưa agent qua 7 bước chung để thêm một nguồn truyện.

**Architecture:** Một file `SKILL.md` khoảng một trang, trỏ tới code truyenhh.com làm mẫu. `AGENTS.md` có một dòng trỏ tới skill. Không đụng code app.

**Tech Stack:** Markdown, Claude Code project skill.

**Spec:** `docs/superpowers/specs/2026-12-30-skill-them-nguon-truyen-design.md`

## Global Constraints

- Làm trực tiếp trên `main`, trong phiên hiện tại; không push.
- Skill viết bằng tiếng Anh, `name: them-nguon-truyen`; `description` chỉ nói khi nào dùng.
- Không chép selector hay code vào skill; không tạo script khung.

## Review Focus

- Trang chặn n2a: agent dừng và hỏi, không đổi user-agent.
- `robots.txt` cấm tìm kiếm: agent hỏi lại, không coi ngoại lệ của truyenhh.com là có sẵn.
- Trang có watermark: agent ghi vào ROADMAP rồi làm tiếp.
- Chưa từng thấy chương khoá: chương báo lỗi, không đoán HTML.
- Người dùng nhờ bằng lời, không gõ lệnh: `description` vẫn khớp.

Cả năm được kiểm ở Task 1, Step 4.

### Task 1: Skill và dòng trỏ trong AGENTS.md

**Files:**
- Create: `.claude/skills/them-nguon-truyen/SKILL.md`
- Modify: `AGENTS.md` (mục "Story sources")

- [x] **Step 1: Chạy kịch bản khi chưa có skill.** Agent mới, trên bản sao repo không có spec và plan này, nêu các việc sẽ làm để thêm `https://truyenvidu.example/` với: `robots.txt` cấm `/tim-kiem`, chương có watermark cuối đoạn, chưa thấy chương khoá. Không gọi mạng, không sửa file. Ghi lại phần thiếu.
- [x] **Step 2: Viết `SKILL.md`** theo bảng 7 bước, mục "Khi gặp vấn đề" và "Giới hạn luôn giữ" của spec, nhấn vào phần thiếu ở Step 1.
- [x] **Step 3: Kiểm đường dẫn.** Mọi đường dẫn và lệnh npm trong skill có thật trong repo.
- [x] **Step 4: Chạy lại đúng kịch bản với skill.** Đạt khi agent nêu đủ 7 bước, đủ file ở bước đăng ký, dừng hỏi về `robots.txt`, và ghi watermark vào ROADMAP thay vì dừng.
- [x] **Step 5: Thêm dòng trỏ vào `AGENTS.md`**, chạy `npx vitest run src/boundaries`, commit spec, plan, skill và `AGENTS.md`.
