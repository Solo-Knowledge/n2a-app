// proxies.txt: reads and edits the list while keeping the user's comments, bad lines and order.
import { mkdirSync, readFileSync, watch } from "node:fs";
import { rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type BadLine, MAX_PROXIES, type ProxyLine, maskLine, parseProxies } from "./parse";

const NAME = "proxies.txt";

function readText(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

export class ProxyStore {
  readonly file: string;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private readonly dir: string) {
    this.file = join(dir, NAME);
  }

  read(): { lines: ProxyLine[]; bad: BadLine[] } {
    const { lines, bad } = parseProxies(readText(this.file) ?? "");
    return { lines, bad };
  }

  /** Appends the valid new lines as written; the rest of the file is untouched. */
  add(text: string): Promise<{ added: number; duplicate: number; bad: BadLine[] }> {
    return this.queue(async () => {
      const old = readText(this.file) ?? "";
      const known = parseProxies(old).lines;
      const have = new Set(known.map((l) => l.id));
      const parsed = parseProxies(text);
      const rawLines = text.replace(/^﻿/, "").split(/\r?\n/);
      const bad = [...parsed.bad];
      const append: string[] = [];
      let duplicate = parsed.duplicate;
      let room = MAX_PROXIES - have.size;
      for (const l of parsed.lines) {
        const raw = rawLines[l.lineNo - 1]!.trim();
        if (have.has(l.id)) duplicate++;
        else if (room <= 0) bad.push({ lineNo: l.lineNo, shown: maskLine(raw), why: `Quá ${MAX_PROXIES} proxy` });
        else {
          room--;
          append.push(raw);
        }
      }
      bad.sort((a, b) => a.lineNo - b.lineNo);
      if (append.length > 0) {
        const sep = old === "" || /\n$/.test(old) ? "" : "\n";
        await this.write(`${old}${sep}${append.join("\n")}\n`);
      }
      return { added: append.length, duplicate, bad };
    });
  }

  /** Drops every line whose id is listed. */
  remove(ids: string[]): Promise<void> {
    return this.queue(async () => {
      const old = readText(this.file);
      if (old === null) return;
      const drop = new Set(ids);
      const kept = old.split(/(?<=\n)/).filter((l) => {
        const p = parseProxies(l).lines[0];
        return !(p && drop.has(p.id));
      });
      await this.write(kept.join(""));
    });
  }

  /** Calls `onChange` after the file really changed (edit, replace, delete, create). Returns the stop function. */
  watch(onChange: () => void): () => void {
    mkdirSync(this.dir, { recursive: true });
    let last = readText(this.file);
    let timer: NodeJS.Timeout | undefined;
    const w = watch(this.dir, (_event, name) => {
      if (name && name !== NAME) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        let now: string | null;
        try {
          now = readText(this.file);
        } catch {
          return;
        }
        if (now === last) return;
        last = now;
        onChange();
      }, 200);
    });
    w.on("error", () => {});
    return () => {
      clearTimeout(timer);
      w.close();
    };
  }

  private queue<T>(f: () => Promise<T>): Promise<T> {
    const r = this.chain.then(f, f);
    this.chain = r.catch(() => {});
    return r;
  }

  private async write(text: string): Promise<void> {
    mkdirSync(this.dir, { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    try {
      await writeFile(tmp, text, { mode: 0o600 });
      await rename(tmp, this.file);
    } catch (e) {
      await rm(tmp, { force: true });
      throw e;
    }
  }
}
