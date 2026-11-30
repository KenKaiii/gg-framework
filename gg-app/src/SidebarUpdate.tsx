import { openUrl } from "./agent";
import { DecodeText } from "./AsciiDecode";
import type { UpdateInfo } from "./update";

const RELEASES_URL = "https://github.com/KenKaiii/gg-framework/releases/latest";

/**
 * The sidebar's foot while an app update is out, in place of the usage line:
 * "Update ready" and the new version, then the download's bar once clicked.
 * It's the app's one update control in a workspace, so a failed install says
 * so here, with Retry and the manual download.
 */
export function SidebarUpdate({
  appUpdate,
}: {
  readonly appUpdate: Pick<UpdateInfo, "phase" | "version" | "progress" | "install"> &
    Partial<Pick<UpdateInfo, "error">>;
}): React.ReactElement | null {
  const { phase, version, progress } = appUpdate;
  // Hiding a failed install read as "nothing happened".
  if (phase === "error" && version) {
    return (
      <div className="side-update-failed" role="alert">
        <button
          type="button"
          className="side-update"
          data-failed=""
          title={appUpdate.error ?? undefined}
          aria-label={`Update to v${version} failed. Retry`}
          onClick={() => void appUpdate.install()}
        >
          <span className="side-update-k">Update failed</span>
          <span className="side-update-v">Retry</span>
        </button>
        <button
          type="button"
          className="side-update side-update-manual"
          data-failed=""
          title="Download the latest release from GitHub"
          aria-label="Download the update manually"
          onClick={() => void openUrl(RELEASES_URL).catch(() => {})}
        >
          Download
        </button>
      </div>
    );
  }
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
