// The one form in which chapter text is stored and compared.
/** Drops a BOM and turns `\r\n` into `\n`; nothing else is touched (spec 3.5). */
export function normalizeStoredText(text: string): string {
  return (text.startsWith("﻿") ? text.slice(1) : text).replace(/\r\n/g, "\n");
}
