import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { openUrl } from "./agent";
import type { UpdateInfo } from "./update";
import "./UpdateBanner.css";

const RELEASES_URL = "https://github.com/KenKaiii/gg-framework/releases/latest";

/**
 * The workspace's update bar, its own row under the footer, in the Studio's
 * greys: "Update ready", your version to the new one, and an Install pill (the
 * whole row is the click target). Installing turns it into an ASCII bar with
 * the percentage; at 100% it says it's restarting. The slot stays mounted
 * from "available" through "installing", so the bar opens once and the swap
 * to the meter never replays it.
 */
export function UpdateBanner({
  appUpdate,
}: {
  appUpdate: Pick<UpdateInfo, "phase" | "version" | "progress" | "error" | "install">;
}): React.ReactElement | null {
  const { phase, version, progress, error } = appUpdate;
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void getVersion()
      .then((v) => {
        if (live) setCurrent(v);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  // A failed install must say so: hiding the bar read as "nothing happened".
  if (phase === "error" && appUpdate.version) {
    return (
      <div className="update-banner-slot">
        <div className="update-banner update-banner-error" role="alert">
          <span className="ub-error-text" title={error ?? undefined}>
            Update failed
          </span>
          <button type="button" className="ub-error-btn" onClick={() => void appUpdate.install()}>
            Retry
          </button>
          <button
            type="button"
            className="ub-error-btn"
            onClick={() => void openUrl(RELEASES_URL).catch(() => {})}
          >
            Download manually
          </button>
        </div>
      </div>
    );
  }
  if (phase !== "available" && phase !== "installing") return null;
  const pct = Math.max(0, Math.min(100, Math.round(progress ?? 0)));
  const done = phase === "installing" && pct >= 100;
  const newest = version ?? "the latest version";

  return (
    <div className="update-banner-slot">
      {phase === "available" ? (
        <button
          type="button"
          className="update-banner"
          aria-label={`Update to ${newest}. Installs and restarts the app.`}
          title={`Update to ${newest}`}
          onClick={() => void appUpdate.install()}
        >
          <span className="ub-row" aria-hidden="true">
            <span className="ub-title">Update ready</span>
            <span className="ub-versions">
              {current && (
                <>
                  <span>{`v${current}`}</span>
                  <span className="ub-versions-to">{"to"}</span>
                </>
              )}
              <span className="ub-versions-new">{`v${version ?? ""}`}</span>
            </span>
            <span className="ub-key">Install and restart</span>
          </span>
        </button>
      ) : (
        // Same .update-banner box as the available state, so the swap to the
        // meter changes the contents, never the height.
        <div
          className={`update-banner update-banner-busy${done ? " is-done" : ""}`}
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={done ? "Update installed. Restarting." : "Downloading update"}
        >
          <span className="ub-row" aria-hidden="true">
            {done ? (
              <span className="ub-title">Updated. Restarting…</span>
            ) : (
              <>
                <span className="ub-title">Downloading</span>
                <span
                  className="sc-bar sc-bar-xp ub-meter"
                  style={{ "--p": pct } as React.CSSProperties}
                />
                <span className="ub-pct">{`${pct}%`}</span>
              </>
            )}
          </span>
        </div>
      )}
    </div>
  );
}
