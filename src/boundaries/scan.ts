// Import scanner for the module-boundary test (spec phase 0, §3.3).
// Regex-based. Comments are stripped first so a quote or `;` inside one cannot hide an import.
import { readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

export type Violation = { file: string; specifier: string; reason: string };

export const EDGE_TTS_PACKAGES = [
  "edge-tts",
  "msedge-tts",
  "edge-tts-universal",
  "@andresaya/edge-tts",
  "@twn39/edgetts-js",
];

const EDGE_PROVIDER_FILE = "core/providers/edge.ts";

// Phase 2: the library sits on top of the pipeline, never below it; only its store talks to SQLite.
const LIBRARY_DIR = "core/library";
const STORE_FILE = "core/library/store.ts";
const PROVIDERS_DIR = "core/providers";
const AI_DIR = "core/ai";
const SOURCES_DIR = "core/sources";
export const SQLITE_PACKAGES = ["node:sqlite", "sqlite", "sqlite3", "better-sqlite3", "sql.js", "@sqlite.org/sqlite-wasm"];

type Rule = { from: string; forbiddenDirs: string[]; forbiddenPackages: string[] };

const RULES: Rule[] = [
  { from: "core", forbiddenDirs: ["main", "preload", "renderer"], forbiddenPackages: ["electron"] },
];

const PATTERNS = [
  /\bimport\s+(?:type\s+)?[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g, // import x from '…' (multi-line ok)
  /\bimport\s*['"]([^'"]+)['"]/g, // import '…'
  /\bexport\s+[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g, // export … from '…'
  /\bimport\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g, // import('…'), import(`…`)
  /\brequire\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g, // require('…')
];

const SOURCE_EXT = /\.(ts|tsx|mts|cts|js|mjs|cjs)$/;

// Block comments, and `//` comments not preceded by `:` or a word char (keeps "http://…" strings intact).
const COMMENTS = /\/\*[\s\S]*?\*\/|(^|[^:\w])\/\/.*$/gm;

export function extractSpecifiers(source: string): string[] {
  const code = source.replace(COMMENTS, "$1");
  const found = new Set<string>();
  for (const pattern of PATTERNS) {
    for (const match of code.matchAll(pattern)) found.add(match[1]!);
  }
  return [...found];
}

export function listSourceFiles(srcRoot: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(srcRoot, { withFileTypes: true })) {
    const full = join(srcRoot, entry.name);
    if (entry.isDirectory()) out.push(...listSourceFiles(full));
    else if (SOURCE_EXT.test(entry.name)) out.push(full);
  }
  return out;
}

function toPosix(p: string): string {
  return p.split(sep).join("/");
}

function isIn(path: string, dir: string): boolean {
  return path === dir || path.startsWith(`${dir}/`);
}

function packageName(specifier: string): string {
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!;
}

export function findViolations(srcRoot: string, files: { absPath: string; source: string }[]): Violation[] {
  const violations: Violation[] = [];
  for (const { absPath, source } of files) {
    const file = toPosix(relative(srcRoot, absPath));
    for (const specifier of extractSpecifiers(source)) {
      const isRelative = specifier.startsWith(".");
      const target = isRelative ? toPosix(relative(srcRoot, resolve(dirname(absPath), specifier))) : undefined;
      const pkg = isRelative ? undefined : packageName(specifier);

      for (const rule of RULES) {
        if (!isIn(file, rule.from)) continue;
        if (pkg && rule.forbiddenPackages.includes(pkg)) {
          violations.push({ file, specifier, reason: `${rule.from}/ không được import ${pkg}` });
        }
        const dir = target && rule.forbiddenDirs.find((d) => isIn(target, d));
        if (dir) violations.push({ file, specifier, reason: `${rule.from}/ không được import ${dir}/` });
      }
      if (pkg && EDGE_TTS_PACKAGES.includes(pkg) && file !== EDGE_PROVIDER_FILE) {
        violations.push({ file, specifier, reason: `${pkg} chỉ được import trong ${EDGE_PROVIDER_FILE}` });
      }
      if (isIn(file, "core") && !isIn(file, LIBRARY_DIR) && target && isIn(target, LIBRARY_DIR)) {
        violations.push({ file, specifier, reason: `${file} (tầng dưới) không được import ${LIBRARY_DIR}/` });
      }
      // core/ai wraps the custom providers (spec 2026-12-03-noi-anh-bia-provider-custom): never the other way round.
      if (isIn(file, PROVIDERS_DIR) && target && isIn(target, AI_DIR)) {
        violations.push({ file, specifier, reason: `${PROVIDERS_DIR}/ không được import ${AI_DIR}/` });
      }
      if (pkg === "node-html-parser" && !isIn(file, SOURCES_DIR)) {
        violations.push({ file, specifier, reason: `node-html-parser chỉ được import trong ${SOURCES_DIR}/` });
      }
      if (pkg && SQLITE_PACKAGES.includes(pkg) && file !== STORE_FILE) {
        violations.push({ file, specifier, reason: `${pkg} chỉ được import trong ${STORE_FILE}` });
      }
    }
  }
  return violations;
}
