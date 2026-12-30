// The real hidden window for page-renderer.ts. It has no network: every http(s) request is answered from the
// job in hand (answerFor), everything else is refused.
import { BrowserWindow, session } from "electron";
import type { RenderRequest } from "../core/sources/types";
import { answerFor, type PageWindow } from "./page-renderer";

let job: RenderRequest | null = null;
let wired = false;

function wire(ses: Electron.Session) {
  if (wired) return;
  wired = true;
  const serve = async (req: Request) => {
    const a = answerFor(job, req.url);
    if (a.status === 404) return new Response("", { status: 404 });
    return new Response(a.body, { status: 200, headers: { "content-type": a.type } });
  };
  ses.protocol.handle("http", serve);
  ses.protocol.handle("https", serve);
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  ses.on("will-download", (e) => e.preventDefault());
  // WebSocket does not pass through protocol.handle.
  ses.webRequest.onBeforeRequest({ urls: ["ws://*/*", "wss://*/*"] }, (_d, cb) => cb({ cancel: true }));
}

export function openPageWindow(): PageWindow {
  const ses = session.fromPartition("n2a-page");
  wire(ses);
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      session: ses,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: false,
      backgroundThrottling: false,
    },
  });
  const wc = win.webContents;
  wc.setAudioMuted(true);
  wc.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
  // Only the first load (done by us) may navigate; anything the page does is cancelled.
  let loading = false;
  wc.on("will-navigate", (e) => {
    if (!loading) e.preventDefault();
  });
  wc.on("will-redirect", (e) => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  return {
    async load(j) {
      job = j;
      loading = true;
      try {
        await win.loadURL(j.url);
      } finally {
        loading = false;
      }
    },
    async read(selector, pendingAttr) {
      const code = `(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el && !el.hasAttribute(${JSON.stringify(pendingAttr)}) ? el.innerHTML : null; })()`;
      const v: unknown = await wc.executeJavaScriptInIsolatedWorld(1, [{ code }]);
      return typeof v === "string" ? v : null;
    },
    destroy() {
      job = null;
      if (!win.isDestroyed()) win.destroy();
    },
    onGone(cb) {
      wc.on("render-process-gone", cb);
      win.on("closed", cb);
    },
  };
}
