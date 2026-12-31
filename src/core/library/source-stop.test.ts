import { expect, test } from "vitest";
import { SourceBusy, SourceLayoutChanged, SourceLimited, SourceNoExit, SourceNotFound, SourceRefused, SourceTransient } from "../sources/errors";
import { sourceStopOf } from "./source-stop";

test("sourceStopOf sorts errors into the kinds that stop a source", () => {
  expect(sourceStopOf(new SourceLimited("Fake", 1234))).toMatchObject({ kind: "limited", retryAt: 1234, status: 429 });
  expect(sourceStopOf(new SourceLimited("Fake", null))).toMatchObject({ kind: "limited", retryAt: null });
  expect(sourceStopOf(new SourceTransient("Fake", "HTTP 503", 503))).toMatchObject({ kind: "broken", retryAt: null, status: 503 });
  expect(sourceStopOf(new SourceTransient("Fake", "mạng"))).toMatchObject({ kind: "network", status: null });
  expect(sourceStopOf(new SourceRefused("Fake", "403"))).toMatchObject({ kind: "refused", retryAt: null });
  expect(sourceStopOf(new SourceLayoutChanged("Fake"))).toMatchObject({ kind: "layout", retryAt: null });
  expect(sourceStopOf(new SourceNoExit("Fake", "dead", 1234))).toMatchObject({ kind: "proxy", retryAt: 1234, status: null });
  expect(sourceStopOf(new SourceNoExit("Fake", "empty"))).toMatchObject({ kind: "proxy", retryAt: null });
  const e = new SourceTransient("Fake", "mạng");
  expect(sourceStopOf(e)!.message).toBe(e.message);
});

test("sourceStopOf gives null for errors that do not stop a source", () => {
  expect(sourceStopOf(new SourceNotFound("Fake", "404"))).toBeNull();
  expect(sourceStopOf(new SourceBusy("Fake", 1234))).toBeNull();
  expect(sourceStopOf(new Error("EPERM"))).toBeNull();
  expect(sourceStopOf("x")).toBeNull();
});
