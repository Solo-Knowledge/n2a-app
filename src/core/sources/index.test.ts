import { describe, expect, test } from "vitest";
import { builtinSources } from "./index";

const ids = (env: Record<string, string>) => builtinSources(env).map((s) => s.id);
const T = "http://127.0.0.1:5000/";

describe("builtinSources", () => {
  test("a user's build has every source at its real address", () => {
    expect(ids({})).toEqual(["webnovel-vn", "truyenhh-com", "metruyenchu-com-vn"]);
  });

  test("only webnovel.vn carries a notice", () => {
    expect(builtinSources({}).map((s) => s.notice)).toEqual(["Chỉ tải chương miễn phí (thường khoảng 20 chương đầu).", undefined, undefined]);
  });

  test("a base address without N2A_E2E=1 is ignored", () => {
    expect(ids({ N2A_SOURCE_BASE_TRUYENHH_COM: T })).toEqual(["webnovel-vn", "truyenhh-com", "metruyenchu-com-vn"]);
    expect(builtinSources({ N2A_SOURCE_BASE_TRUYENHH_COM: T })[1]!.owns(`${T}a/`)).toBe(false);
  });

  test("with N2A_E2E=1 a source without a base address is left out, so e2e never calls a real site", () => {
    expect(ids({ N2A_E2E: "1", N2A_SOURCE_BASE_WEBNOVEL_VN: T })).toEqual(["webnovel-vn"]);
    expect(ids({ N2A_E2E: "1", N2A_SOURCE_BASE_TRUYENHH_COM: T })).toEqual(["truyenhh-com"]);
    expect(builtinSources({ N2A_E2E: "1", N2A_SOURCE_BASE_TRUYENHH_COM: T })[0]!.owns(`${T}a/`)).toBe(true);
    expect(ids({ N2A_E2E: "1", N2A_SOURCE_BASE_METRUYENCHU_COM_VN: T })).toEqual(["metruyenchu-com-vn"]);
    expect(builtinSources({ N2A_E2E: "1", N2A_SOURCE_BASE_METRUYENCHU_COM_VN: T })[0]!.owns(`${T}a`)).toBe(true);
    expect(ids({ N2A_E2E: "1" })).toEqual([]);
  });
});
