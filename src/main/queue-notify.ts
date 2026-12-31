// When to tell the user something while the window is hidden (spec dot4 D4). Free of Electron so it can be tested.
import type { QueueEvent } from "../core/library/index";
import type { StopKind } from "../core/library/source-stop";

export type Notice = { title: string; body: string };

/** A system notification for a queue event, or null. Only when the window is hidden or minimized. */
export function queueNotification(e: QueueEvent, o: { windowHidden: boolean; labelOf: (provider: string) => string }): Notice | null {
  if (!o.windowHidden) return null;
  if (e.event === "queue-paused") {
    if (e.reason === "tay") return null;
    return { title: "n2a: hàng chờ đã dừng", body: `Dịch vụ ${o.labelOf(e.reason)} có vẻ đang chặn hoặc lỗi. Mở n2a để xem và chạy tiếp.` };
  }
  if (e.event === "stopped") {
    // After queue-paused (it already told), and while the app is quitting, there is nothing new to say.
    if (e.paused || e.interrupted || e.lostLock || e.done + e.failed === 0) return null;
    const parts = [`${e.done} chương đã xong`];
    if (e.failed > 0) parts.push(`${e.failed} chương lỗi`);
    return { title: "n2a: hàng chờ đã xong", body: `${parts.join(", ")}.` };
  }
  if (e.event === "video-done") return { title: "n2a: video đã xong", body: `Đã tạo video ${e.file}` };
  if (e.event === "video-failed") return { title: "n2a: video lỗi", body: `Tạo video lỗi: ${e.error}` };
  return null;
}

/** The background process failed again and again and the queue stopped itself (event `worker-error` with `paused`). */
export function workerNotification(e: { message: string; paused: boolean }, o: { windowHidden: boolean }): Notice | null {
  if (!o.windowHidden || !e.paused) return null;
  return { title: "n2a: hàng chờ đã dừng", body: `Tiến trình nền lỗi nhiều lần: ${e.message}` };
}

/** Chapters found by automatic checks while the window was hidden (gathered by `index.ts` over 60 seconds). */
export function sourceCheckNotification(batch: { name: string; added: number; unlocked: number }[], o: { windowHidden: boolean }): Notice | null {
  if (!o.windowHidden) return null;
  const found = batch.filter((b) => b.added + b.unlocked > 0);
  if (found.length === 0) return null;
  if (found.length === 1) return { title: "n2a: có chương mới", body: `${found[0]!.name}: +${found[0]!.added + found[0]!.unlocked} chương mới` };
  return { title: "n2a: có chương mới", body: `${found.length} truyện có chương mới` };
}

/**
 * A source stopped because of a blocked IP (429, 403) or no proxy left: the user must decide (spec proxy-nguon-truyen,
 * "Hai mức thông báo"). `suggestion` = the suggestion as text, "" when there is none. Network, 5xx and layout stops
 * are only shown in the app. The controller calls this once per stop of a source, however many stories it has.
 */
export function sourceStopNotification(e: { name: string; kind: StopKind; message: string; suggestion: string }, o: { windowHidden: boolean }): Notice | null {
  if (!o.windowHidden || (e.kind !== "limited" && e.kind !== "refused" && e.kind !== "proxy")) return null;
  return { title: `Đã dừng tải từ ${e.name}`, body: e.suggestion || e.message };
}
