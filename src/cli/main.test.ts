import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { run } from "./main";

const pkgVersion: string = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version;
const FIRST_LINE = "n2a — chuyển tiểu thuyết tiếng Việt thành sách nói";

function call(argv: string[]) {
  let out = "";
  let err = "";
  const code = run(argv, { out: (s) => (out += s), err: (s) => (err += s) });
  return { code, out, err };
}

test("--version prints the package.json version", () => {
  expect(call(["--version"])).toEqual({ code: 0, out: `${pkgVersion}\n`, err: "" });
  expect(call(["-v"]).out).toBe(`${pkgVersion}\n`);
});

test("--help and no arguments print Vietnamese help", () => {
  for (const argv of [[], ["--help"], ["-h"]]) {
    const r = call(argv);
    expect(r.code).toBe(0);
    expect(r.out.startsWith(FIRST_LINE)).toBe(true);
  }
});

test("unknown argument exits 2 with a Vietnamese error on stderr", () => {
  const r = call(["--bogus"]);
  expect(r.code).toBe(2);
  expect(r.out).toBe("");
  expect(r.err).toContain("Tham số không hợp lệ");
  expect(r.err).toContain('n2a --help');
});
