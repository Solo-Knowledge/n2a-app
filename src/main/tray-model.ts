// What the tray shows (spec 3c, 3.3), free of Electron so it can be tested: the tooltip text and the menu.
import type { QueueEvent } from "../core/library/index";

export type TrayAction = "open" | "toggle-queue" | "toggle-play" | "quit";
export type TrayItem = { id: TrayAction; label: string } | { id: "separator" };

/** Follows the worker's events to say what it is doing right now. */
export class Activity {
  private title: string | null = null;
  private progress: { done: number; total: number } | null = null;

  apply(e: QueueEvent): void {
    switch (e.event) {
      case "chapter-started":
        this.title = e.title;
        this.progress = null;
        break;
      case "progress":
        this.progress = { done: e.done, total: e.total };
        break;
      case "chapter-done":
      case "chapter-failed":
      case "job-done":
      case "queue-paused":
      case "stopped":
        this.title = null;
        this.progress = null;
        break;
    }
  }

  tooltip(paused: boolean): string {
    if (paused) return "n2a · Hàng chờ đang tạm dừng";
    if (!this.title) return "n2a";
    const part = this.progress ? ` · đoạn ${this.progress.done}/${this.progress.total}` : "";
    return `n2a · ${this.title}${part}`;
  }
}

export function trayMenu(paused: boolean): TrayItem[] {
  return [
    { id: "open", label: "Mở n2a" },
    { id: "separator" },
    { id: "toggle-queue", label: paused ? "Tiếp tục hàng chờ" : "Tạm dừng hàng chờ" },
    { id: "toggle-play", label: "Phát / Dừng" },
    { id: "separator" },
    { id: "quit", label: "Thoát" },
  ];
}
