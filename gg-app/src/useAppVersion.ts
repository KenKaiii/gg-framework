import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";

// Asked once per window and kept: the home view's version label is then there
// on its first paint, instead of arriving a frame later and pushing "What's new" aside.
let known: string | null = null;
let asking: Promise<string> | null = null;

/** Starts asking Tauri for the version (once); resolves with it. */
export function loadAppVersion(): Promise<string> {
  asking ??= getVersion().then((v) => (known = v));
  return asking;
}

/** The running app's version, or null until (or unless) Tauri reports it. */
export function useAppVersion(): string | null {
  const [version, setVersion] = useState<string | null>(known);
  useEffect(() => {
    if (known !== null) return;
    let alive = true;
    void loadAppVersion()
      .then((v) => alive && setVersion(v))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return version;
}
