import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { FFmpegMissing, resolveFfmpeg } from "../core/media/ffmpeg";
import { PermanentProviderError, registerProvider as register, TransientProviderError } from "../core/providers/base";
import { saveCustomProvider } from "../core/providers/config";
import { FakeProvider } from "../core/providers/fake";
import { abortedSoon, normalizeDisplayPath, run, type RunOptions } from "./main";

const registerProvider = (name: string, factory: Parameters<typeof register>[1]) => register({ name, label: name, hidden: true }, factory);

const pkgVersion: string = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version;
const FIRST_LINE = "n2a — chuyển tiểu thuyết tiếng Việt thành sách nói";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "n2a-cli-"));
  writeFileSync(
    join(dir, "c1.txt"),
    "Chương 1: Mở đầu\n\n" + Array.from({ length: 5 }, (_, i) => `Đoạn ${i}, hắn nhìn ra ngoài cửa sổ thật lâu.`).join("\n\n"),
    "utf8",
  );
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function call(argv: string[], o: RunOptions = {}) {
  let out = "";
  let err = "";
  const code = await run(argv, { out: (s) => (out += s), err: (s) => (err += s) }, { cwd: dir, ...o });
  return { code, out, err };
}

test("--version prints the package.json version", async () => {
  expect(await call(["--version"])).toEqual({ code: 0, out: `${pkgVersion}\n`, err: "" });
  expect((await call(["-v"])).out).toBe(`${pkgVersion}\n`);
});

test("--help and no arguments print Vietnamese help", async () => {
  for (const argv of [[], ["--help"], ["-h"]]) {
    const r = await call(argv);
    expect(r.code).toBe(0);
    expect(r.out.startsWith(FIRST_LINE)).toBe(true);
    expect(r.out).toContain("convert");
    expect(r.out).toContain("voices");
  }
});

test("unknown argument exits 2 with a Vietnamese error on stderr", async () => {
  const r = await call(["--bogus"]);
  expect(r.code).toBe(2);
  expect(r.out).toBe("");
  expect(r.err).toContain("Tham số không hợp lệ");
  expect(r.err).toContain("n2a --help");
});

test("convert writes the default output", async () => {
  const r = await call(["convert", "c1.txt", "--provider", "fake"]);
  expect(r.code).toBe(0);
  expect(existsSync(join(dir, "c1.mp4"))).toBe(true);
  expect(r.out).toMatch(/^Đã xong: c1\.mp4 \+ c1\.srt \(\d\d:\d\d\)\n$/);
  expect(r.err).toContain("đoạn 2/2\n");
});

test("convert into a new directory, twice", async () => {
  for (let i = 0; i < 2; i++) expect((await call(["convert", "c1.txt", "--provider", "fake", "-o", "out/sub/x.mp4"])).code).toBe(0);
  expect(existsSync(join(dir, "out/sub/x.mp4"))).toBe(true);
});

test("empty input exits 2", async () => {
  writeFileSync(join(dir, "c1.txt"), "   \n\n***\n", "utf8");
  const r = await call(["convert", "c1.txt", "--provider", "fake"]);
  expect(r.code).toBe(2);
  expect(r.err).toContain("không có nội dung để đọc");
  expect(existsSync(join(dir, "c1.mp4"))).toBe(false);
});

test("non UTF-8 input exits 2", async () => {
  writeFileSync(join(dir, "c1.txt"), Buffer.from([0x56, 0x69, 0xea, 0xf2, 0x74]));
  const r = await call(["convert", "c1.txt", "--provider", "fake"]);
  expect(r.code).toBe(2);
  expect(r.err).toContain("UTF-8");
});

test("missing input exits 2", async () => {
  expect((await call(["convert", "khong-co.txt", "--provider", "fake"])).code).toBe(2);
});

test("unknown provider exits 2 and says it does not exist", async () => {
  const r = await call(["convert", "c1.txt", "--provider", "nope"], { env: { N2A_CONFIG_DIR: join(dir, "cfg") } });
  expect(r.code).toBe(2);
  expect(r.err).toBe("Provider 'nope' không còn tồn tại. Hãy chọn giọng khác cho truyện.\n");
});

test.each([["0"], ["-1"], ["abc"]])("--rate %s exits 2", async (rate) => {
  const r = await call(["convert", "c1.txt", "--provider", "fake", `--rate=${rate}`]);
  expect(r.code).toBe(2);
  expect(r.out).toBe("");
});

test.each([
  [["convert", "c1.txt", "--provider", "fake", "--rate", "-1"]],
  [["convert", "c1.txt", "--provider", "fake", "--concurrency", "1.5"]],
  [["convert", "c1.txt", "--provider", "fake", "--concurrency", "0"]],
  [["convert", "--provider", "fake"]],
  [["convert", "c1.txt", "c2.txt"]],
  [["translate", "c1.txt"]],
  [["voices", "--bogus"]],
])("bad arguments exit 2: %j", async (argv) => {
  const r = await call(argv);
  expect(r.code).toBe(2);
  expect(r.out).toBe("");
});

