import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { AppEvent, Bridge } from "../shared/ipc";

const bridge: Bridge = {
  invoke: (name, args) => ipcRenderer.invoke("n2a:invoke", name, args),
  onEvent(listener) {
    const handler = (_: unknown, e: AppEvent) => listener(e);
    ipcRenderer.on("n2a:event", handler);
    return () => ipcRenderer.off("n2a:event", handler);
  },
  pathForFile: (file) => webUtils.getPathForFile(file),
};

contextBridge.exposeInMainWorld("n2a", bridge);
