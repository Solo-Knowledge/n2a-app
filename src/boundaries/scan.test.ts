import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { extractSpecifiers, findViolations } from "./scan";

const srcRoot = resolve("/virtual/src");

function check(file: string, source: string) {
  return findViolations(srcRoot, [{ absPath: join(srcRoot, ...file.split("/")), source }]);
}

describe("extractSpecifiers", () => {
  test("finds every import form", () => {
    const source = [
      `import a from "pkg-a";`,
      `import "pkg-b";`,
      `export { c } from "pkg-c";`,
      `const d = await import("pkg-d");`,
      `const e = require("pkg-e");`,
      `import {\n  f1,\n  f2\n} from 'pkg-f';`,
      `import type { G } from "pkg-g";`,
      `export * from "../main/x";`,
    ].join("\n");
    expect(extractSpecifiers(source).sort()).toEqual(
      ["../main/x", "pkg-a", "pkg-b", "pkg-c", "pkg-d", "pkg-e", "pkg-f", "pkg-g"].sort(),
    );
  });

  test("comments with quotes or semicolons inside an import list do not hide it", () => {
    const source = [
      `import {\n  a, // it's here; really\n  /* "b" */ b,\n} from "pkg-a";`,
      "const c = await import(`pkg-c`);",
      `const url = "http://example.com"; import "pkg-d";`,
    ].join("\n");
    expect(extractSpecifiers(source).sort()).toEqual(["pkg-a", "pkg-c", "pkg-d"]);
  });
});

describe("findViolations", () => {
  test("core may not import electron or its subpaths", () => {
    expect(check("core/a.ts", `import "electron";`)).toHaveLength(1);
    expect(check("core/a.ts", `import { app } from "electron/main";`)).toHaveLength(1);
  });

  test("core may not import main/preload/renderer/cli", () => {
    expect(check("core/a.ts", `import x from "../main/x";`)).toEqual([
      { file: "core/a.ts", specifier: "../main/x", reason: "core/ không được import main/" },
    ]);
    expect(check("core/a.ts", `import x from "../core/../main/x";`)).toHaveLength(1);
    expect(check("core/a.ts", `import x from "../preload";`)).toHaveLength(1);
    expect(check("core/sub/a.ts", `import x from "../../renderer/App";`)).toHaveLength(1);
    expect(check("core/a.ts", `import x from "../cli/main";`)).toHaveLength(1);
  });

  test("look-alike directories are not flagged", () => {
    expect(check("core/a.ts", `import x from "../mainx/y";`)).toEqual([]);
    expect(check("core/a.ts", `import x from "./main/x";`)).toEqual([]);
  });

  test("cli may not import electron or app dirs, but may import core", () => {
    expect(check("cli/a.ts", `import "electron";`)).toHaveLength(1);
    expect(check("cli/a.ts", `import x from "../renderer/x";`)).toHaveLength(1);
    expect(check("cli/a.ts", `import x from "../core/x";`)).toEqual([]);
  });

  test("main may import electron", () => {
    expect(check("main/a.ts", `import { app } from "electron";`)).toEqual([]);
  });

  test("edge-tts libraries only inside core/providers/edge.ts", () => {
    expect(check("core/text.ts", `import t from "msedge-tts";`)).toHaveLength(1);
    expect(check("core/providers/edge.ts", `import t from "msedge-tts";`)).toEqual([]);
    expect(check("cli/a.ts", `import t from "@andresaya/edge-tts/sub";`)).toHaveLength(1);
  });

  test("lower core modules may not import core/library", () => {
    expect(check("core/pipeline.ts", `import { x } from "./library/library";`)).toHaveLength(1);
    expect(check("core/text/loader.ts", `import { x } from "../library";`)).toHaveLength(1);
    expect(check("core/library/library.ts", `import { x } from "../pipeline";`)).toHaveLength(0);
    expect(check("cli/main.ts", `import { x } from "../core/library";`)).toHaveLength(0);
  });

  test("core/providers may not import core/ai (core/ai wraps the providers, never the other way)", () => {
    expect(check("core/providers/index.ts", `import { x } from "../ai/index";`)).toHaveLength(1);
    expect(check("core/providers/config.ts", `import type { X } from "../ai";`)).toHaveLength(1);
    expect(check("core/ai/index.ts", `import { x } from "../providers/index";`)).toHaveLength(0);
  });

  test("the SQLite package only inside core/library/store.ts", () => {
    expect(check("core/library/store.ts", `import { DatabaseSync } from "node:sqlite";`)).toHaveLength(0);
    expect(check("core/library/library.ts", `import { DatabaseSync } from "node:sqlite";`)).toHaveLength(1);
    expect(check("core/pipeline.ts", `import Database from "better-sqlite3";`)).toHaveLength(1);
    expect(check("cli/main.ts", `import initSqlJs from "sql.js";`)).toHaveLength(1);
  });

  test("reported paths use forward slashes", () => {
    const v = check("core/sub/a.ts", `import "electron";`);
    expect(v[0]?.file).toBe("core/sub/a.ts");
  });
});
