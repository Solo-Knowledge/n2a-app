import { expect, test } from "vitest";
import { type ModeInput, type ModeLine, nextLine, pickLine } from "./modes";

const L = (id: string, o: Partial<ModeLine> = {}): ModeLine => ({ id, ip: `ip-${id}`, state: "ok", freeAt: 0, ...o });
const base = (o: Partial<ModeInput>): ModeInput => ({ mode: "perRequest", lines: [L("A"), L("B"), L("C")], fixed: null, bound: null, last: null, now: 100, ...o });

test("empty list", () => {
  for (const mode of ["fixed", "sequential", "perRequest"] as const) {
    expect(pickLine(base({ mode, lines: [] }))).toEqual({ kind: "none", reason: "empty" });
  }
});

test("fixed", () => {
  const m = { mode: "fixed" as const };
  expect(pickLine(base({ ...m, fixed: "B" }))).toEqual({ kind: "use", id: "B" });
  expect(pickLine(base({ ...m, fixed: "B", lines: [L("A"), L("B", { freeAt: 500 }), L("C")] }))).toEqual({ kind: "wait", until: 500 });
  expect(pickLine(base({ ...m, fixed: "B", lines: [L("A"), L("B", { state: "fault" }), L("C")] }))).toEqual({ kind: "none", reason: "all-fault" });
  expect(pickLine(base({ ...m, fixed: null }))).toEqual({ kind: "none", reason: "not-chosen" });
  expect(pickLine(base({ ...m, fixed: "Z" }))).toEqual({ kind: "none", reason: "not-chosen" });
  expect(pickLine(base({ ...m, fixed: "B", lines: [L("A"), L("B", { state: "unchecked" })] }))).toEqual({ kind: "check" });
  expect(pickLine(base({ ...m, fixed: "A", lines: [L("A")] }))).toEqual({ kind: "use", id: "A" });
});

test("sequential", () => {
  const m = { mode: "sequential" as const };
  expect(pickLine(base({ ...m }))).toEqual({ kind: "use", id: "A" });
  expect(pickLine(base({ ...m, bound: "B" }))).toEqual({ kind: "use", id: "B" });
  expect(pickLine(base({ ...m, bound: "B", lines: [L("A"), L("B", { freeAt: 300 }), L("C")] }))).toEqual({ kind: "wait", until: 300 });
  expect(pickLine(base({ ...m, bound: "B", lines: [L("A"), L("B", { state: "fault" }), L("C")] }))).toEqual({ kind: "use", id: "C" });
  expect(pickLine(base({ ...m, bound: "C", lines: [L("A"), L("B"), L("C", { state: "fault" })] }))).toEqual({ kind: "use", id: "A" });
  const dead = [L("A", { state: "fault" }), L("B", { state: "fault" }), L("C", { state: "fault" })];
  expect(pickLine(base({ ...m, bound: "B", lines: dead }))).toEqual({ kind: "none", reason: "all-fault" });
  expect(pickLine(base({ ...m, lines: [L("A")], bound: "A" }))).toEqual({ kind: "use", id: "A" });
  expect(pickLine(base({ ...m, lines: [L("A", { state: "fault" })], bound: "A" }))).toEqual({ kind: "none", reason: "all-fault" });
});

test("sequential leaves a line that is out by itself (wrong login, failed check) for the next one, even with the same exit IP", () => {
  const lines = [L("A", { state: "fault" }), L("B", { ip: "ip-A" }), L("C")];
  expect(pickLine(base({ mode: "sequential", bound: "A", lines }))).toEqual({ kind: "use", id: "B" });
  expect(nextLine(lines, "A")).toBe("B");
  // An IP that is itself at fault takes every line that goes out through it.
  const blocked = [L("A", { state: "fault" }), L("B", { ip: "ip-A", state: "fault" }), L("C")];
  expect(pickLine(base({ mode: "sequential", bound: "A", lines: blocked }))).toEqual({ kind: "use", id: "C" });
});

test("perRequest cycles, skipping fault and rate-limited lines", () => {
  expect(pickLine(base({ last: null }))).toEqual({ kind: "use", id: "A" });
  expect(pickLine(base({ last: "A" }))).toEqual({ kind: "use", id: "B" });
  expect(pickLine(base({ last: "B" }))).toEqual({ kind: "use", id: "C" });
  expect(pickLine(base({ last: "C" }))).toEqual({ kind: "use", id: "A" });
  expect(pickLine(base({ last: "A", lines: [L("A"), L("B", { state: "fault" }), L("C")] }))).toEqual({ kind: "use", id: "C" });
  expect(pickLine(base({ last: "A", lines: [L("A"), L("B", { freeAt: 900 }), L("C")] }))).toEqual({ kind: "use", id: "C" });
  const limited = [L("A", { freeAt: 700 }), L("B", { freeAt: 400 }), L("C", { freeAt: 900 })];
  expect(pickLine(base({ last: "A", lines: limited }))).toEqual({ kind: "wait", until: 400 });
  const dead = [L("A", { state: "fault" }), L("B", { state: "fault" })];
  expect(pickLine(base({ lines: dead }))).toEqual({ kind: "none", reason: "all-fault" });
  expect(pickLine(base({ lines: [L("A")], last: "A" }))).toEqual({ kind: "use", id: "A" });
  expect(pickLine(base({ last: "gone" }))).toEqual({ kind: "use", id: "A" });
});

test("unchecked lines ask for a check when nothing is usable", () => {
  const lines = [L("A", { state: "fault" }), L("B", { state: "unchecked" })];
  for (const mode of ["sequential", "perRequest"] as const) expect(pickLine(base({ mode, lines }))).toEqual({ kind: "check" });
  expect(pickLine(base({ lines: [L("A", { state: "unchecked" }), L("B")] }))).toEqual({ kind: "use", id: "B" });
});

test("nextLine skips the same exit IP and non-ok lines", () => {
  const lines = [L("A"), L("B", { ip: "ip-A" }), L("C", { state: "fault" }), L("D")];
  expect(nextLine(lines, "A")).toBe("D");
  expect(nextLine(lines, "D")).toBe("A");
  expect(nextLine(lines, null)).toBe("A");
  expect(nextLine([L("A"), L("B", { ip: "ip-A" })], "A")).toBeNull();
  expect(nextLine([L("A")], "A")).toBeNull();
  expect(nextLine([], null)).toBeNull();
});

test("perRequest takes a line that just gave no answer after the others", () => {
  const s = { shaky: true };
  expect(pickLine(base({ last: "A", lines: [L("A"), L("B", s), L("C")] }))).toEqual({ kind: "use", id: "C" });
  expect(pickLine(base({ last: "C", lines: [L("A"), L("B", s), L("C")] }))).toEqual({ kind: "use", id: "A" });
  // the good ones wait for their limit: a second or less is waited for, longer is not
  expect(pickLine(base({ lines: [L("A", { freeAt: 300 }), L("B", s)] }))).toEqual({ kind: "wait", until: 300 });
  expect(pickLine(base({ lines: [L("A", { freeAt: 5000 }), L("B", s)] }))).toEqual({ kind: "use", id: "B" });
  // all of them: in a circle, as ever
  expect(pickLine(base({ last: "A", lines: [L("A", s), L("B", s)] }))).toEqual({ kind: "use", id: "B" });
});
