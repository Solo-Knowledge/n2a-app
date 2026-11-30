import { VERSION } from "./version";

export type Io = { out(s: string): void; err(s: string): void };

export const HELP_TEXT = `n2a — chuyển tiểu thuyết tiếng Việt thành sách nói

Cách dùng:
  n2a [tuỳ chọn]

Tuỳ chọn:
  -h, --help       In hướng dẫn này
  -v, --version    In phiên bản
`;

const HELP_FLAGS = new Set(["-h", "--help"]);
const VERSION_FLAGS = new Set(["-v", "--version"]);

export function run(argv: string[], io: Io): number {
  const unknown = argv.find((a) => !HELP_FLAGS.has(a) && !VERSION_FLAGS.has(a));
  if (unknown !== undefined) {
    io.err(`Tham số không hợp lệ: ${unknown}\nChạy "n2a --help" để xem cách dùng.\n`);
    return 2;
  }
  if (argv.some((a) => VERSION_FLAGS.has(a))) {
    io.out(`${VERSION}\n`);
    return 0;
  }
  io.out(HELP_TEXT);
  return 0;
}
