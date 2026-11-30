import { expect, test } from "vitest";
import { Activity, trayMenu } from "./tray-model";

test("tooltip follows the worker", () => {
  const a = new Activity();
  expect(a.tooltip(false)).toBe("n2a");
  a.apply({ event: "chapter-started", jobId: 1, chapterId: 2, title: "Chương 13" });
  expect(a.tooltip(false)).toBe("n2a · Chương 13");
  a.apply({ event: "progress", jobId: 1, chapterId: 2, done: 7, total: 18 });
  expect(a.tooltip(false)).toBe("n2a · Chương 13 · đoạn 7/18");
  expect(a.tooltip(true)).toBe("n2a · Hàng chờ đang tạm dừng");
  a.apply({ event: "chapter-done", jobId: 1, chapterId: 2, file: "x.mp4", durationS: 1 });
  expect(a.tooltip(false)).toBe("n2a");
});

test("menu has the four actions, queue label follows the pause state", () => {
  const ids = (p: boolean) => trayMenu(p).flatMap((i) => (i.id === "separator" ? [] : [i.id]));
  expect(ids(false)).toEqual(["open", "toggle-queue", "toggle-play", "quit"]);
  expect(trayMenu(false).find((i) => i.id === "toggle-queue")).toMatchObject({ label: "Tạm dừng hàng chờ" });
  expect(trayMenu(true).find((i) => i.id === "toggle-queue")).toMatchObject({ label: "Tiếp tục hàng chờ" });
});
