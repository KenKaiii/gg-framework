import { useEffect, useState } from "react";
import { getSubscriptionUsage } from "./agent";
import type {
  SubscriptionUsageProvider,
  SubscriptionUsageProviderSnapshot,
  SubscriptionUsageWindow,
} from "./agent";
import { compactResetLabel, fullResetLabel } from "./usage-display";

function supportedProvider(provider: string): provider is SubscriptionUsageProvider {
  return provider === "anthropic" || provider === "moonshot";
}

function shortWindowLabel(window: SubscriptionUsageWindow): string {
  if (window.kind === "weekly") return "week";
  return window.label.replace(/-hour$/i, "h").replace(/\s+/g, "");
}

/** Each provider's last reading, so switching to a session on another provider shows it at once. */
const lastSnapshots = new Map<string, SubscriptionUsageProviderSnapshot>();

/**
 * The current provider's subscription usage (5-hour and weekly windows), kept
 * fresh while the window has focus. Null when the provider has no quota to
 * show, isn't connected, or the last fetch failed with nothing to fall back on.
 */
export function useSubscriptionUsage(nextProvider: string): {
  snapshot: SubscriptionUsageProviderSnapshot | null;
  now: number;
  pending: boolean;
  failed: boolean;
} {
  // A session switch blanks the provider while the next one loads: keep the
  // last one, so the meter doesn't drop out and redraw on every switch.
  const [currentProvider, setCurrentProvider] = useState(nextProvider);
  if (nextProvider && nextProvider !== currentProvider) setCurrentProvider(nextProvider);
  const [snapshot, setSnapshot] = useState<SubscriptionUsageProviderSnapshot | null>(
    () => lastSnapshots.get(currentProvider) ?? null,
  );
  const [now, setNow] = useState(() => Date.now());
  const [read, setRead] = useState<{ provider: string; failed: boolean } | null>(null);

  useEffect(() => {
    setSnapshot((previous) =>
      previous?.provider === currentProvider
        ? previous
        : (lastSnapshots.get(currentProvider) ?? null),
    );
  }, [currentProvider]);

  useEffect(() => {
    if (!supportedProvider(currentProvider)) return;
    let disposed = false;
    let latest = 0;
    const refresh = async (): Promise<void> => {
      const request = ++latest;
      try {
        const response = await getSubscriptionUsage(currentProvider);
        if (disposed || latest !== request) return;
        setNow(Date.now());
        setRead({ provider: currentProvider, failed: !!response.error });
        // Keep the last good snapshot when a refresh comes back unusable while
        // still connected; a disconnect clears it.
        const usable = response.connected && !response.error && response.windows.length > 0;
        if (usable || !response.connected) {
          lastSnapshots.set(currentProvider, response);
          setSnapshot(response);
        }
      } catch {
        if (!disposed && latest === request) setRead({ provider: currentProvider, failed: true });
      }
    };
    void refresh();
    const refreshTimer = window.setInterval(() => {
      if (document.hasFocus()) void refresh();
    }, 10_000);
    const clockTimer = window.setInterval(() => setNow(Date.now()), 30_000);
    window.addEventListener("focus", refresh);
    return () => {
      disposed = true;
      window.clearInterval(refreshTimer);
      window.clearInterval(clockTimer);
      window.removeEventListener("focus", refresh);
    };
  }, [currentProvider]);

  const usable =
    supportedProvider(currentProvider) &&
    snapshot?.provider === currentProvider &&
    snapshot.connected &&
    !snapshot.error;
  return {
    snapshot: usable ? snapshot : null,
    now,
    pending: read?.provider !== currentProvider,
    failed: read?.provider === currentProvider && read.failed,
  };
}

export function TitleUsageMeter({ currentProvider }: { currentProvider: string }) {
  const { snapshot, now } = useSubscriptionUsage(currentProvider);
  const [selection, setSelection] = useState<{
    provider: string;
    kind: "current" | "weekly";
  }>({ provider: currentProvider, kind: "current" });
  const windowKind = selection.provider === currentProvider ? selection.kind : "current";

  if (!snapshot) return null;

  const selectedWindow =
    snapshot.windows.find((window) => window.kind === windowKind) ?? snapshot.windows[0];
  if (!selectedWindow) return null;

  const canToggle = snapshot.windows.some((window) => window.kind !== selectedWindow.kind);
  const percent = Math.min(100, Math.max(0, selectedWindow.usedPercent));
  const roundedPercent = Math.round(percent);
  const reset = compactResetLabel(selectedWindow.resetsAt, now);
  const nextKind = selectedWindow.kind === "current" ? "weekly" : "current";
  // `stale` means the sidecar is replaying its last good snapshot because the
  // provider's quota endpoint is failing (usually a 429). The bar deliberately
  // stays put rather than flickering out, so say so on hover instead of
  // presenting old numbers as live ones.
  const title = [
    `${selectedWindow.label} usage · ${roundedPercent}% used`,
    `${snapshot.displayName} · ${fullResetLabel(selectedWindow.resetsAt, now)}`,
    snapshot.stale ? "Last known: usage is temporarily unavailable" : "",
    canToggle ? `Click for ${nextKind} usage` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <button
      className={`title-usage-meter${snapshot.stale ? " is-stale" : ""}`}
      type="button"
      title={title}
      data-tip="split"
      aria-label={title}
      aria-pressed={selectedWindow.kind === "weekly"}
      // A provider can report a single window (Codex commonly returns
      // weekly-only). There is nothing to switch to then, so mark the control
      // non-interactive: that drops the pointer/hover affordance and suppresses
      // the global UI click sound, which otherwise cues a press that does
      // nothing. `aria-disabled` rather than `disabled` keeps the usage tooltip
      // reachable on hover.
      aria-disabled={!canToggle}
      onClick={() => canToggle && setSelection({ provider: currentProvider, kind: nextKind })}
    >
      <span className="title-usage-window">{shortWindowLabel(selectedWindow)}</span>
      <span className="title-usage-track" aria-hidden="true">
        <span className="title-usage-fill" style={{ width: `${percent}%` }} />
        <span className="title-usage-particles">
          {Array.from({ length: 5 }, (_, index) => (
            <span className="title-usage-particle" key={index} />
          ))}
        </span>
      </span>
      <span className="title-usage-reset">{reset}</span>
    </button>
  );
}
