import { describe, expect, test } from "vitest";
import type { UpdateStatus } from "../shared/ipc";
import { RECHECK_MS, Updates, type UpdateBackend, type UpdatesDeps } from "./updater";

function deferred<T = undefined>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

function setup(o: { canInstall?: boolean; noBackend?: boolean } = {}) {
  const calls: string[] = [];
  const emitted: UpdateStatus[] = [];
  const logs: { level: string; event: string; fields?: Record<string, unknown> }[] = [];
  const checks: ReturnType<typeof deferred<string | null>>[] = [];
  const downloads: { d: ReturnType<typeof deferred<undefined>>; onPercent: (p: number) => void; signal: AbortSignal }[] = [];
  let installError: ((e: unknown) => void) | null = null;
  const backend: UpdateBackend = {
    check() {
      const d = deferred<string | null>();
      checks.push(d);
      return d.promise;
    },
    download(onPercent, signal) {
      const d = deferred<undefined>();
      downloads.push({ d, onPercent, signal });
      return d.promise;
    },
    install(onError) {
      calls.push("install");
      installError = onError;
    },
  };
  const clock = { t: 0 };
  const opened: string[] = [];
  let relaunches = 0;
  let beforeInstall: () => Promise<void> = async () => {
    calls.push("beforeInstall");
  };
  const deps: UpdatesDeps = {
    current: "0.1.0",
    backend: o.noBackend ? null : backend,
    canInstall: o.canInstall ?? true,
    emit: (s) => emitted.push(s),
    beforeInstall: () => beforeInstall(),
    relaunch: () => void relaunches++,
    openUrl: async (u) => void opened.push(u),
    log: { write: (level, event, fields) => void logs.push({ level, event, fields }) },
    now: () => clock.t,
  };
  const u = new Updates(deps);
  return {
    u,
    calls,
    emitted,
    logs,
    checks,
    downloads,
    clock,
    opened,
    relaunches: () => relaunches,
    installError: (e: unknown) => installError?.(e),
    setBeforeInstall: (f: () => Promise<void>) => (beforeInstall = f),
  };
}

const avail = (version: string, dismissed = false) => ({ kind: "available", version, canInstall: true, dismissed });

async function toAvailable(t: ReturnType<typeof setup>, v = "0.2.0") {
  const p = t.u.autoCheck();
  t.checks[t.checks.length - 1]!.resolve(v);
  await p;
}
async function toReady(t: ReturnType<typeof setup>) {
  await toAvailable(t);
  const p = t.u.download();
  t.downloads[t.downloads.length - 1]!.d.resolve(undefined);
  await p;
}

