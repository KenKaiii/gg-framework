import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";

/** The running app's version, or null until (or unless) Tauri reports it. */
export function useAppVersion(): string | null {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void getVersion()
      .then((v) => alive && setVersion(v))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return version;
}
