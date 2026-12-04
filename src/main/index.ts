import { join } from "node:path";
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, shell, Tray, utilityProcess } from "electron";
import { findFont } from "../cli/font";
import { getImageProvider, getTextProvider } from "../core/ai/index";
import { resolveFfmpeg } from "../core/media/ffmpeg";
import { getProvider } from "../core/providers/index";
import type { AppEvent } from "../shared/ipc";
import { Controller, type WorkerHandle } from "./controller";
import { SHUTDOWN_TIMEOUT_MS, withTimeout } from "./timeout";
import { COMMIT, VERSION } from "../cli/version";
import { Activity, type TrayAction, trayMenu } from "./tray-model";

// Only one copy of the app runs (spec 3c, 3.3): a second launch just shows the window of the first.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

app.setAboutPanelOptions({ applicationName: "n2a", applicationVersion: VERSION, version: COMMIT ?? "" });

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
  const packaged = app.isPackaged;
  const icon = nativeImage.createFromPath(packaged ? join(process.resourcesPath, "icon.png") : join(import.meta.dirname, "../../../assets/icon.png"));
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
  const report = (message: string) => {
    if (reported) return;
    reported = true;
    onFail(message);
  };
  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  child.on("message", (m: any) => {
    if (m?.type === "event") onEvent(m.event);
    else if (m?.type === "error") report(String(m.message));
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
const controller = new Controller({
  libraryOptions: () => ({
    tools: resolveFfmpeg,
    fontPath: findFont() ?? join(import.meta.dirname, "../../../assets/fonts/DejaVuSans.ttf"),
    voiceProvider: (name) => getProvider(name),
    textProvider: () => getTextProvider(process.env),
    imageProvider: () => getImageProvider(process.env),
  }),
  launchWorker,
  emit: (e: AppEvent) => {
    if (e.type === "queue") activity.apply(e.event);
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
    pickSettingsFile: async () => {
      const r = await dialog.showOpenDialog({ title: "Chọn file cài đặt", properties: ["openFile"], filters: [{ name: "Cài đặt n2a", extensions: ["json"] }] });
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
    saveSettingsFile: async (defaultName) => {
      const r = await dialog.showSaveDialog({ title: "Xuất cài đặt", defaultPath: defaultName, filters: [{ name: "Cài đặt n2a", extensions: ["json"] }] });
      return r.canceled ? null : (r.filePath ?? null);
    },
    openFolder: (path) => shell.openPath(path),
  },
});

function createWindow(): void {
  if (win) return;
  nativeTheme.themeSource = "dark";
  win = new BrowserWindow({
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
    },
  });
  // Closing the window hides it to the tray: the queue keeps running (spec 3c, 3.3).
  win.on("close", (e) => {
    if (quitting) return;
    e.preventDefault();
    win?.hide();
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

ipcMain.handle("n2a:invoke", (_e, name: unknown, args: unknown) => controller.invoke(String(name), Array.isArray(args) ? args : []));

app.on("second-instance", showWindow);

if (gotLock) {
  void app.whenReady().then(async () => {
    await controller.start();
    createWindow();
    createTray();
    started = true;
  });
}

// Thoát: stop the worker cleanly (the chapter goes back to "cho"), release the lock.
let shuttingDown = false;
app.on("before-quit", (e) => {
  quitting = true;
  if (shuttingDown) return;
  e.preventDefault();
  shuttingDown = true;
  // A worker that does not stop must not keep the app from leaving.
  void withTimeout(controller.shutdown(), SHUTDOWN_TIMEOUT_MS).finally(() => app.quit());
});

// Stay alive in the tray when every window is gone.
app.on("window-all-closed", () => {});