describe("Updates", () => {
  test("autoCheck finds 0.2.0", async () => {
    const t = setup();
    await toAvailable(t);
    expect(t.u.status().state).toEqual(avail("0.2.0"));
    expect(t.emitted.some((s) => s.state.kind === "checking")).toBe(false);
    expect(t.u.status().current).toBe("0.1.0");
  });

  test("autoCheck runs again only after 6 hours", async () => {
    const t = setup();
    for (const at of [0, RECHECK_MS - 1, RECHECK_MS]) {
      t.clock.t = at;
      const p = t.u.autoCheck();
      t.checks[t.checks.length - 1]?.resolve(null);
      await p;
    }
    expect(t.checks.length).toBe(2);
  });

  test("a failed autoCheck keeps the available state and only logs", async () => {
    const t = setup();
    await toAvailable(t);
    t.clock.t = RECHECK_MS;
    const p = t.u.autoCheck();
    t.checks[1]!.reject(new Error("mạng"));
    await p;
    expect(t.u.status().state).toEqual(avail("0.2.0"));
    expect(t.logs.some((l) => l.level === "warn" && l.event === "update-check-failed")).toBe(true);
  });

  test("a failed check by hand is shown", async () => {
    const t = setup();
    const p = t.u.check();
    t.checks[0]!.reject(new Error("x"));
    await p;
    expect(t.u.status().state).toEqual({
      kind: "failed",
      version: null,
      message: "Không kiểm tra được bản mới. Kiểm tra kết nối mạng rồi thử lại.",
      dismissed: false,
    });
  });

  test("a failed automatic check does not hold back the next one for 6 hours", async () => {
    const t = setup();
    const p = t.u.autoCheck();
    t.checks[0]!.reject(new Error("offline"));
    await p;
    t.clock.t = 1;
    await toAvailable(t);
    expect(t.checks.length).toBe(2);
    expect(t.u.status().state).toEqual(avail("0.2.0"));
  });

  test("a failed check by hand keeps a version already found, and says why", async () => {
    const t = setup();
    await toAvailable(t);
    t.u.dismiss();
    const p = t.u.check();
    expect(t.u.status().state).toEqual({ kind: "checking" });
    t.checks[1]!.reject(new Error("offline"));
    expect(await p).toBe("Không kiểm tra được bản mới. Kiểm tra kết nối mạng rồi thử lại.");
    expect(t.u.status().state).toEqual(avail("0.2.0"));
  });

  test("a failed check by hand after a failed download keeps the retry", async () => {
    const t = setup();
    await toAvailable(t);
    const d = t.u.download();
    t.downloads[0]!.d.reject(new Error("cut"));
    await d;
    const p = t.u.check();
    t.checks[1]!.reject(new Error("offline"));
    await p;
    expect(t.u.status().state).toMatchObject({ kind: "failed", version: "0.2.0" });
    void t.u.download();
    expect(t.u.status().state).toEqual({ kind: "downloading", version: "0.2.0", percent: 0 });
  });

  test("a backend whose check throws at once does not block later checks", async () => {
    let n = 0;
    const u = new Updates({
      current: "0.1.0",
      backend: {
        check: () => {
          if (n++ === 0) throw new Error("sync");
          return Promise.resolve("0.2.0");
        },
        download: async () => {},
        install: () => {},
      },
      canInstall: true,
      emit: () => {},
      beforeInstall: async () => {},
      relaunch: () => {},
      openUrl: async () => {},
    });
    await u.check();
    expect(u.status().state.kind).toBe("failed");
    await u.check();
    expect(u.status().state).toEqual(avail("0.2.0"));
  });

  test("check by hand with nothing new gives latest", async () => {
    const t = setup();
    const p = t.u.check();
    expect(t.u.status().state).toEqual({ kind: "checking" });
    t.checks[0]!.resolve(null);
    await p;
    expect(t.u.status().state).toEqual({ kind: "latest" });
  });

  test("a check by hand during an autoCheck", async () => {
    const t = setup();
    const a = t.u.autoCheck();
    const b = t.u.check();
    expect(t.checks.length).toBe(1);
    expect(t.u.status().state).toEqual({ kind: "checking" });
    t.checks[0]!.reject(new Error("x"));
    await Promise.all([a, b]);
    expect(t.u.status().state.kind).toBe("failed");
  });

  test("download reports whole percents once", async () => {
    const t = setup();
    await toAvailable(t);
    const p = t.u.download();
    const d = t.downloads[0]!;
    t.emitted.length = 0;
    d.onPercent(10.2);
    d.onPercent(10.9);
    d.onPercent(11);
    d.d.resolve(undefined);
    await p;
    const percents = t.emitted.filter((s) => s.state.kind === "downloading").map((s) => (s.state as { percent: number }).percent);
    expect(percents).toEqual([10, 11]);
    expect(t.u.status().state).toEqual({ kind: "ready", version: "0.2.0" });
  });

  test("download starts at percent 0", async () => {
    const t = setup();
    await toAvailable(t);
    t.emitted.length = 0;
    void t.u.download();
    expect(t.emitted[0]!.state).toEqual({ kind: "downloading", version: "0.2.0", percent: 0 });
  });

  test("download twice starts one download", async () => {
    const t = setup();
    await toAvailable(t);
    void t.u.download();
    void t.u.download();
    expect(t.downloads.length).toBe(1);
  });

  test("cancel returns to available and ignores the old run", async () => {
    const t = setup();
    await toAvailable(t);
    const p1 = t.u.download();
    t.u.cancel();
    expect(t.downloads[0]!.signal.aborted).toBe(true);
    expect(t.u.status().state).toEqual(avail("0.2.0"));
    const p2 = t.u.download();
    t.downloads[0]!.onPercent(90);
    t.downloads[0]!.d.reject(new Error("aborted"));
    await p1;
    expect(t.u.status().state).toEqual({ kind: "downloading", version: "0.2.0", percent: 0 });
    t.downloads[1]!.d.resolve(undefined);
    await p2;
    expect(t.u.status().state.kind).toBe("ready");
  });

  test("a failed download can be retried", async () => {
    const t = setup();
    await toAvailable(t);
    const p = t.u.download();
    t.downloads[0]!.d.reject(new Error("hỏng"));
    await p;
    expect(t.u.status().state).toEqual({
      kind: "failed",
      version: "0.2.0",
      message: "Không tải được bản cập nhật. Chi tiết có trong log.",
      dismissed: false,
    });
    void t.u.download();
    expect(t.u.status().state.kind).toBe("downloading");
    expect(t.downloads.length).toBe(2);
  });

  test("checks do nothing while downloading, ready or installing", async () => {
    const t = setup();
    await toAvailable(t);
    void t.u.download();
    await t.u.check();
    t.clock.t = RECHECK_MS * 2;
    await t.u.autoCheck();
    expect(t.checks.length).toBe(1);
    t.downloads[0]!.d.resolve(undefined);
    await tick();
    expect(t.u.status().state.kind).toBe("ready");
    await t.u.check();
    await t.u.autoCheck();
    await t.u.install();
    await t.u.check();
    expect(t.u.status().state.kind).toBe("installing");
    expect(t.checks.length).toBe(1);
  });

  test("a late check result does not overwrite a download", async () => {
    for (const fail of [false, true]) {
      const t = setup();
      await toAvailable(t);
      t.clock.t = RECHECK_MS;
      const p = t.u.autoCheck();
      void t.u.download();
      if (fail) t.checks[1]!.reject(new Error("x"));
      else t.checks[1]!.resolve("0.3.0");
      await p;
      expect(t.u.status().state).toEqual({ kind: "downloading", version: "0.2.0", percent: 0 });
      if (fail) expect(t.logs.some((l) => l.event === "update-check-failed")).toBe(true);
    }
  });

  test("install closes the app's work first", async () => {
    const t = setup();
    await toReady(t);
    await Promise.all([t.u.install(), t.u.install()]);
    expect(t.calls).toEqual(["beforeInstall", "install"]);
    expect(t.u.status().state).toEqual({ kind: "installing", version: "0.2.0" });
  });

  test("install still runs when beforeInstall rejects", async () => {
    const t = setup();
    await toReady(t);
    t.setBeforeInstall(async () => {
      throw new Error("x");
    });
    await t.u.install();
    expect(t.calls).toEqual(["install"]);
    expect(t.logs.some((l) => l.level !== "info" && l.event.startsWith("update-"))).toBe(true);
  });

  test("an installer that cannot start relaunches the app", async () => {
    const t = setup();
    await toReady(t);
    await t.u.install();
    t.installError(new Error("không chạy được"));
    expect(t.relaunches()).toBe(1);
    expect(t.logs.some((l) => l.level === "error" && l.event === "update-install-failed")).toBe(true);
  });

  test("install does nothing unless ready", async () => {
    const t = setup();
    await t.u.install();
    await toAvailable(t);
    await t.u.install();
    expect(t.calls).toEqual([]);
  });

  test("dismiss hides this version, a newer one shows again", async () => {
    const t = setup();
    await toAvailable(t);
    t.u.dismiss();
    expect(t.u.status().state).toEqual(avail("0.2.0", true));
    t.clock.t = RECHECK_MS;
    let p = t.u.autoCheck();
    t.checks[1]!.resolve("0.2.0");
    await p;
    expect(t.u.status().state).toEqual(avail("0.2.0", true));
    t.clock.t = RECHECK_MS * 2;
    p = t.u.autoCheck();
    t.checks[2]!.resolve("0.3.0");
    await p;
    expect(t.u.status().state).toEqual(avail("0.3.0", false));
  });

  test("dismiss works on failed", async () => {
    const t = setup();
    const p = t.u.check();
    t.checks[0]!.reject(new Error("x"));
    await p;
    t.u.dismiss();
    expect(t.u.status().state).toMatchObject({ kind: "failed", dismissed: true });
  });

  test("portable: download opens nothing and starts nothing", async () => {
    const t = setup({ canInstall: false });
    await toAvailable(t);
    expect(t.u.status().state).toEqual({ kind: "available", version: "0.2.0", canInstall: false, dismissed: false });
    await t.u.download();
    expect(t.downloads.length).toBe(0);
    expect(t.opened).toEqual([]);
  });

  test("openPage", async () => {
    const t = setup();
    await t.u.openPage();
    await toAvailable(t);
    await t.u.openPage();
    expect(t.opened).toEqual([
      "https://github.com/Solo-Knowledge/n2a-app/releases/latest",
      "https://github.com/Solo-Knowledge/n2a-app/releases/tag/v0.2.0",
    ]);
  });

  test("no backend is unsupported and every method is harmless", async () => {
    const t = setup({ noBackend: true });
    expect(t.u.status().state).toEqual({ kind: "unsupported" });
    await t.u.autoCheck();
    await t.u.check();
    await t.u.download();
    t.u.cancel();
    await t.u.install();
    t.u.dismiss();
    expect(t.u.status().state).toEqual({ kind: "unsupported" });
    expect(t.emitted).toEqual([]);
  });
});
