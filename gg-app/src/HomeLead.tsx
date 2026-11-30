import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { openWhatsNewWindow } from "./agent";
import type { UpdateInfo } from "./update";

/**
 * Home's quiet line over the suggestions: the running version, what's new in
 * it, and the update key while one is out.
 */
export function HomeLead({ appUpdate }: { readonly appUpdate: UpdateInfo }): React.ReactElement {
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
  const updating = appUpdate.phase === "installing";
  return (
    <>
      {version && <span className="home-version">{`v${version}`}</span>}
      <button
        type="button"
        className="ghost-link"
        onClick={() => void openWhatsNewWindow("calm").catch(() => {})}
      >
        What&apos;s new
      </button>
      {appUpdate.version && (appUpdate.phase === "available" || updating) && (
        <button
          type="button"
          className="key key-sm"
          disabled={updating}
          onClick={() => void appUpdate.install()}
        >
          {updating
            ? `Updating${appUpdate.progress !== null ? ` ${Math.round(appUpdate.progress)}%` : "…"}`
            : `Update to v${appUpdate.version}`}
        </button>
      )}
    </>
  );
}
