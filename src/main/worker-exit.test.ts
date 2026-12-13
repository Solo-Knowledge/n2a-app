import { expect, test } from "vitest";
import { Busy } from "../core/library/index";
import { classifyWorkerError } from "./worker-exit";

test("a lock held by another process is a handover, any other error counts as a failure", () => {
  expect(classifyWorkerError(new Busy("Worker khác đang chạy (cli, pid 1, từ 10:00)."))).toBe("busy");
  expect(classifyWorkerError(new Error("boom"))).toBe("error");
  expect(classifyWorkerError("text")).toBe("error");
});
