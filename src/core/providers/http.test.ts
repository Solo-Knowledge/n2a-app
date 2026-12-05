import { expect, test } from "vitest";
import { PermanentProviderError, TransientProviderError } from "./base";
import { redactSecrets, requestBytes, requestJson, type Fetch } from "./http";

const respond = (status: number, body: BodyInit = ""): Fetch => async () => new Response(body, { status });

test("401 and 403 are permanent, with the key hint", async () => {
  for (const status of [401, 403]) {
    const p = requestBytes(respond(status, "denied"), "Azure", "https://x/y", {});
    await expect(p).rejects.toBeInstanceOf(PermanentProviderError);
    await expect(requestBytes(respond(status), "Azure", "https://x/y", {})).rejects.toThrow(
      `Azure: key không hợp lệ hoặc không có quyền (HTTP ${status})`,
    );
  }
});

test("429, 408 and 5xx are transient", async () => {
  for (const status of [429, 408, 500, 503]) {
    await expect(requestBytes(respond(status), "X", "https://x/y", {})).rejects.toBeInstanceOf(TransientProviderError);
  }
});

test("a failed fetch is transient", async () => {
  const f: Fetch = async () => {
    throw new TypeError("fetch failed");
  };
  await expect(requestBytes(f, "X", "https://x/y", {})).rejects.toBeInstanceOf(TransientProviderError);
});

test("an AbortError is rethrown unchanged", async () => {
  const abort = new DOMException("aborted", "AbortError");
  const f: Fetch = async () => {
    throw abort;
  };
  await expect(requestBytes(f, "X", "https://x/y", {})).rejects.toBe(abort);
});

test("400 and 404 are permanent and carry at most 200 characters of the body", async () => {
  const long = "e".repeat(500);
  for (const status of [400, 404]) {
    const err = await requestBytes(respond(status, long), "X", "https://x/y", {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PermanentProviderError);
    const msg = (err as Error).message;
    expect(msg).toContain("e".repeat(200));
    expect(msg).not.toContain("e".repeat(201));
  }
});

test("200 returns the bytes", async () => {
  const bytes = await requestBytes(respond(200, new Uint8Array([1, 2, 3])), "X", "https://x/y", {});
  expect([...bytes]).toEqual([1, 2, 3]);
});

test("requestJson parses the body, and passes url, init and signal on", async () => {
  let seen: { url: string; init?: RequestInit } | undefined;
  const f: Fetch = async (url, init) => {
    seen = { url: String(url), init };
    return new Response(JSON.stringify({ a: 1 }), { status: 200 });
  };
  const signal = new AbortController().signal;
  const j = await requestJson<{ a: number }>(f, "X", "https://x/y", { method: "POST", headers: { h: "1" } }, signal);
  expect(j).toEqual({ a: 1 });
  expect(seen?.url).toBe("https://x/y");
  expect(seen?.init?.method).toBe("POST");
  expect(seen?.init?.signal).toBeInstanceOf(AbortSignal);
});

test("a 200 body that is not JSON is transient", async () => {
  await expect(requestJson(respond(200, "<html>"), "X", "https://x/y", {})).rejects.toBeInstanceOf(TransientProviderError);
});

test("other client errors are permanent", async () => {
  await expect(requestBytes(respond(402, "pay"), "X", "https://x/y", {})).rejects.toBeInstanceOf(PermanentProviderError);
});

test("a request that outlives its deadline is transient, and a caller's abort still wins", async () => {
  const hang: Fetch = (_url, init) =>
    new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason), { once: true }));
  await expect(requestBytes(hang, "X", "https://x/y", {}, undefined, 20)).rejects.toBeInstanceOf(TransientProviderError);
  const c = new AbortController();
  setTimeout(() => c.abort(), 5);
  await expect(requestBytes(hang, "X", "https://x/y", {}, c.signal, 5000)).rejects.toMatchObject({ name: "AbortError" });
});

test("retrySafe: only 429 and a connection that never opened are safe to resend", async () => {
  const flag = (p: Promise<unknown>) => p.catch((e: unknown) => (e as TransientProviderError).retrySafe);
  expect(await flag(requestBytes(respond(429), "X", "https://x/y", {}))).toBe(true);
  expect(await flag(requestBytes(respond(503), "X", "https://x/y", {}))).toBe(false);
  const failWith = (code: string): Fetch => async () => {
    throw new TypeError("fetch failed", { cause: Object.assign(new Error(code), { code }) });
  };
  for (const code of ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"]) {
    expect(await flag(requestBytes(failWith(code), "X", "https://x/y", {}))).toBe(true);
  }
  expect(await flag(requestBytes(failWith("ECONNRESET"), "X", "https://x/y", {}))).toBe(false);
  expect(new TransientProviderError("x").retrySafe).toBe(false);
});

test("redactSecrets hides known secrets, URL logins and bearer tokens, but not short words", () => {
  expect(redactSecrets("a sk-abc123 b", ["sk-abc123"])).toBe("a *** b");
  expect(redactSecrets("ab cd", ["ab"])).toBe("ab cd");
  expect(redactSecrets("http://u:p@h/v1", [])).toBe("http://***@h/v1");
  expect(redactSecrets("https://u:p@ss@host/v1", [])).toBe("https://***@host/v1");
  expect(redactSecrets("https://u:pa/ss@host/v1", [])).toBe("https://***@host/v1");
  expect(redactSecrets("key sk%2Fabc%3D end", ["sk/abc="])).toBe("key *** end");
  expect(redactSecrets("Bearer sk-x1", [])).toBe("Bearer ***");
});

