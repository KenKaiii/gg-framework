import { useCallback, useEffect, useRef, useState } from "react";
import { error as logError } from "@tauri-apps/plugin-log";
import { getServeStatus, getSettings, modelSources, setRemoteActive, waitForReady } from "./agent";

// A failed setup check is retried on the next focus.
function logSetupCheckFailure(e: unknown): Promise<void> {
  return logError(`Setup check failed: ${String(e)}`);
}

// Check prerequisites for sending work, independently of which mode is visible.
export function useSetupReady(refreshSignal = 0): {
  folderSet: boolean;
  providerConnected: boolean;
  sources: Awaited<ReturnType<typeof modelSources>> | null;
  ready: boolean;
  /** False until the first check has come back. */
  checked: boolean;
} {
  const [folderSet, setFolderSet] = useState(false);
  const [sources, setSources] = useState<Awaited<ReturnType<typeof modelSources>> | null>(null);
  const providerConnected = !!sources && (sources.local || sources.providers.length > 0);
  const latest = useRef(0);

  const refresh = useCallback(async (): Promise<void> => {
    // Settings + auth are read NATIVELY (Rust), without waiting on the sidecar,
    // so the gate never stays shut just because the agent is slow.
    const read = ++latest.current;
    const [settings, connected] = await Promise.all([getSettings(), modelSources()]);
    if (read !== latest.current) return;
    // Prefer the explicit `configured` flag; fall back to a non-empty root for
    // an older sidecar.
    setFolderSet(settings?.configured ?? Boolean(settings?.projectsRoot));
    setSources(connected);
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

  return {
    folderSet,
    providerConnected,
    sources,
    ready: folderSet && providerConnected,
    checked: sources !== null,
  };
}
