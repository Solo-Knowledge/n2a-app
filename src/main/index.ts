import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, protocol, shell, Tray, utilityProcess } from "electron";
import { findFont } from "./font";
import { getImageProvider, getTextProvider } from "../core/ai/index";
import { resolveFfmpeg } from "../core/media/ffmpeg";
import { readCustomProvider, readCustomProviders } from "../core/providers/config";
import { getProvider } from "../core/providers/index";
import { configDir } from "../core/user-config";
import type { AppEvent } from "../shared/ipc";
import { AUDIO_SCHEME, audioResponse, parseAudioUrl } from "./audio-protocol";
import { Controller, type WorkerHandle } from "./controller";
import { HIDDEN_ARG, type LoginItem, readCloseToTray } from "./general";
import { errorFields, OpLog, proxySecrets } from "./oplog";
import { SHUTDOWN_TIMEOUT_MS, withTimeout } from "./timeout";
import { electronBackend } from "./update-backend";
import { Updates } from "./updater";
import { COMMIT, VERSION } from "./version";
import { Activity, type TrayAction, trayMenu } from "./tray-model";
import { appMenu, type MenuSpec } from "./app-menu";
import { type Notice, queueNotification, sourceCheckNotification, sourceStopNotification, workerNotification } from "./queue-notify";
import { guardNavigation } from "./window-policy";

// Only one copy of the app runs (spec 3c, 3.3): a second launch just shows the window of the first.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

// Only the first copy writes: a second launch leaves at once and would only add noise.
const log = new OpLog(join(configDir(), "logs"), { secrets: () => [...readCustomProviders().flatMap((p) => (p.apiKey ? [p.apiKey] : [])), ...proxySecrets(configDir())] });
if (gotLock) {
  log.start({ version: VERSION, commit: COMMIT, packaged: app.isPackaged, platform: process.platform, arch: process.arch, os: process.getSystemVersion(), electron: process.versions.electron });
  // The monitor only watches: what Electron does with the error stays the same.
  process.on("uncaughtExceptionMonitor", (e, origin) => log.write("error", "main-uncaught", { origin, ...errorFields(e) }));
  // Electron only warns about these and keeps running, so the monitor never sees them. A listener replaces that warning: print it here.
  process.on("unhandledRejection", (e) => {
    console.error("Unhandled rejection:", e);
    log.write("error", "main-unhandled-rejection", errorFields(e));
  });
  app.on("render-process-gone", (_e, _contents, d) => log.write(d.reason === "clean-exit" ? "info" : "error", "renderer-gone", { reason: d.reason, exitCode: d.exitCode }));
  app.on("child-process-gone", (_e, d) => log.write(d.reason === "clean-exit" ? "info" : "error", "child-gone", { type: d.type, name: d.name, reason: d.reason, exitCode: d.exitCode }));
  app.on("will-quit", () => log.quit());
}

function iconPath(): string {
  return app.isPackaged ? join(process.resourcesPath, "icon.png") : join(import.meta.dirname, "../../../assets/icon.png");
}

app.setAboutPanelOptions({
  applicationName: "n2a",
  applicationVersion: VERSION,
  version: COMMIT ?? "",
  iconPath: iconPath(),
  credits: "Chuyển truyện chữ tiếng Việt thành audio.",
});

/** Turns the plain menu description into Electron's template (the `action`s need `win` and `quitApp`). */
function toTemplate(items: MenuSpec[]): Electron.MenuItemConstructorOptions[] {
  return items.map((i): Electron.MenuItemConstructorOptions => {
    if ("type" in i) return { type: "separator" };
    const out: Electron.MenuItemConstructorOptions = { label: i.label };
    if (i.role) out.role = i.role as Electron.MenuItemConstructorOptions["role"];
    if (i.accelerator) out.accelerator = i.accelerator;
    if (i.submenu) out.submenu = toTemplate(i.submenu);
    if (i.action === "about") out.click = () => app.showAboutPanel();
    if (i.action === "hide") out.click = () => win?.hide();
    if (i.action === "quit") out.click = () => quitApp();
    if (i.action === "logs") out.click = () => void controller.invoke("openLogFolder", []);
    return out;
  });
}

