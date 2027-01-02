// Words about source limits, faults and suggestions, shared by main (system notices) and the renderer.
// Renderer-safe: type imports only from core (history.ts reads files).
import type { FaultKind } from "../core/sources/history";
import type { LimitField, SourceLimit } from "../core/sources/limits";
import type { BlockView } from "./ipc";

/** Same value as `HOME_IP` (core/sources/history.ts), which the renderer cannot import. */
const HOME_IP = "home";

export const FAULT_NAME: Record<FaultKind, string> = {
  limited: "Gọi quá nhanh (429)",
  refused: "Trang từ chối IP (403)",
  connect: "Không kết nối được",
  timeout: "Quá giờ",
  cert: "Sai chứng chỉ",
  auth: "Sai tài khoản proxy (407)",
};

export function ipText(ip: string): string {
  return ip === HOME_IP ? "IP nhà" : `IP ${ip}`;
}

const UNIT: Record<LimitField, string> = { perSecond: "lượt/giây", perMinute: "lượt/phút", perHour: "lượt/giờ" };
const grouped = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

export function limitText(field: LimitField, value: number): string {
  return `${grouped(value)} ${UNIT[field]}`;
}

const KEEP_TEXT = {
  "few-calls": "Nên giữ nguyên giới hạn: IP này có thể đã bị chặn từ trước.",
  "shared-ip": "Nên giữ nguyên giới hạn: IP này có thể đang có người dùng chung.",
  refused: "Nên giữ nguyên giới hạn: trang từ chối IP hoặc nhận ra bot, giảm tốc có thể không giúp.",
  lowest: "Giới hạn đã ở mức thấp nhất, nên nạp thêm proxy.",
} as const;

/** The suggestion of the last block as one paragraph; "" when there is none open. */
export function suggestionText(b: BlockView, limit: SourceLimit, ipCount: number, clock: (ms: number) => string): string {
  const s = b.suggestion;
  if (!s) return "";
  if (s.kind === "keep") return KEEP_TEXT[s.reason];
  const cur = limit[s.field];
  const now = cur === null ? "đang để trống" : `đang đặt ${limitText(s.field, cur)}`;
  const calls = s.field === "perHour" ? b.h : b.m;
  let text = `Đề xuất: ${limitText(s.field, s.value)} cho mỗi IP (${now}). ${ipText(b.ip)} bị chặn lúc ${clock(b.at)} sau ${calls} lượt.`;
  if (ipCount > 1 && b.ip !== HOME_IP) text += ` Cả nguồn tối đa ${limitText(s.field, s.value * ipCount)} với ${ipCount} IP.`;
  if (s.wholeSource) text += " Trang có thể giới hạn cả nguồn, đổi IP có thể không giúp.";
  return text;
}
