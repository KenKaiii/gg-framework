import { useCallback, useEffect, useState } from "react";
import { error as logError } from "@tauri-apps/plugin-log";
import {
  getServeStatus,
  getSettings,
  hasModelSource,
  setRemoteActive,
  waitForReady,
} from "./agent";

// A failed setup check leaves the workspace modes gated, so leave a trace in
// the app log instead of failing silently. The next focus retries.
function logSetupCheckFailure(e: unknown): Promise<void> {
  return logError(`Setup check failed: ${String(e)}`);
}

/**
 * Whether Code, Goals, Chat and Motion can start: a projects folder is set and
 * an AI provider is connected. Re-checked on focus and on `refreshSignal`.
 */
export function useSetupReady(refreshSignal = 0): {
  folderSet: boolean;
  providerConnected: boolean;
  ready: boolean;
  /** False until the first check has come back. */
  checked: boolean;
} {
  const [folderSet, setFolderSet] = useState(false);
  const [providerConnected, setProviderConnected] = useState(false);
  const [checked, setChecked] = useState(false);

  const refresh = useCallback(async (): Promise<void> => {
    // Settings + auth are read NATIVELY (Rust), without waiting on the sidecar,
    // so the gate never stays shut just because the agent is slow.
    const [settings, connected] = await Promise.all([getSettings(), hasModelSource()]);
    // Prefer the explicit `configured` flag; fall back to a non-empty root for
    // an older sidecar.
    setFolderSet(settings?.configured ?? Boolean(settings?.projectsRoot));
    setProviderConnected(connected);
    setChecked(true);
    // Keep the tray's Remote label in step with the sidecar. Best-effort.
    void waitForReady()
      .then(() => getServeStatus())
      .then((serve) => void setRemoteActive(serve.running))
      .catch(() => {});
  }, []);

  useEffect(() => {
    void refresh().catch(logSetupCheckFailure);
    const onFocus = (): void => void refresh().catch(logSetupCheckFailure);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);

  useEffect(() => {
    if (refreshSignal > 0) void refresh().catch(logSetupCheckFailure);
  }, [refresh, refreshSignal]);

  return { folderSet, providerConnected, ready: folderSet && providerConnected, checked };
}