test("voices filters by language", async () => {
  const r = await call(["voices", "--provider", "fake", "--lang", "vi"]);
  expect(r.code).toBe(0);
  expect(r.out).toBe("fake-vi\t-\tFake Vietnamese\n");
});

test("voices with an empty --lang lists every voice", async () => {
  const r = await call(["voices", "--provider", "fake", "--lang", ""]);
  expect(r.out).toContain("fake-vi");
  expect(r.out).toContain("fake-en");
});

test("an output that is a directory exits 1 with the resume hint", async () => {
  mkdirSync(join(dir, "outdir.mp4"));
  const r = await call(["convert", "c1.txt", "--provider", "fake", "-o", "outdir.mp4"]);
  expect(r.code).toBe(1);
  expect(r.err).toContain("Chạy lại cùng lệnh");
});

test("missing ffmpeg exits 2", async () => {
  const r = await call(["convert", "c1.txt", "--provider", "fake"], { tools: () => Promise.reject(new FFmpegMissing()) });
  expect(r.code).toBe(2);
  expect(r.err).toContain("N2A_FFMPEG");
});

test("a failed chunk exits 1", async () => {
  registerProvider("test-failing", () => new FakeProvider({ failures: { "Đoạn 3": [new PermanentProviderError("bị từ chối")] } }));
  const r = await call(["convert", "c1.txt", "--provider", "test-failing"]);
  expect(r.code).toBe(1);
  expect(r.err).toContain("thất bại: bị từ chối");
  expect(r.err).toContain("Chạy lại cùng lệnh để tiếp tục từ đoạn đã xong.");
});

test("Ctrl+C exits 130, and a rerun reuses finished chunks", async () => {
  const c = new AbortController();
  let n = 0;
  registerProvider("test-abort", () => new FakeProvider({ maxChunkChars: 50, onCall: () => ++n === 3 && c.abort() }));
  const r = await call(["convert", "c1.txt", "--provider", "test-abort", "--concurrency", "1"], { signal: c.signal });
  expect(r.code).toBe(130);
  expect(r.err).toContain("Đã dừng. Chạy lại cùng lệnh");
  expect(existsSync(join(dir, "c1.mp4"))).toBe(false);
  const again = await call(["convert", "c1.txt", "--provider", "test-abort", "--concurrency", "1"]);
  expect(again.code).toBe(0);
  expect(again.out).toContain("đoạn lấy từ cache");
});

test("an abort wins over an error that follows it", async () => {
  const c = new AbortController();
  registerProvider("test-abort-then-fail", () => ({
    name: "x",
    maxChunkChars: 1000,
    synthesize: async () => {
      c.abort();
      throw new PermanentProviderError("lỗi sau khi huỷ");
    },
    listVoices: async () => [],
  }));
  const r = await call(["convert", "c1.txt", "--provider", "test-abort-then-fail"], { signal: c.signal });
  expect(r.code).toBe(130);
});

async function withCustom(): Promise<Record<string, string>> {
  const env = { N2A_CONFIG_DIR: join(dir, "cfg"), N2A_PROVIDER: "fake" };
  const common = { baseUrl: "http://localhost:1/v1", apiKey: "", model: "", extra: {} };
  await saveCustomProvider({ id: "c-aaaaaa", kind: "tts", label: "Gateway", ...common, voices: ["alloy"], maxChunkChars: 4000 }, env);
  await saveCustomProvider({ id: "c-bbbbbb", kind: "image", label: "Ảnh", ...common }, env);
  return env;
}

test("voices without --provider lists Edge and every custom TTS provider, with the provider first", async () => {
  const r = await call(["voices"], { env: await withCustom() });
  expect(r.code).toBe(0);
  expect(r.out).toBe("edge\tfake-vi\t-\tFake Vietnamese\nc-aaaaaa\talloy\t-\talloy\n");
});

test("voices --json gives the provider of each voice", async () => {
  const env = await withCustom();
  const all = JSON.parse((await call(["voices", "--json"], { env })).out);
  expect(all).toEqual([
    { provider: "edge", id: "fake-vi", name: "Fake Vietnamese", language: "vi-VN", gender: null },
    { provider: "c-aaaaaa", id: "alloy", name: "alloy", language: "vi", gender: null },
  ]);
  const one = await call(["voices", "--provider", "c-aaaaaa"], { env });
  expect(one.out).toBe("alloy\t-\talloy\n");
});

test("an image provider is not a voice provider: exit 2", async () => {
  const env = await withCustom();
  expect((await call(["voices", "--provider", "c-bbbbbb"], { env })).code).toBe(2);
  expect((await call(["convert", "c1.txt", "--provider", "c-bbbbbb"], { env })).code).toBe(2);
});