test("an error body that echoes the key does not leak it", async () => {
  const f = respond(400, "bad header Authorization: Bearer sk-SECRET123");
  const err = await requestBytes(f, "X", "https://x/y", { headers: { Authorization: "Bearer sk-SECRET123" } }).catch((e) => e);
  expect(err).toBeInstanceOf(PermanentProviderError);
  expect(err.message).not.toContain("sk-SECRET123");
});

test("an echoed key cut by the 200-character limit is still hidden", async () => {
  const f = respond(400, `${"p".repeat(195)}sk-SECRET123`); // the cut at 200 would leave "sk-SE" if it came before the hiding
  const err = await requestBytes(f, "X", "https://x/y", { headers: { Authorization: "Bearer sk-SECRET123" } }).catch((e) => e);
  expect(err.message).not.toContain("sk-");
});

test("a connection error that names the URL does not leak its password", async () => {
  const f: Fetch = async () => {
    throw new TypeError("Request cannot be constructed from a URL that includes credentials: http://user:SECRETPASS@h/v1/audio/speech");
  };
  const err = await requestBytes(f, "X", "http://user:SECRETPASS@h/v1/audio/speech", {}).catch((e) => e);
  expect(err).toBeInstanceOf(TransientProviderError);
  expect(err.message).not.toContain("SECRETPASS");
});

test("an x-api-key header value is redacted too", async () => {
  const err = await requestBytes(respond(400, "echo: KEY-ABCDEF"), "X", "https://x/y", { headers: { "x-api-key": "KEY-ABCDEF" } }).catch((e) => e);
  expect(err.message).not.toContain("KEY-ABCDEF");
});

test("redactSecrets also hides key-like URL parameters and Basic or Bearer credentials", () => {
  expect(redactSecrets("GET https://h/v1?api_key=ABC123&x=1", [])).toBe("GET https://h/v1?api_key=***&x=1");
  expect(redactSecrets("https://h/v1?region=eu&apikey=ABC123", [])).toBe("https://h/v1?region=eu&apikey=***");
  expect(redactSecrets("https://h/v1?key=ABC123", [])).toBe("https://h/v1?key=***");
  expect(redactSecrets("Authorization: Basic dXNlcjpwYXNz", [])).toBe("Authorization: Basic ***");
  expect(redactSecrets("Authorization: Bearer abc.def", [])).toBe("Authorization: Bearer ***");
});

test("redactSecrets leaves English words after Basic/Bearer alone but hides anything that looks like a credential", () => {
  expect(redactSecrets("Basic idea of the plan", [])).toBe("Basic idea of the plan");
  expect(redactSecrets("Bearer token missing", [])).toBe("Bearer token missing");
  expect(redactSecrets("Authorization: Basic dXNlcjpwYXNz", [])).toBe("Authorization: Basic ***");
  expect(redactSecrets("Authorization: Basic dXNlcjpwYXNzd29yZA==", [])).toBe("Authorization: Basic ***");
  expect(redactSecrets("Bearer sk-live_abc123XYZ rejected", [])).toBe("Bearer *** rejected");
  expect(redactSecrets("bearer abcdefghijklmnopqrstuvwxyz", [])).toBe("bearer ***");
});

/** A body of `chunks` blocks of 1 MB that counts how many were pulled and whether the reader cancelled it. */
function counted(chunks: number, headers: Record<string, string> = {}): { fetch: Fetch; pulled: () => number; cancelled: () => boolean } {
  let pulled = 0;
  let cancelled = false;
  const fetch: Fetch = async () => {
    const body = new ReadableStream<Uint8Array>(
      {
        pull(c) {
          if (pulled >= chunks) return c.close();
          pulled++;
          c.enqueue(new Uint8Array(1024 * 1024));
        },
        cancel() {
          cancelled = true;
        },
      },
      { highWaterMark: 0 },
    );
    return new Response(body, { status: 200, headers });
  };
  return { fetch, pulled: () => pulled, cancelled: () => cancelled };
}
const MB = 1024 * 1024;

test("maxBytes: a declared Content-Length over the limit is refused before reading anything", async () => {
  const c = counted(150, { "content-length": String(150 * MB) });
  const err = await requestBytes(c.fetch, "X", "https://x/y", {}, undefined, 5000, 20 * MB).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(PermanentProviderError);
  expect((err as Error).message).toContain("20 MB");
  expect(c.pulled()).toBe(0);
});

test("maxBytes: without Content-Length the read stops soon after the limit and cancels the body", async () => {
  const c = counted(100);
  await expect(requestBytes(c.fetch, "X", "https://x/y", {}, undefined, 5000, 20 * MB)).rejects.toBeInstanceOf(PermanentProviderError);
  expect(c.pulled()).toBeLessThanOrEqual(21);
  expect(c.cancelled()).toBe(true);
});

test("maxBytes: an answer within the limit comes back whole; no maxBytes keeps the old behaviour", async () => {
  const within = counted(1);
  expect((await requestBytes(within.fetch, "X", "https://x/y", {}, undefined, 5000, 2 * MB)).length).toBe(MB);
  const open = counted(3);
  expect((await requestBytes(open.fetch, "X", "https://x/y", {})).length).toBe(3 * MB);
});
