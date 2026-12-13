import { useAppVersion } from "./useAppVersion";
import { openWhatsNewWindow } from "./agent";
import type { UpdateInfo } from "./update";

export function HomeLead({ appUpdate }: { readonly appUpdate: UpdateInfo }): React.ReactElement {
  const version = useAppVersion();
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
          className="key key-sm update-key"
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
