import { mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ProxyStore } from "./store";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "n2a-proxy-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("ProxyStore", () => {
  it("a missing file is an empty list", () => {
    expect(new ProxyStore(dir).read()).toEqual({ lines: [], bad: [] });
  });

  it("add keeps existing text, appends, counts duplicates and bad lines", async () => {
    const s = new ProxyStore(dir);
    writeFileSync(s.file, "# mine\n1.1.1.1:80\nbroken line");
    const r = await s.add("1.1.1.1:80\n2.2.2.2:81\nxin chào\n2.2.2.2:81");
    expect(r.added).toBe(1);
    expect(r.duplicate).toBe(2);
    expect(r.bad.map((b) => b.lineNo)).toEqual([3]);
    expect(readFileSync(s.file, "utf8")).toBe("# mine\n1.1.1.1:80\nbroken line\n2.2.2.2:81\n");
    expect(s.read().lines.map((l) => l.host)).toEqual(["1.1.1.1", "2.2.2.2"]);
  });

  it("add stops at the limit", async () => {
    const s = new ProxyStore(dir);
    writeFileSync(s.file, Array.from({ length: 499 }, (_, i) => `10.0.${i >> 8}.${i & 255}:80`).join("\n"));
    const r = await s.add("9.9.9.1:80\n9.9.9.2:80");
    expect(r.added).toBe(1);
    expect(r.bad).toEqual([{ lineNo: 2, shown: "9.9.9.2:80", why: "Quá 500 proxy" }]);
  });

  it("remove keeps comments, bad lines and order", async () => {
    const s = new ProxyStore(dir);
    writeFileSync(s.file, "# a\r\n1.1.1.1:80\r\nbad\r\n2.2.2.2:81\r\n3.3.3.3:82");
    await s.remove(["http://2.2.2.2:81"]);
    expect(readFileSync(s.file, "utf8")).toBe("# a\r\n1.1.1.1:80\r\nbad\r\n3.3.3.3:82");
  });

  it.skipIf(process.platform === "win32")("file is 0600", async () => {
    const s = new ProxyStore(dir);
    await s.add("1.1.1.1:80");
    expect(statSync(s.file).mode & 0o777).toBe(0o600);
    await s.remove([]);
    expect(statSync(s.file).mode & 0o777).toBe(0o600);
  });

  describe("watch", () => {
    const until = async (f: () => boolean) => {
      for (let i = 0; i < 60 && !f(); i++) await new Promise((r) => setTimeout(r, 50));
    };
    it("reports edits, rename replacement, delete and creation, once per real change", async () => {
      const s = new ProxyStore(dir);
      let n = 0;
      const stop = s.watch(() => n++);
      try {
        writeFileSync(s.file, "1.1.1.1:80\n"); // created
        await until(() => n === 1);
        expect(n).toBe(1);
        writeFileSync(s.file, "1.1.1.1:80\n2.2.2.2:80\n"); // edited
        await until(() => n === 2);
        expect(n).toBe(2);
        writeFileSync(join(dir, "other.tmp"), "3.3.3.3:80\n");
        renameSync(join(dir, "other.tmp"), s.file); // replaced
        await until(() => n === 3);
        expect(n).toBe(3);
        writeFileSync(s.file, "3.3.3.3:80\n"); // same content: no report
        await new Promise((r) => setTimeout(r, 500));
        expect(n).toBe(3);
        rmSync(s.file); // deleted
        await until(() => n === 4);
        expect(n).toBe(4);
      } finally {
        stop();
      }
    });
    it("stops after unsubscribe", async () => {
      const s = new ProxyStore(dir);
      let n = 0;
      s.watch(() => n++)();
      writeFileSync(s.file, "1.1.1.1:80\n");
      await new Promise((r) => setTimeout(r, 500));
      expect(n).toBe(0);
    });
  });
});
