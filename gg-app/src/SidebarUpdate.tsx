import { DecodeText } from "./AsciiDecode";
import type { UpdateInfo } from "./update";

/**
 * The sidebar's foot while an app update is out, in place of the usage line:
 * "Update ready" and the new version, then the download's bar once clicked.
 * A failed install is shown by the workspace's update bar.
 */
export function SidebarUpdate({
  appUpdate,
}: {
  readonly appUpdate: Pick<UpdateInfo, "phase" | "version" | "progress" | "install">;
}): React.ReactElement | null {
  const { phase, version, progress } = appUpdate;
  if (!version || (phase !== "available" && phase !== "installing")) return null;
  const installing = phase === "installing";
  const pct = Math.max(0, Math.min(100, Math.round(progress ?? 0)));
  const done = installing && pct >= 100;
  const label = !installing ? "Update ready" : done ? "Restarting…" : "Updating";
  return (
    <button
      type="button"
      className="side-update"
      data-dust=""
      data-primary="true"
      disabled={installing}
      aria-label={
        !installing
          ? `Update to v${version}. Installs and restarts the app.`
          : done
            ? label
            : `${label} ${pct}%`
      }
      onClick={() => void appUpdate.install()}
    >
      <DecodeText text={label} className="side-update-k" />
      {!installing && <DecodeText text={`v${version}`} className="side-update-v" />}
      {installing && !done && (
        <>
          <span
            className="sc-bar side-update-bar"
            style={{ "--p": pct } as React.CSSProperties}
            aria-hidden="true"
          />
          <span className="side-update-v" aria-hidden="true">{`${pct}%`}</span>
        </>
      )}
    </button>
  );
}