test("voices: a provider failure exits 1 without a stack trace", async () => {
  registerProvider("test-offline", () => ({
    name: "x",
    maxChunkChars: 1000,
    synthesize: async () => Promise.reject(new Error("unused")),
    listVoices: async () => Promise.reject(new TransientProviderError("mất mạng")),
  }));
  const r = await call(["voices", "--provider", "test-offline"]);
  expect(r.code).toBe(1);
  expect(r.err).toBe("mất mạng\n");
});

test("absolute input path with spaces and Vietnamese letters", async () => {
  const sub = join(dir, "thư mục có dấu cách");
  mkdirSync(sub);
  const input = join(sub, "chương 1.txt");
  writeFileSync(input, readFileSync(join(dir, "c1.txt")));
  const r = await call(["convert", input, "--provider", "fake", "-o", join("kết quả", "mới", "c1.mp4")]);
  expect(r.code).toBe(0);
  expect(existsSync(join(dir, "kết quả", "mới", "c1.mp4"))).toBe(true);
});

test("Ctrl+C during voices exits 130", async () => {
  const c = new AbortController();
  registerProvider("test-voices-hang", () => ({
    name: "x",
    maxChunkChars: 1000,
    synthesize: async () => Promise.reject(new Error("unused")),
    listVoices: () => new Promise(() => {}),
  }));
  setTimeout(() => c.abort(), 10);
  const r = await call(["voices", "--provider", "test-voices-hang"], { signal: c.signal });
  expect(r.code).toBe(130);
  expect(r.err).toContain("Đã dừng");
});

test("abortedSoon sees an abort that lands just after an error", async () => {
  const c = new AbortController();
  setTimeout(() => c.abort(), 10);
  expect(await abortedSoon(c.signal, 200)).toBe(true);
  expect(await abortedSoon(new AbortController().signal, 20)).toBe(false);
  expect(await abortedSoon(undefined, 20)).toBe(false);
});

test("the result line shows the path normalised like Python's Path", async () => {
  const r = await call(["convert", "./c1.txt", "--provider", "fake"]);
  expect(r.code).toBe(0);
  expect(r.out).toMatch(/^Đã xong: c1\.mp4 \+ c1\.srt \(/);
  const sub = await call(["convert", "c1.txt", "--provider", "fake", "-o", ".//out//x.mp4"]);
  expect(sub.out).toMatch(new RegExp(`^Đã xong: out${sep === "\\" ? "\\\\" : sep}x\\.mp4 \\+ out${sep === "\\" ? "\\\\" : sep}x\\.srt \\(`));
});

test("normalizeDisplayPath", () => {
  expect(normalizeDisplayPath("./a.mp3")).toBe("a.mp3");
  expect(normalizeDisplayPath("a//b/./c.mp3")).toBe(["a", "b", "c.mp3"].join(sep));
  expect(normalizeDisplayPath("../a.mp3")).toBe(["..", "a.mp3"].join(sep));
  expect(normalizeDisplayPath("a/../b.mp3")).toBe(["a", "..", "b.mp3"].join(sep));
  expect(normalizeDisplayPath("a/b/")).toBe(["a", "b"].join(sep));
});

test("-o with another extension exits 2 before the provider is called", async () => {
  for (const o of ["x.mp3", "x", "x.mp4.txt"]) {
    const r = await call(["convert", "c1.txt", "--provider", "fake", "-o", o]);
    expect(r.code, o).toBe(2);
    expect(r.err).toContain(".mp4");
  }
  expect(existsSync(join(dir, ".n2a"))).toBe(false);
});

test("-o .MP4 is accepted and the .srt gets a lowercase extension", async () => {
  expect((await call(["convert", "c1.txt", "--provider", "fake", "-o", "X.MP4"])).code).toBe(0);
  expect(existsSync(join(dir, "X.MP4"))).toBe(true);
  expect(existsSync(join(dir, "X.srt"))).toBe(true);
});

test("a bad --image exits 2 before anything is read or sent", async () => {
  writeFileSync(join(dir, "a.txt"), "xin chào");
  writeFileSync(join(dir, "a.mp3"), Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0]));
  writeFileSync(join(dir, "broken.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]));
  rmSync(join(dir, "c1.txt")); // the story is missing too: the image error must come first
  for (const img of ["nope.png", "a.txt", "a.mp3", "broken.png"]) {
    const r = await call(["convert", "c1.txt", "--provider", "fake", "--image", img]);
    expect(r.code, img).toBe(2);
    expect(r.err).toContain("--image");
  }
  expect(existsSync(join(dir, ".n2a"))).toBe(false);
});

test("convert with --image makes an mp4 and an srt", async () => {
  const tools = await resolveFfmpeg();
  const png = join(dir, "cover.png");
  execFileSync(tools.ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=320x200:d=1", "-frames:v", "1", png]);
  const r = await call(["convert", "c1.txt", "--provider", "fake", "--image", "cover.png"]);
  expect(r.code).toBe(0);
  expect(readFileSync(join(dir, "c1.srt"), "utf8").startsWith("1\r\n00:00:00,000 --> ")).toBe(true);
});
