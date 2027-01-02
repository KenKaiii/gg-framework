import { lazy, Suspense, useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { error as logError, attachConsole } from "@tauri-apps/plugin-log";
import App from "./App";
import { revealWindow } from "./agent";
import { AppErrorBoundary } from "./AppErrorBoundary";
import { BootSplash } from "./BootSplash";
import { markWindowShown } from "./boot";
import { ZoomController } from "./ZoomController";
import { TooltipLayer } from "./TooltipLayer";
import { ImageViewerHost } from "./ImageViewer";
import { WhatsNewModal } from "./WhatsNewModal";
import { CloseGuardHost } from "./CloseGuardHost";
import { HoldToQuit } from "./HoldToQuit";
import { tagPlatform } from "./platform";
import { installColorScheme } from "./color-scheme";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { installAppearance, installWindowBacking } from "./appearance";
import { parseMode } from "./whatsnew-content";
import { installMotionAttribute } from "./window-motion";
import { fadeSetupPage } from "./setup-fade";
import { installResizeQuiet } from "./resize-quiet";
import { installTitleBar } from "./title-bar";
import { loadAppVersion } from "./useAppVersion";
import { loadFileIcons } from "./FileIcon";

// Release history belongs to the notes window, not every workspace's startup.
const WhatsNewWindow = lazy(() =>
  import("./WhatsNewWindow").then((module) => ({ default: module.WhatsNewWindow })),
);
// Mirror Rust-side logs into the devtools console, and forward uncaught
// webview errors into the shared log file so failures aren't invisible.
void attachConsole();
window.addEventListener("error", (e) => {
  void logError(`window.error: ${e.message}`);
});
window.addEventListener("unhandledrejection", (e) => {
  void logError(`unhandledrejection: ${String(e.reason)}`);
});

// Tag <html> with the host OS class (platform-macos|windows|linux) before the
// first render so CSS can gate the macOS-only traffic-light insets.
tagPlatform();

// <html data-motion> drives every CSS loop's play state (App.css), so set it
// before the first paint: a window restored in the background starts still.
installMotionAttribute();

// A resizing window holds its loops and transitions for the drag (resize-quiet.ts).
installResizeQuiet();

// macOS: title-bar drags and double-click zooms run by the app (title-bar.ts).
if (document.documentElement.classList.contains("platform-macos")) installTitleBar();

// <html data-theme> picks the light or dark token set (App.css); set it before
// the first paint so a light window never flashes dark.
installColorScheme();
installAppearance();
// Known before the first screen paints, so the home view's version label never pops in.
void loadAppVersion().catch(() => {});

// React render/effect failures land in the shared log file like window errors do.
function captureReactError(culprit: string, error: unknown, componentStack?: string): void {
  void logError(`${culprit}: ${String(error)}${componentStack ? `\n${componentStack}` : ""}`);
}

/** Shows a window built hidden once React has committed its first frame. No
 * timer: a hidden window's timers can be throttled. */
function RevealOnFirstFrame(): null {
  useEffect(() => {
    void revealWindow().finally(markWindowShown);
  }, []);
  return null;
}

const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement, {
  onUncaughtError: (error, info) => captureReactError("react.uncaught", error, info.componentStack),
  onCaughtError: (error, info) => captureReactError("react.caught", error, info.componentStack),
  onRecoverableError: (error, info) =>
    captureReactError("react.recoverable", error, info.componentStack),
});

// The dedicated, screen-centered "What's new" window reuses this same entry with
// a `?whatsnew=1` flag (see Rust `open_whatsnew_window`). Render ONLY the notes
// for that window — no agent, no sidecar, no app shell.
const params = new URLSearchParams(window.location.search);
const Onboarding = lazy(() => import("./Onboarding").then((m) => ({ default: m.Onboarding })));

function Workspace(): React.ReactElement {
  const launchedForSetup = params.get("onboarding") === "1";
  const [setup, setSetup] = useState(launchedForSetup);
  useEffect(() => {
    // Reveal the resized window once Code replaces setup.
    if (!launchedForSetup || setup) return;
    fadeSetupPage(document.getElementById("root"), "in");
    void revealWindow();
  }, [launchedForSetup, setup]);
  if (setup)
    return (
      <Suspense fallback={null}>
        <Onboarding
          onFinish={() => {
            const url = new URL(location.href);
            url.searchParams.delete("onboarding");
            history.replaceState(history.state, "", url);
            setSetup(false);
          }}
        />
      </Suspense>
    );
  return (
    <>
      <App afterSetup={launchedForSetup} />
      <WhatsNewModal />
    </>
  );
}

if (params.get("whatsnew") === "1") {
  // Mark the root so the stylesheet can make html/body transparent — the native
  // window is transparent (see Rust `open_whatsnew_window`) so the rounded card's
  // corners show through instead of sitting on a hard rectangular window edge.
  document.documentElement.classList.add("whatsnew-root");
  // The notes window has no launch splash.
  document.getElementById("boot")?.remove();
  document.documentElement.removeAttribute("data-booting");
  root.render(
    <Suspense fallback={null}>
      <WhatsNewWindow mode={parseMode(params.get("mode"))} />
    </Suspense>,
  );
} else {
  const appWindow = getCurrentWebviewWindow();
  installWindowBacking((color) => appWindow.setBackgroundColor(color));
  // No StrictMode: its intentional double-invocation of effects and state
  // updaters double-registers the single Tauri `agent-event` listener and was
  // amplifying state-updater impurity. A desktop webview gains nothing from it.
  root.render(
    <>
      <AppErrorBoundary>
        <Workspace />
      </AppErrorBoundary>
      <ZoomController />
      <TooltipLayer />
      <ImageViewerHost />
      <CloseGuardHost />
      {document.documentElement.classList.contains("platform-macos") && <HoldToQuit />}
      <RevealOnFirstFrame />
    </>,
  );
  // The launch splash covers the app until its first page is ready (BootSplash.tsx).
  const bootEl = document.getElementById("boot");
  if (bootEl) {
    const boot = ReactDOM.createRoot(bootEl);
    boot.render(
      <BootSplash
        onDone={() => {
          // Ready can be marked from the app root's commit; unmount outside it.
          queueMicrotask(() => {
            boot.unmount();
            bootEl.remove();
          });
          document.documentElement.removeAttribute("data-booting");
        }}
      />,
    );
  } else document.documentElement.removeAttribute("data-booting");
  // File-type icons are a lazy chunk: fetch it when idle so the first @ menu or chip draws them at once.
  const preloadIcons = (): void => void loadFileIcons();
  if ("requestIdleCallback" in window) window.requestIdleCallback(preloadIcons, { timeout: 5000 });
  else setTimeout(preloadIcons, 2000);
}
