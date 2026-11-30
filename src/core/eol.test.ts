import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

// Guards .gitattributes: files under fixtures/ must reach every runner byte for byte (BOM + CRLF).
test("fixture keeps BOM and CRLF byte-exact", () => {
  const bytes = readFileSync(fileURLToPath(new URL("./fixtures/crlf.txt", import.meta.url)));
  expect(bytes).toEqual(Buffer.from("﻿Dòng một\r\nDòng hai\r\n", "utf8"));
});
