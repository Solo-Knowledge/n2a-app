import { expect, test } from "vitest";
import { HOME_IP } from "../core/sources/history";
import type { SourceLimit } from "../core/sources/limits";
import type { BlockView } from "./ipc";
import { FAULT_NAME, ipText, limitText, suggestionText } from "./source-text";

const clock = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const AT = new Date(2026, 11, 31, 10, 36).getTime();
const EMPTY: SourceLimit = { perSecond: 5, perMinute: null, perHour: null };
const block = (o: Partial<BlockView> = {}): BlockView => ({
  ip: "1.2.3.4", status: 429, at: AT, m: 20, h: 40, suggestion: { kind: "set", field: "perMinute", value: 16, wholeSource: false }, ...o,
});

test("FAULT_NAME names every fault kind", () => {
  expect(FAULT_NAME).toEqual({
    limited: "Gọi quá nhanh (429)",
    refused: "Trang từ chối IP (403)",
    connect: "Không kết nối được",
    timeout: "Quá giờ",
    cert: "Sai chứng chỉ",
    auth: "Sai tài khoản proxy (407)",
  });
});

test("ipText: the home IP has its own name", () => {
  expect(ipText(HOME_IP)).toBe("IP nhà");
  expect(ipText("1.2.3.4")).toBe("IP 1.2.3.4");
});

test("limitText: per second, minute and hour", () => {
  expect(limitText("perMinute", 16)).toBe("16 lượt/phút");
  expect(limitText("perSecond", 5)).toBe("5 lượt/giây");
  expect(limitText("perHour", 1200)).toBe("1.200 lượt/giờ");
});

test("suggestionText: a number to set, the field empty", () => {
  expect(suggestionText(block(), EMPTY, 1, clock)).toBe("Đề xuất: 16 lượt/phút cho mỗi IP (đang để trống). IP 1.2.3.4 bị chặn lúc 10:36 sau 20 lượt.");
});

test("suggestionText: a field already set says its value; an hour suggestion counts the hour", () => {
  const b = block({ suggestion: { kind: "set", field: "perHour", value: 32, wholeSource: false } });
  expect(suggestionText(b, { ...EMPTY, perHour: 50 }, 1, clock)).toBe("Đề xuất: 32 lượt/giờ cho mỗi IP (đang đặt 50 lượt/giờ). IP 1.2.3.4 bị chặn lúc 10:36 sau 40 lượt.");
});

test("suggestionText: several IPs add the whole-source figure", () => {
  expect(suggestionText(block(), EMPTY, 15, clock)).toBe(
    "Đề xuất: 16 lượt/phút cho mỗi IP (đang để trống). IP 1.2.3.4 bị chặn lúc 10:36 sau 20 lượt. Cả nguồn tối đa 240 lượt/phút với 15 IP.",
  );
});

test("suggestionText: wholeSource warns that another IP may not help", () => {
  const b = block({ suggestion: { kind: "set", field: "perMinute", value: 16, wholeSource: true } });
  expect(suggestionText(b, EMPTY, 1, clock)).toBe(
    "Đề xuất: 16 lượt/phút cho mỗi IP (đang để trống). IP 1.2.3.4 bị chặn lúc 10:36 sau 20 lượt. Trang có thể giới hạn cả nguồn, đổi IP có thể không giúp.",
  );
});

test("suggestionText: the home IP", () => {
  expect(suggestionText(block({ ip: HOME_IP }), EMPTY, 1, clock)).toContain("IP nhà bị chặn lúc 10:36");
});

test.each([
  ["few-calls", "Nên giữ nguyên giới hạn: IP này có thể đã bị chặn từ trước."],
  ["shared-ip", "Nên giữ nguyên giới hạn: IP này có thể đang có người dùng chung."],
  ["refused", "Nên giữ nguyên giới hạn: trang từ chối IP hoặc nhận ra bot, giảm tốc có thể không giúp."],
  ["lowest", "Giới hạn đã ở mức thấp nhất, nên nạp thêm proxy."],
] as const)("suggestionText: keep %s", (reason, text) => {
  expect(suggestionText(block({ suggestion: { kind: "keep", reason } }), EMPTY, 1, clock)).toBe(text);
});

test("suggestionText: no open suggestion is no text", () => {
  expect(suggestionText(block({ suggestion: null }), EMPTY, 1, clock)).toBe("");
});
