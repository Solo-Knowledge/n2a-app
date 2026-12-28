// The real UpdateBackend, on electron-updater. Only index.ts builds it, and only for the installed Windows app.
import updater from "electron-updater";
import type { UpdateBackend } from "./updater";
import { createSerial } from "./update-serial";

export function electronBackend(): UpdateBackend {
  // Read `autoUpdater` only here: its getter builds the object, which must not happen outside Windows.
  const au = updater.autoUpdater;
  au.autoDownload = false;
  au.autoInstallOnAppQuit = false;
  au.disableDifferentialDownload = true;
  au.disableWebInstaller = true;
  au.allowPrerelease = false;
  au.allowDowngrade = false;
  // A permanent listener: an unhandled "error" event on an EventEmitter would throw in the main process.
  let onInstallError: ((e: unknown) => void) | null = null;
  au.on("error", (e) => onInstallError?.(e));

  const serial = createSerial();
  return {
    async check() {
      const r = await au.checkForUpdates();
      return r?.isUpdateAvailable ? r.updateInfo.version : null;
    },
    async download(onPercent, signal) {
      const token = new updater.CancellationToken();
      const onAbort = () => token.cancel();
      if (signal.aborted) onAbort();
      signal.addEventListener("abort", onAbort, { once: true });
      const onProgress = (p: { percent: number }) => onPercent(p.percent);
      au.on("download-progress", onProgress);
      try {
        await serial(() => au.downloadUpdate(token));
      } finally {
        au.off("download-progress", onProgress);
        signal.removeEventListener("abort", onAbort);
      }
    },
    install(onError) {
      onInstallError = onError;
      au.quitAndInstall(true, true);
    },
  };
}