function notify(n: Notice | null): void {
  if (!n || !Notification.isSupported()) return;
  const note = new Notification({ title: n.title, body: n.body });
  note.on("click", showWindow);
  note.show();
}

const windowHidden = () => !win || win.isDestroyed() || !win.isVisible() || win.isMinimized();

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let hintShown = false;
let started = false;

function quitApp(): void {
  quitting = true;
  app.quit();
}

function showWindow(): void {
  // A second launch while the first is still starting: the first one opens its window in a moment.
  if (!started) return;
  if (!win) createWindow();
  void updates.autoCheck();
  controller.dailyChecks();
  win?.show();
  if (win?.isMinimized()) win.restore();
  win?.focus();
}

function queuePaused(): boolean {
  try {
    return controller.library?.queueInfo().paused ?? false;
  } catch {
    return false;
  }
}

function refreshTray(): void {
  if (!tray) return;
  const paused = queuePaused();
  tray.setToolTip(activity.tooltip(paused));
  tray.setContextMenu(
    Menu.buildFromTemplate(
      trayMenu(paused).map((item) => {
        if (item.id === "separator") return { type: "separator" as const };
        return { label: item.label, click: () => void trayAction(item.id) };
      }),
    ),
  );
}

async function trayAction(id: TrayAction): Promise<void> {
  if (id === "open") return showWindow();
  if (id === "quit") return quitApp();
  if (id === "toggle-queue" && controller.library) {
    // The same paused state as the queue page and `n2a pause`: stops at once, remembered on reopen.
    await (queuePaused() ? controller.resume() : controller.pause());
    win?.webContents.send("n2a:event", { type: "changed" } satisfies AppEvent);
    refreshTray();
  }
}

function createTray(): void {
  const icon = nativeImage.createFromPath(iconPath());
  tray = new Tray(icon.resize({ width: 16, height: 16 }));
  tray.on("click", showWindow);
  refreshTray();
}


function launchWorker(
  libraryPath: string,
  onEvent: Parameters<Controller["deps"]["launchWorker"]>[1],
  onFail: Parameters<Controller["deps"]["launchWorker"]>[2],
): WorkerHandle {
  const child = utilityProcess.fork(join(import.meta.dirname, "worker.js"), [], { env: process.env as Record<string, string>, stdio: "ignore" });
  let reported = false; // one failure is counted once, whether the worker says so or only dies
  const report = (message: string, stack?: string) => {
    if (reported) return;
    reported = true;
    onFail(message, stack);
  };
  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  child.on("message", (m: any) => {
    if (m?.type === "event") onEvent(m.event);
    else if (m?.type === "error") report(String(m.message), typeof m.stack === "string" ? m.stack : undefined);
  });
  child.once("exit", (code) => {
    if (code !== 0) report(`Tiến trình nền thoát bất thường (mã ${code}).`);
  });
  // N2A_PROVIDER (tests) makes one provider play them all; normally absent, so each story uses its own.
  child.postMessage({ type: "start", library: libraryPath, provider: process.env.N2A_PROVIDER || undefined });
  return {
    stop: () => child.postMessage({ type: "stop" }),
    exited,
  };
}

