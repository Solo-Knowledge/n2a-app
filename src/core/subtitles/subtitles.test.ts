import { describe, expect, test } from "vitest";
import { buildCues, concatSrt, formatSrt, formatTimestamp, MAX_LINE, parseSrt, splitForCues } from "./srt";
import { alignSentences, timeChunk } from "./timeline";

const cp = (s: string) => Array.from(s).length;

describe("alignSentences", () => {
  test("slices join back to the text and follow the provider's sentences", () => {
    const text = "Xin chào các bạn. Hôm nay trời đẹp lắm! “Đi chơi nhé?” Được.";
    const s = ["Xin chào các bạn.", "Hôm nay trời đẹp lắm!", "Đi chơi nhé?", "Được."].map((t, i) => ({ text: t, offsetMs: i * 1000, durationMs: 900 }));
    const a = alignSentences(text, s)!;
    expect(a.map((x) => x.text).join("")).toBe(text);
    expect(a.map((x) => x.text.trim())).toEqual(["Xin chào các bạn.", "Hôm nay trời đẹp lắm!", "“Đi chơi nhé?”", "Được."]);
  });

  test("a provider text that differs in letters or digits fails", () => {
    const s = [{ text: "Có hai mươi người.", offsetMs: 0, durationMs: 1000 }];
    expect(alignSentences("Có 20 người.", s)).toBeNull();
  });

  test("escaped characters and missing punctuation still align", () => {
    const s = [
      { text: "Tom &amp; Jerry", offsetMs: 0, durationMs: 500 },
      { text: "đi chơi", offsetMs: 600, durationMs: 500 },
    ];
    expect(alignSentences("Tom & Jerry. Đi chơi.", s)).toBeNull(); // "&amp;" adds letters: falls back
    const ok = [
      { text: "Tom Jerry", offsetMs: 0, durationMs: 500 },
      { text: "Đi chơi", offsetMs: 600, durationMs: 500 },
    ];
    expect(alignSentences("Tom & Jerry. Đi chơi.", ok)!.map((x) => x.text.trim())).toEqual(["Tom & Jerry.", "Đi chơi."]);
  });

  test("a sentence with no letters or digits is skipped without losing text", () => {
    const text = "Một. Hai.";
    const s = [
      { text: "Một.", offsetMs: 0, durationMs: 1 },
      { text: "...", offsetMs: 1, durationMs: 1 },
      { text: "Hai.", offsetMs: 2, durationMs: 1 },
    ];
    expect(alignSentences(text, s)!.map((x) => x.text).join("")).toBe(text);
  });
});

describe("timeChunk", () => {
  test("provider timing is shifted by the chunk start and clamped into the chunk", () => {
    const t = timeChunk({
      text: "Một. Hai.",
      startMs: 10_000,
      audioMs: 2000,
      sentences: [
        { text: "Một.", offsetMs: -50, durationMs: 900 },
        { text: "Hai.", offsetMs: 1000, durationMs: 5000 },
      ],
    });
    expect(t.selfSplit).toBe(false);
    expect(t.sentences).toEqual([
      { text: "Một.", startMs: 10_000, endMs: 10_850 },
      { text: "Hai.", startMs: 11_000, endMs: 12_000 },
    ]);
  });

  test("self split shares the real audio length by code points", () => {
    const t = timeChunk({ text: "Abcd. Ef.", startMs: 1000, audioMs: 600, sentences: null });
    expect(t.selfSplit).toBe(true);
    expect(t.sentences.map((s) => [s.text, s.startMs, s.endMs])).toEqual([
      ["Abcd.", 1000, 1000 + (600 * 5) / 8],
      ["Ef.", 1000 + (600 * 5) / 8, 1600],
    ]);
  });

  test("a failed alignment falls back to self split", () => {
    const t = timeChunk({ text: "Một. Hai.", startMs: 0, audioMs: 800, sentences: [{ text: "khác hẳn", offsetMs: 0, durationMs: 800 }] });
    expect(t.selfSplit).toBe(true);
  });
});

