import { readFile } from "node:fs/promises";

/** Error caused by the input file. Message is Vietnamese; the CLI exits with 2. */
export class InputError extends Error {
  override name = "InputError";
}

/** Reads a UTF-8 text file strictly (bad bytes are an error) and drops a leading BOM. */
export async function loadText(path: string, label: string = path): Promise<string> {
  let raw: Uint8Array;
  try {
    raw = await readFile(path);
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    if (err.code === "ENOENT") throw new InputError(`Không tìm thấy file: ${label}`);
    throw new InputError(`Không đọc được file ${label}: ${err.message}`);
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw);
  } catch {
    throw new InputError(`File không phải UTF-8: ${label}`);
  }
  return text.startsWith("﻿") ? text.slice(1) : text;
}
