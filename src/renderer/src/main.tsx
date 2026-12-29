import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/be-vietnam-pro/400.css";
import "@fontsource/be-vietnam-pro/500.css";
import "@fontsource/be-vietnam-pro/600.css";
import "@fontsource/be-vietnam-pro/700.css";
import { App } from "./App";
import { ErrorBoundary } from "./ErrorBoundary";
import { installErrorReporting } from "./report";

installErrorReporting();

// The last way the user acted: a focus ring after a mouse click is noise, after a key it is the way back (styles.css).
document.documentElement.dataset.input = "mouse";
addEventListener("pointerdown", () => (document.documentElement.dataset.input = "mouse"), true);
addEventListener("keydown", () => (document.documentElement.dataset.input = "key"), true);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
