import { describe, expect, it } from "vitest";
import type { QueueEvent } from "../core/library/index";
import { queueNotification, sourceCheckNotification, sourceStopNotification, workerNotification } from "./queue-notify";

const labelOf = (p: string) => (p === "c-abc123" ? "Gateway nhà" : p);
const stopped = (o: Partial<Extract<QueueEvent, { event: "stopped" }>> = {}): QueueEvent => ({
  event: "stopped", done: 3, failed: 1, jobs: 1, paused: false, pauseReason: null, edgeBlocked: false, interrupted: false, lostLock: false, ...o,
});
const hidden = { windowHidden: true, labelOf };

describe("queueNotification", () => {
  it("cửa sổ đang hiện thì không bao giờ báo", () => {
    for (const e of [stopped(), { event: "queue-paused", reason: "c-abc123" } as QueueEvent])
      expect(queueNotification(e, { windowHidden: false, labelOf })).toBeNull();
  });
  it("queue-paused vì dịch vụ bị chặn", () => {
    const n = queueNotification({ event: "queue-paused", reason: "c-abc123" }, hidden)!;
    expect(n.title).toBe("n2a: hàng chờ đã dừng");
    expect(n.body).toContain("Gateway nhà");
    expect(queueNotification({ event: "queue-paused", reason: "tay" }, hidden)).toBeNull();
  });
  it("stopped: kể số chương xong và lỗi", () => {
    const n = queueNotification(stopped(), hidden)!;
    expect(n.title).toBe("n2a: hàng chờ đã xong");
    expect(n.body).toContain("3 chương");
    expect(n.body).toContain("1 chương lỗi");
    expect(queueNotification(stopped({ failed: 0 }), hidden)!.body).not.toContain("lỗi");
  });
  it("stopped không báo khi không làm gì, tạm dừng, bị ngắt hay mất khoá", () => {
    expect(queueNotification(stopped({ done: 0, failed: 0 }), hidden)).toBeNull();
    for (const o of [{ paused: true }, { interrupted: true }, { lostLock: true }]) expect(queueNotification(stopped(o), hidden)).toBeNull();
  });
  it("video-done và video-failed", () => {
    expect(queueNotification({ event: "video-done", jobId: 4, file: "Chương 00001–00020.mp4" }, hidden)?.body).toBe("Đã tạo video Chương 00001–00020.mp4");
    expect(queueNotification({ event: "video-failed", jobId: 4, error: "hết chỗ trống" }, hidden)?.body).toBe("Tạo video lỗi: hết chỗ trống");
    expect(queueNotification({ event: "video-done", jobId: 4, file: "a.mp4" }, { windowHidden: false, labelOf })).toBeNull();
    expect(queueNotification({ event: "video-progress", jobId: 4, doneMs: 1, totalMs: 2 }, hidden)).toBeNull();
  });
  it("sự kiện khác không báo", () => {
    expect(queueNotification({ event: "progress", jobId: 1, chapterId: 1, done: 1, total: 2 }, hidden)).toBeNull();
    expect(queueNotification({ event: "chapter-done", jobId: 1, chapterId: 1, file: "a", durationS: 1 }, hidden)).toBeNull();
  });
});

describe("workerNotification", () => {
  it("chỉ báo khi cửa sổ ẩn và hàng chờ đã tự dừng vì lỗi lặp", () => {
    const e = { message: "boom", failures: 3, paused: true };
    expect(workerNotification(e, { windowHidden: false })).toBeNull();
    expect(workerNotification({ ...e, paused: false }, { windowHidden: true })).toBeNull();
    const n = workerNotification(e, { windowHidden: true })!;
    expect(n.title).toBe("n2a: hàng chờ đã dừng");
    expect(n.body).toContain("boom");
  });
});

describe("sourceCheckNotification", () => {
  const one = [{ name: "Truyện A", added: 2, unlocked: 1 }];
  it("cửa sổ đang hiện hoặc không có gì mới thì không báo", () => {
    expect(sourceCheckNotification(one, { windowHidden: false })).toBeNull();
    expect(sourceCheckNotification([{ name: "A", added: 0, unlocked: 0 }], { windowHidden: true })).toBeNull();
    expect(sourceCheckNotification([], { windowHidden: true })).toBeNull();
  });
  it("một truyện: tên và số chương mới (thêm + mở khoá)", () => {
    expect(sourceCheckNotification(one, { windowHidden: true })?.body).toBe("Truyện A: +3 chương mới");
  });
  it("nhiều truyện: chỉ đếm truyện có chương mới", () => {
    const n = sourceCheckNotification([...one, { name: "B", added: 1, unlocked: 0 }, { name: "C", added: 0, unlocked: 0 }], { windowHidden: true });
    expect(n?.body).toBe("2 truyện có chương mới");
  });
});

describe("sourceStopNotification", () => {
  const stop = { name: "truyenhh.com", kind: "limited" as const, message: "truyenhh.com đang giới hạn lượt tải (HTTP 429).", suggestion: "Đề xuất: 16 lượt/phút cho mỗi IP (đang để trống). IP nhà bị chặn lúc 10:36 sau 20 lượt." };
  it("429, 403 và proxy khi cửa sổ ẩn: tiêu đề nêu nguồn, nội dung là đề xuất", () => {
    for (const kind of ["limited", "refused", "proxy"] as const) {
      expect(sourceStopNotification({ ...stop, kind }, { windowHidden: true })).toEqual({ title: "Đã dừng tải từ truyenhh.com", body: stop.suggestion });
    }
  });
  it("không có đề xuất thì nội dung là lý do dừng", () => {
    expect(sourceStopNotification({ ...stop, suggestion: "" }, { windowHidden: true })?.body).toBe(stop.message);
  });
  it("cửa sổ đang hiện, hoặc dừng vì mạng, 5xx hay đổi giao diện: không báo", () => {
    expect(sourceStopNotification(stop, { windowHidden: false })).toBeNull();
    for (const kind of ["network", "broken", "layout"] as const) expect(sourceStopNotification({ ...stop, kind }, { windowHidden: true })).toBeNull();
  });
});
