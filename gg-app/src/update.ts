import { useCallback, useEffect, useRef, useState } from "react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { getVersion } from "@tauri-apps/api/app";
import { error as logError, info as logInfo } from "@tauri-apps/plugin-log";
import { playSound } from "./sounds";
import { announceUpdate } from "./update-announce";
import { BLOCKED_INSTALL_MESSAGE, installUpdate, isBlockedInstallError } from "./update-install";
import { claimUpdateCheck, recordUpdateCheck, versionFromStorageEvent } from "./update-schedule";
import { recordPendingUpdate, unappliedUpdate } from "./update-verify";

/**
 * App self-update, driven by the Tauri updater plugin (GitHub releases of this
 * repo — see `plugins.updater` in tauri.conf.json). One shared hook powers both
 * the footer banner and the home-screen button: it polls for an update on mount
 * + hourly, and `install()` downloads → installs → relaunches the app.
 */

export type UpdatePhase = "idle" | "checking" | "available" | "installing" | "error";

/** What a check asked for by hand found. */
export type UpdateCheckResult = "available" | "latest" | "failed";

export interface UpdateInfo {
  /** The pending update (null until one is detected). */
  update: Update | null;
  /** Newer version string, e.g. "0.2.0" (null when up to date). */
  version: string | null;
  phase: UpdatePhase;
  /** Download progress 0–100 while installing (null otherwise). */
  progress: number | null;
  /** Why the last install failed (null unless phase is "error"). */
  error: string | null;
  /** Kick off download → install → relaunch. No-op unless an update is pending. */
  install: () => Promise<void>;
  /** Check now, skipping the shared hourly lease (Settings › General). */
  checkNow: () => Promise<UpdateCheckResult>;
}

const POLL_INTERVAL_MS = 60 * 60 * 1000; // 1 hour
/** In-window signal: one hook's check found an update the others should load. */
const UPDATE_FOUND_EVENT = "gg-update-found";

/**
 * DEV ONLY — fake a pending update so the banner + home button + install flow
 * can be eyeballed before any real GitHub release exists. Flip to `false` (or
 * just ship a production build, where it's ignored) to disable. The simulated
 * install runs a fake download-progress sweep without downloading or
 * relaunching, then returns to "available" so the flow can be re-tested.
 * Set to `true` only while visually testing the update UI locally.
 */
const DEV_FAKE_UPDATE = false;
const devFakeEnabled = import.meta.env.DEV && DEV_FAKE_UPDATE;
const FAKE_VERSION = "9.9.9";