const activity = new Activity();
/** `check-done` results of the last 60 seconds, told as one notification (only while the window is hidden). */
const checkBatch: { name: string; added: number; unlocked: number }[] = [];
let checkTimer: NodeJS.Timeout | null = null;
function noteCheckDone(slug: string, summary: { added: number; unlocked: number }): void {
  let name = slug;
  try {
    name = controller.library?.fetchSummary(slug).name ?? slug;
  } catch {
    // the story was deleted meanwhile
  }
  checkBatch.push({ name, added: summary.added, unlocked: summary.unlocked });
  if (checkTimer) return;
  checkTimer = setTimeout(() => {
    checkTimer = null;
    const batch = checkBatch.splice(0);
    notify(sourceCheckNotification(batch, { windowHidden: windowHidden() }));
  }, 60_000);
  checkTimer.unref?.();
}
// Self-update only in the installed Windows app; the portable zip (no uninstaller beside it) can only point to the download page.
const updates = new Updates({
  current: VERSION,
  backend: app.isPackaged && process.platform === "win32" ? electronBackend() : null,
  canInstall: existsSync(join(dirname(process.execPath), "Uninstall n2a.exe")),
  emit: (status) => win?.webContents.send("n2a:event", { type: "update", status } satisfies AppEvent),
  // Stop the worker and close the library first: the installer replaces the files the app has open.
  beforeInstall: () => stopOnce(),
  relaunch: () => {
    // Without HIDDEN_ARG: the user is waiting for the window to come back.
    app.relaunch({ args: process.argv.slice(1).filter((a) => a !== HIDDEN_ARG) });
    app.quit();
  },
  openUrl: (url) => shell.openExternal(url),
  log,
});
// The entry in HKCU\...\Run, named like the one installer.nsh removes. With a `name` of our own Electron cannot work out
// `openAtLogin`; `executableWillLaunchAtLogin` looks the exe up by path and also sees an entry turned off in Task Manager.
const loginItem: LoginItem | undefined =
  app.isPackaged && process.platform === "win32"
    ? {
        get: () => app.getLoginItemSettings().executableWillLaunchAtLogin,
        set: (on) => app.setLoginItemSettings({ openAtLogin: on, name: "n2a", args: [HIDDEN_ARG] }),
      }
    : undefined;