describe("cues", () => {
  const long =
    "Hắn nhìn ra ngoài cửa sổ, thấy Thần Minh trên bầu trời đêm; cả thế giới im lặng như đang chờ đợi một điều gì đó sắp xảy ra: tiếng chuông.";

  test("a long sentence splits into cues of at most 2 lines of 42 code points", () => {
    const pieces = splitForCues(long);
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.join(" ")).toBe(long);
    const cues = buildCues([{ text: long, startMs: 0, endMs: 20_000 }], 20_000);
    for (const c of cues) {
      expect(c.lines.length).toBeLessThanOrEqual(2);
      for (const l of c.lines) expect(cp(l)).toBeLessThanOrEqual(MAX_LINE);
    }
    expect(cues.map((c) => c.lines.join(" ")).join(" ")).toBe(long);
    expect(cues[0]!.startMs).toBe(0);
    expect(cues.at(-1)!.endMs).toBe(20_000);
  });

  test("a word longer than a line is cut, nothing lost", () => {
    const word = "a".repeat(100);
    const cues = buildCues([{ text: word, startMs: 0, endMs: 5000 }], 5000);
    expect(cues.map((c) => c.lines.join("")).join("")).toBe(word);
    for (const c of cues) for (const l of c.lines) expect(cp(l)).toBeLessThanOrEqual(MAX_LINE);
  });

  test("a short cue is stretched to 1 s but stops at the next cue and at the audio end", () => {
    const cues = buildCues(
      [
        { text: "Một.", startMs: 0, endMs: 300 },
        { text: "Hai.", startMs: 600, endMs: 900 },
        { text: "Ba.", startMs: 5000, endMs: 5200 },
      ],
      5500,
    );
    expect(cues.map((c) => [c.startMs, c.endMs])).toEqual([[0, 600], [600, 1600], [5000, 5500]]);
  });

  test("srt format: numbering, comma timestamps, CRLF everywhere, no BOM", () => {
    const srt = formatSrt([
      { startMs: 0, endMs: 1500.4, lines: ["Xin chào"] },
      { startMs: 3_661_001.6, endMs: 3_662_000, lines: ["Dòng một", "dòng hai"] },
    ]);
    expect(srt).toBe(
      "1\r\n00:00:00,000 --> 00:00:01,500\r\nXin chào\r\n\r\n2\r\n01:01:01,002 --> 01:01:02,000\r\nDòng một\r\ndòng hai\r\n",
    );
    expect(srt.charCodeAt(0)).not.toBe(0xfeff);
    expect(srt.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });

  test("text is NFC", () => {
    const nfd = "Tiếng Việt".normalize("NFD");
    const srt = formatSrt([{ startMs: 0, endMs: 1000, lines: [nfd] }]);
    expect(srt).toContain("Tiếng Việt".normalize("NFC"));
  });

  test("formatTimestamp rounds to the millisecond", () => {
    expect(formatTimestamp(59_999.5)).toBe("00:01:00,000");
  });
});

describe("parseSrt / concatSrt", () => {
  const cues = [
    { startMs: 0, endMs: 1500, lines: ["Một", "hai"] },
    { startMs: 2000, endMs: 3123, lines: ["Ba"] },
  ];
  test("parseSrt reads formatSrt output, with CRLF, LF and BOM", () => {
    const s = formatSrt(cues);
    expect(parseSrt(s)).toEqual(cues);
    expect(parseSrt("﻿" + s.replace(/\r\n/g, "\n"))).toEqual(cues);
  });
  test("concatSrt shifts and renumbers", () => {
    const out = concatSrt([{ srt: formatSrt(cues), offsetMs: 0 }, { srt: formatSrt(cues), offsetMs: 2500 }]);
    const back = parseSrt(out);
    expect(back).toHaveLength(4);
    expect(back[2]).toEqual({ startMs: 2500, endMs: 4000, lines: ["Một", "hai"] });
    expect(back[3].endMs).toBe(5623);
    expect(out.split("\r\n").filter((l) => /^\d+$/.test(l))).toEqual(["1", "2", "3", "4"]);
  });
});
