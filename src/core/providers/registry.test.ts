import { expect, test } from "vitest";
import { UnknownProviderError } from "./base";
import { getProvider } from "./index";

test("built-in providers are registered", () => {
  expect(getProvider("fake").name).toBe("fake");
});

test("unknown provider lists the available ones", () => {
  expect(() => getProvider("nope")).toThrow(UnknownProviderError);
  expect(() => getProvider("nope")).toThrow(/Không có provider 'nope'\. Các provider có sẵn: .*fake/);
});