const controller = new Controller({
  loginItem,
  updates,
  libraryOptions: () => ({
    tools: resolveFfmpeg,
    fontPath: findFont() ?? join(import.meta.dirname, "../../../assets/fonts/DejaVuSans.ttf"),
    voiceProvider: (name) => getProvider(name),
    textProvider: () => getTextProvider(process.env),
    imageProvider: () => getImageProvider(process.env),
  }),
  launchWorker,
  log,
  sourceStopped: (stop) => notify(sourceStopNotification(stop, { windowHidden: windowHidden() })),
  emit: (e: AppEvent) => {
    if (e.type === "queue") {
      activity.apply(e.event);
      notify(queueNotification(e.event, { windowHidden: windowHidden(), labelOf: (id) => readCustomProvider(id)?.label ?? id }));
    } else if (e.type === "downloads" && e.event.type === "check-done") noteCheckDone(e.event.slug, e.event.summary);
    else if (e.type === "worker-error") notify(workerNotification(e, { windowHidden: windowHidden() }));
    win?.webContents.send("n2a:event", e);
    refreshTray();
  },
  dialogs: {
    pickFolder: async () => {
      const r = await dialog.showOpenDialog({ title: "Chọn thư mục thư viện", properties: ["openDirectory", "createDirectory"] });
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
    pickTextFiles: async () => {
      const r = await dialog.showOpenDialog({ title: "Chọn file .txt", properties: ["openFile", "multiSelections"], filters: [{ name: "Văn bản", extensions: ["txt"] }] });
      return r.canceled ? null : r.filePaths;
    },
    pickImage: async () => {
      const r = await dialog.showOpenDialog({ title: "Chọn ảnh", properties: ["openFile"], filters: [{ name: "Ảnh", extensions: ["jpg", "jpeg", "png", "gif"] }] });
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
    pickVideoFiles: async () => {
      const r = await dialog.showOpenDialog({ title: "Chọn video nguồn", properties: ["openFile", "multiSelections"], filters: [{ name: "Video", extensions: ["mp4", "mkv", "mov", "webm", "avi", "m4v"] }] });
      return r.canceled ? null : r.filePaths;
    },
    pickSoundFiles: async () => {
      const r = await dialog.showOpenDialog({ title: "Chọn âm thanh nền", properties: ["openFile", "multiSelections"], filters: [{ name: "Âm thanh", extensions: ["mp3", "m4a", "wav", "ogg", "flac", "opus", "aac"] }] });
      return r.canceled ? null : r.filePaths;
    },
    pickSettingsFile: async () => {
      const r = await dialog.showOpenDialog({ title: "Chọn file cài đặt", properties: ["openFile"], filters: [{ name: "Cài đặt n2a", extensions: ["json"] }] });
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
    saveSettingsFile: async (defaultName) => {
      const r = await dialog.showSaveDialog({ title: "Xuất cài đặt", defaultPath: defaultName, filters: [{ name: "Cài đặt n2a", extensions: ["json"] }] });
      return r.canceled ? null : (r.filePath ?? null);
    },
    pickProxyFile: async () => {
      const r = await dialog.showOpenDialog({ title: "Chọn file danh sách proxy", properties: ["openFile"], filters: [{ name: "Văn bản", extensions: ["txt"] }] });
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
    openFolder: (path) => shell.openPath(path),
    openUrl: (url) => shell.openExternal(url),
  },
});

function createWindow(show = true): void {
  if (win) return;
  nativeTheme.themeSource = "dark";
  win = new BrowserWindow({
    show,
    width: 1100,
    height: 760,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: "#0F0F23",
    title: "n2a",
    webPreferences: {
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: !app.isPackaged, // a packaged build has no way to open DevTools (F12 included)
    },
  });
  // Closing the window hides it to the tray and the queue keeps running (spec 3c, 3.3), unless the user chose to quit instead.
  win.on("close", (e) => {
    if (quitting) return;
    e.preventDefault();
    win?.hide();
    if (!readCloseToTray()) return quitApp();
    if (!hintShown) {
      hintShown = true;
      if (Notification.isSupported()) new Notification({ title: "n2a", body: "n2a vẫn chạy ở khay hệ thống." }).show();
    }
  });
  // Windows is logging off or shutting down: stop cleanly like Thoát (spec 3c, 3.3).
  win.on("session-end", () => quitApp());
  win.on("closed", () => {
    win = null;
  });
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(join(import.meta.dirname, "../renderer/index.html"));
}

// The window shows only its own page: a dropped file or a link must never navigate away, and no window opens.
app.on("web-contents-created", (_e, contents) => guardNavigation(contents));

ipcMain.handle("n2a:invoke", (_e, name: unknown, args: unknown) => controller.invoke(String(name), Array.isArray(args) ? args : []));

app.on("second-instance", (_e, argv) => {
  if (!argv.includes(HIDDEN_ARG)) showWindow();
});

// Must be told before the app is ready. `stream` lets the <audio> element ask for ranges and seek.
protocol.registerSchemesAsPrivileged([{ scheme: AUDIO_SCHEME, privileges: { standard: true, secure: true, stream: true } }]);

if (gotLock) {
  void app.whenReady().then(async () => {
    await controller.start();
    protocol.handle(AUDIO_SCHEME, (request) => {
      const id = parseAudioUrl(request.url);
      const path = id === null ? null : (controller.library?.chapterAudioPath(id) ?? null);
      return path === null ? new Response("", { status: 404 }) : audioResponse(path, request.headers.get("range"));
    });
    Menu.setApplicationMenu(Menu.buildFromTemplate(toTemplate(appMenu({ packaged: app.isPackaged }))));
    // Started by Windows at login: the window exists (it is what hears `session-end`) but stays hidden.
    createWindow(!process.argv.includes(HIDDEN_ARG));
    createTray();
    started = true;
    void updates.autoCheck();
  });
}

// Thoát: stop the worker cleanly (the chapter goes back to "cho"), release the lock. The installer path
// (Updates.beforeInstall) uses the same stop, and it runs once: later callers get the same promise.
let stopping: Promise<void> | null = null;
function stopOnce(): Promise<void> {
  quitting = true;
  // A worker that does not stop must not keep the app from leaving.
  stopping ??= withTimeout(controller.shutdown(), SHUTDOWN_TIMEOUT_MS).then(() => {}, () => {});
  return stopping;
}
let stopped = false;
app.on("before-quit", (e) => {
  quitting = true;
  if (stopped) return;
  e.preventDefault();
  void stopOnce().finally(() => {
    stopped = true;
    app.quit();
  });
});

// Stay alive in the tray when every window is gone.
app.on("window-all-closed", () => {});
