import { expect, it } from "vitest";
import { createSerial } from "./update-serial";

it("chạy lần sau chỉ khi lần trước đã xong, kể cả khi lần trước lỗi", async () => {
  const serial = createSerial();
  const order: string[] = [];
  let fail!: (e: Error) => void;
  const first = serial(() => new Promise<void>((_, rej) => { fail = (e) => { order.push("end1"); rej(e); }; order.push("start1"); })).catch(() => {});
  await Promise.resolve();
  const second = serial(async () => { order.push("start2"); });
  await new Promise((r) => setTimeout(r, 10));
  expect(order).toEqual(["start1"]);
  fail(new Error("cancel"));
  await Promise.all([first, second]);
  expect(order).toEqual(["start1", "end1", "start2"]);
});
