import { join } from "node:path";
import { app, BrowserWindow, dialog, ipcMain, protocol, utilityProcess } from "electron";
import { findFont } from "../cli/font";
import { resolveFfmpeg } from "../core/media/ffmpeg";
import { getProvider } from "../core/providers/index";
import type { AppEvent } from "../shared/ipc";
import { Controller, type WorkerHandle } from "./controller";
import { MEDIA_SCHEME, serveMedia } from "./media";

// Must run before the app is ready. `stream` lets the video element seek through Range requests.
protocol.registerSchemesAsPrivileged([
  { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

const PROVIDER = process.env.N2A_PROVIDER || "edge";
let win: BrowserWindow | null = null;

function launchWorker(libraryPath: string, onEvent: Parameters<Controller["deps"]["launchWorker"]>[1]): WorkerHandle {
  const child = utilityProcess.fork(join(import.meta.dirname, "worker.js"), [], { env: process.env as Record<string, string>, stdio: "ignore" });
  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  child.on("message", (m: any) => {
    if (m?.type === "event") onEvent(m.event);
  });
  child.postMessage({ type: "start", library: libraryPath, provider: PROVIDER });
  return {
    stop: () => child.postMessage({ type: "stop" }),
    exited,
  };
}

const controller = new Controller({
  libraryOptions: () => ({ tools: resolveFfmpeg, fontPath: findFont() ?? join(import.meta.dirname, "../../../assets/fonts/DejaVuSans.ttf"), voiceProvider: () => getProvider(PROVIDER) }),
  launchWorker,
  emit: (e: AppEvent) => win?.webContents.send("n2a:event", e),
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
  },
});

function createWindow(): void {
  win = new BrowserWindow({
    width: 1100,
    height: 760,
    title: "n2a",
    webPreferences: {
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // The player saves its position every 5 s even when the window is hidden (spec 3b, 3.4).
      backgroundThrottling: false,
    },
  });
  // Let the player save where it is before the window goes away.
  let flushed = false;
  win.on("close", (e) => {
    if (flushed) return;
    e.preventDefault();
    flushed = true;
    void controller.flushPlayer().finally(() => win?.close());
  });
  win.on("closed", () => {
    win = null;
  });
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(join(import.meta.dirname, "../renderer/index.html"));
}

ipcMain.handle("n2a:invoke", (_e, name: unknown, args: unknown) => controller.invoke(String(name), Array.isArray(args) ? args : []));

void app.whenReady().then(async () => {
  protocol.handle(MEDIA_SCHEME, (req) => serveMedia(controller.library, req));
  await controller.start();
  createWindow();
});

let quitting = false;
app.on("before-quit", (e) => {
  if (quitting) return;
  e.preventDefault();
  quitting = true;
  void controller.flushPlayer().then(() => controller.shutdown()).finally(() => app.quit());
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
