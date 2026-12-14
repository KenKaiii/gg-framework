import { useCallback, useEffect, useRef, useState } from "react";
import { onTrayIntent, takeTrayIntent, setUpdateAvailable, type TrayIntent } from "./agent";
import type { StartMode } from "./IconRail";
import { useAppUpdate } from "./update";

/** The mode each of the tray's mode items starts. */
const TRAY_MODE: Readonly<Record<Exclude<TrayIntent, "update" | "settings">, StartMode>> = {
  play: "play",
  "new-code": "code",
  "new-chat": "chat",
  "new-goal": "goal",
  "new-motion": "motion",
};

/**
 * App self-update state plus the macOS menu-bar tray wiring (update status
 * sync, tray intents). Extracted from App.tsx.
 */
export function useTrayIntents({
  onStart,
  onSettings,
}: {
  /** Starts something new in `mode` in this window, as the rail's New row does. */
  onStart: (mode: StartMode) => void;
  /** Opens the Settings page in this window. */
  onSettings: () => void;
}) {
  // App self-update (GitHub releases). Drives the footer update banner.
  const appUpdate = useAppUpdate();

  // Bumped to ask Home to re-read folder/auth state after something changed
  // it. A counter, not a boolean, so repeat requests always re-fire.
  const [homeRefreshSignal, setHomeRefreshSignal] = useState(0);

  // Rust owns the tray menu but not the updater — the webview polls GitHub. Push
  // availability down so "Update now" shows only while an update is pending.
  const updateVersion = appUpdate.phase === "available" ? appUpdate.version : null;
  useEffect(() => {
    void setUpdateAvailable(updateVersion);
  }, [updateVersion]);

  const applyTrayIntent = useCallback(
    (intent: TrayIntent): void => {
      if (intent === "update") void appUpdate.install();
      else if (intent === "settings") onSettings();
      else onStart(TRAY_MODE[intent]);
    },
    [appUpdate, onStart, onSettings],
  );

  // The handler is re-created on most renders (it closes over `appUpdate`, a
  // fresh object each render). Holding it in a ref keeps the Tauri listener
  // registered exactly ONCE for the window's lifetime — re-subscribing per
  // render raced listen/unlisten and threw inside the event plugin.
  const trayIntentRef = useRef(applyTrayIntent);
  useEffect(() => {
    trayIntentRef.current = applyTrayIntent;
  }, [applyTrayIntent]);

  // Two delivery paths, because a window built BY the tray isn't listening yet
  // when the menu is clicked: an existing window gets the event, a new one
  // claims the parked intent on mount.
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let disposed = false;
    void onTrayIntent((intent) => trayIntentRef.current(intent)).then((un) => {
      if (disposed) un();
      else unlisten = un;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    // Mount-only: the parked intent is consumed once, by the window it opened.
    // Through the ref, so it acts on the window as it is when the claim lands.
    void takeTrayIntent().then((intent) => {
      if (intent) trayIntentRef.current(intent);
    });
  }, []);
  return {
    appUpdate,
    homeRefreshSignal,
    setHomeRefreshSignal,
    updateVersion,
    applyTrayIntent,
    trayIntentRef,
  };
}