function storageOrNull(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

const mb = (bytes: number): string => `${(bytes / 1048576).toFixed(1)} MB`;
let launchLogged = false;

/** The update-ready sound, once per version across every window. */
function announce(version: string): void {
  announceUpdate(version, storageOrNull(), () => playSound("updateReady"));
}

export function useAppUpdate(): UpdateInfo {
  const [update, setUpdate] = useState<Update | null>(null);
  const [phase, setPhase] = useState<UpdatePhase>("idle");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fakeVersion, setFakeVersion] = useState<string | null>(null);
  /** An install that relaunched into the old version (macOS can refuse it quietly). */
  const [unapplied, setUnapplied] = useState<string | null>(null);

  const hasUpdateRef = useRef(false);

  const runCheck = useCallback(async (force = false): Promise<UpdateCheckResult | null> => {
    if (devFakeEnabled) {
      setFakeVersion(FAKE_VERSION);
      setPhase((p) => (p === "installing" ? p : "available"));
      announce(FAKE_VERSION);
      return "available";
    }
    // One check per lease across all windows/hooks (update-schedule.ts).
    const storage = storageOrNull();
    const decision = force ? { kind: "check" as const } : claimUpdateCheck(storage, Date.now());
    if (decision.kind === "skip") return null;
    // Don't interrupt an in-flight install with a re-check.
    setPhase((p) => (p === "installing" || p === "error" ? p : "checking"));
    try {
      const found = await check();
      hasUpdateRef.current = Boolean(found?.available);
      if (decision.kind === "check") {
        recordUpdateCheck(storage, Date.now(), found?.available ? found.version : null);
        // storage events skip the writing window; tell this window's other hook.
        if (found?.available) window.dispatchEvent(new Event(UPDATE_FOUND_EVENT));
      }
      if (found?.available) {
        setUpdate(found);
        setPhase((p) => (p === "installing" || p === "error" ? p : "available"));
        announce(found.version);
        logInfo(`Update available: ${found.version}`);
        return "available";
      }
      setUpdate(null);
      setPhase((p) => (p === "installing" || p === "error" ? p : "idle"));
      return "latest";
    } catch (e) {
      // No endpoint / no release yet / offline — stay quiet, just no banner.
      setPhase((p) => (p === "installing" || p === "error" ? p : "idle"));
      logError(`Update check failed: ${String(e)}`);
      return "failed";
    }
  }, []);

  const checkNow = useCallback(
    async (): Promise<UpdateCheckResult> => (await runCheck(true)) ?? "latest",
    [runCheck],
  );

  useEffect(() => {
    if (devFakeEnabled) return;
    let live = true;
    void getVersion()
      .then((running) => {
        if (!launchLogged) {
          launchLogged = true;
          logInfo(`Running v${running}`);
        }
        const promised = unappliedUpdate(storageOrNull(), running);
        if (!live || !promised) return;
        setUnapplied(promised);
        setPhase("error");
        setError(`The update to v${promised} didn't install. This is still v${running}.`);
        logError(`Update to ${promised} didn't apply: still running ${running}`);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    void runCheck();
    const id = setInterval(() => void runCheck(), POLL_INTERVAL_MS);
    // Another window's check found an update: fetch this window's own handle.
    const onStorage = (e: StorageEvent): void => {
      if (!hasUpdateRef.current && versionFromStorageEvent(e.key, e.newValue)) void runCheck(true);
    };
    const onFound = (): void => {
      if (!hasUpdateRef.current) void runCheck(true);
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(UPDATE_FOUND_EVENT, onFound);
    return () => {
      clearInterval(id);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(UPDATE_FOUND_EVENT, onFound);
    };
  }, [runCheck]);

  const install = useCallback(async (): Promise<void> => {
    if (devFakeEnabled) {
      // Simulate a download sweep without touching disk or relaunching. Uneven
      // steps read like a real download; afterwards we land back on
      // "available" so the banner → progress flow can be eyeballed repeatedly.
      setPhase("installing");
      setProgress(0);
      logInfo("[dev] Simulating update install\u2026");
      let pct = 0;
      while (pct < 100) {
        await new Promise((r) => setTimeout(r, 220));
        pct = Math.min(100, pct + 3 + Math.floor(Math.random() * 9));
        setProgress(pct);
      }
      await new Promise((r) => setTimeout(r, 1200));
      logInfo("[dev] Fake install done (no relaunch in dev).");
      setProgress(null);
      setPhase("available");
      return;
    }
    if (!update) return;
    setPhase("installing");
    setProgress(0);
    setError(null);
    const run = async (pending: Update): Promise<void> => {
      let total = 0;
      let downloaded = 0;
      const started = Date.now();
      logInfo(`Update ${pending.version}: download started`);
      await installUpdate(pending, (event) => {
        if (event.event === "Started") {
          total = event.data.contentLength ?? 0;
          logInfo(`Update ${pending.version}: downloading ${mb(total)}`);
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          // Cap at 99 until Finished — the install + relaunch tail isn't
          // download time, so 100% early would lie.
          if (total > 0) setProgress(Math.min(99, Math.round((downloaded / total) * 100)));
        } else {
          setProgress(100);
          // Recorded before installing: on Windows the installer quits this
          // app, so nothing after this line runs.
          recordPendingUpdate(storageOrNull(), pending.version);
          const secs = ((Date.now() - started) / 1000).toFixed(1);
          logInfo(
            `Update ${pending.version}: downloaded ${mb(downloaded)} in ${secs}s, running installer`,
          );
        }
      });
    };
    try {
      try {
        await run(update);
      } catch (e) {
        if (!isBlockedInstallError(String(e))) throw e;
        // A locked or quarantined download can pass on a fresh copy.
        logError(`Update install blocked, retrying once: ${String(e)}`);
        const fresh = await check();
        if (!fresh?.available) throw e;
        setUpdate(fresh);
        setProgress(0);
        await run(fresh);
      }
      logInfo("Update installed, relaunching");
      await relaunch();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setPhase("error");
      setProgress(null);
      setError(isBlockedInstallError(message) ? BLOCKED_INSTALL_MESSAGE : message);
      logError(`Update install failed: ${message}`);
    }
  }, [update]);

  return {
    update,
    version: update?.version ?? unapplied ?? fakeVersion,
    phase,
    progress,
    error,
    install,
    checkNow,
  };
}
