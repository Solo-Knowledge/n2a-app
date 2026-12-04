# Thay đổi workflow cho đợt 3 (CB-06, CB-07) - việc làm tay

Bot không sửa được `.github/workflows/`. Người có quyền ghi workflow làm các mục A-C dưới đây, mỗi mục một commit. Làm xong thì đổi dòng "Trạng thái" bên dưới thành `đã áp dụng`: test canh `src/boundaries/workflows.test.ts` chỉ chạy khi dòng đó đúng, để nhánh không đỏ trước khi workflow được sửa.

Trạng thái: chưa áp dụng

## A. `.github/workflows/ci.yml` (CB-06, E2E-03)

- `on:` thêm trước `pull_request`, để CI chạy lại trên `main`:

  ```yaml
  push:
    branches: [main]
    paths-ignore: ["docs/**", "**/*.md", ".gitignore", ".gitattributes", ".github/workflows/claude-code.yml", ".github/workflows/network.yml"]
  ```

- Dưới `concurrency:` thêm quyền tối thiểu:

  ```yaml
  permissions:
    contents: read
  ```

- Job `check`: thêm `timeout-minutes: 30` (cùng cấp `runs-on`).
- Job `e2e-app` (khối trong `docs/ci-e2e-app.md`): thêm `timeout-minutes: 20` và một bước sau bước `test:e2e:app`:

  ```yaml
        - run: xvfb-run -a npm run test:e2e:flows
  ```

- Hai bước "Build Windows package" / "Upload" đã có điều kiện `push` + `main`: không sửa.

## B. `.github/workflows/installer.yml` (CB-06)

Chép khối YAML trong `docs/ci-installer.md` (đã có `permissions` và `timeout-minutes: 45`). Merge xong thì thêm job vào các check bắt buộc (roadmap 5.8). Nếu chưa muốn bật, bỏ mục này và README giữ câu "workflow `Installer` chưa bật" (test canh chấp nhận cả hai cách).

## C. `.github/workflows/claude-code.yml` (CB-07, repo private: mức thấp)

- `if` của `claude-exec`: kết hợp bằng `&&` với điều kiện `@claude` đang có:

  ```
  ((github.event_name == 'issue_comment' && contains(fromJSON('["OWNER","MEMBER","COLLABORATOR"]'), github.event.comment.author_association)) ||
   (github.event_name == 'issues' && contains(fromJSON('["OWNER","MEMBER","COLLABORATOR"]'), github.event.issue.author_association)))
  ```

- `claude-exec`: thêm `timeout-minutes: 60`.
- Ghim plugin: xem tài liệu `anthropics/claude-code-action` về `plugin_marketplaces` có nhận ref hoặc commit không (chưa kiểm được; Context7 cần xác thực lúc làm). Nếu có, ghim SHA đã duyệt của `obra/superpowers`; nếu không, ghi vào mục "Bảo mật `claude-code.yml`" của `docs/ci-installer.md` rằng plugin chưa ghim và rủi ro được chấp nhận vì repo private.
- Nếu repo chuyển public, nâng CB-07 lên mức Cao (PAT ghi và OAuth cùng job với plugin chưa ghim) và bắt buộc làm hết ba mục trên.
