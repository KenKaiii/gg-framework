import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { useProviderTools } from "./useProviderTools";
import { theme } from "./theme";
import { authLogout, authStatus, subscribe, type AuthProvider, type SidecarEvent } from "./agent";
import { Dropdown } from "./Dropdown";
import { Pill } from "./settings-ui";
import { Badge } from "./Badge";
import { BackButton } from "./BackButton";
import { ProviderLoginModal } from "./ProviderLoginModal";
import { LocalModelsModal } from "./LocalModelsModal";
import { HfPullModal } from "./HfPullModal";
import { ProviderMark } from "./ProviderMark";
import { ProvidersList } from "./ProvidersList";
import { useSettingsPageReady } from "./settings-ready";

interface Props {
  /**
   * Shown as its own screen, with a header and Back. Omitted inside the
   * Settings screen's AI Providers tab, which supplies both.
   */
  onClose?: () => void;
  headerSlot?: HTMLElement | null;
  setup?: { onRefresh: () => void; disabled: boolean };
}

/**
 * Provider login hub: every supported AI provider, grouped by region
 * (ProvidersList). Selecting one opens a modal that adapts to OAuth, API key,
 * or both. Mirrors `ggcoder login` in the desktop app.
 */
export function LoginScreen({ onClose, setup, headerSlot }: Props): React.ReactElement {
  const [providers, setProviders] = useState<AuthProvider[]>([]);
  const [loading, setLoading] = useState(true);
  // In Settings, skip the "checking providers…" frame: the read is native and fast.
  useSettingsPageReady(!loading);
  const [active, setActive] = useState<AuthProvider | null>(null);
  const [localConnected, setLocalConnected] = useState(false);
  const [localOpen, setLocalOpen] = useState(false);
  // Swapped in place (never stacked) so Escape closes exactly one modal.
  const [hfOpen, setHfOpen] = useState(false);
  const openHfPull = useCallback((): void => {
    setActive(null);
    setLocalOpen(false);
    setHfOpen(true);
  }, []);

  const refreshSource = setup?.onRefresh;
  const tools = useProviderTools(!setup);
  const authSequence = useRef<symbol | null>(null);
  const refresh = useCallback(
    async (notify = true): Promise<void> => {
      const id = Symbol();
      authSequence.current = id;
      const list = await authStatus((connected) => {
        if (authSequence.current === id) setLocalConnected(connected);
      }).catch(() => []);
      if (authSequence.current !== id) return;
      if (notify) refreshSource?.();
      setProviders(list);
      setLoading(false);
      setActive((cur) => (cur ? (list.find((p) => p.value === cur.value) ?? cur) : cur));
    },
    [refreshSource],
  );

  useEffect(() => {
    void refresh(false);
    return () => {
      authSequence.current = null;
    };
  }, [refresh]);

  // ~/.gg/auth.json is shared by every window, so connecting or disconnecting
  // anywhere changes what THIS screen should show. `auth_change` covers both
  // directions (unlike `auth_done`, which only means a login succeeded);
  // without re-reading here the list and the "N connected" badge
  // stay stale until the screen is reopened.
  useEffect(() => {
    const unsub = subscribe((e: SidecarEvent) => {
      if (e.type === "auth_change") void refresh();
    });
    return () => unsub();
  }, [refresh]);

  const [choice, setChoice] = useState("");
  const selected =
    providers.find((p) => p.value === choice) ?? providers.find((p) => p.connected) ?? providers[0];
  const connectedCount = providers.filter((p) => p.connected).length;
  // The provider list is static in Rust, so an empty list after loading means
  // the read failed (authStatus reports failure as []). Say so, with a retry,
  // rather than showing a blank grid.
  const readFailed = !loading && providers.length === 0;
  const reauth = providers.find((p) => p.reauthRequired);

  // Dismissing removes only the dead sign-in, so the notice shows until the user acts.
  const dismissReauth = (provider: AuthProvider): void => {
    void authLogout(provider.value, "legacy")
      .catch(() => undefined)
      .then(() => refresh());
  };

  const connectedBadge =
    loading || readFailed ? null : <Badge>{`${connectedCount} connected`}</Badge>;

  function checkAll() {
    void refresh();
    tools.check();
  }
  const refreshButton = (
    <button
      type="button"
      className="ghost provider-refresh"
      title="Refresh providers and check for updates"
      aria-label="Refresh providers and check for updates"
      disabled={!!tools.busy}
      onClick={checkAll}
    >
      <Icon name="reload" size={16} />
    </button>
  );
  const body = loading ? (
    <div className="picker-empty" style={{ color: theme.textDim }}>
      {"checking providers\u2026"}
    </div>
  ) : readFailed ? (
    <div className="picker-empty" role="alert">
      <span style={{ color: theme.textMuted }}>Couldn't read your AI providers.</span>
      <button type="button" className="btn btn-sm btn-ghost" onClick={() => void refresh()}>
        Try again
      </button>
    </div>
  ) : (
    <>
      {reauth && (
        <div className="login-reauth" role="status">
          <span className="login-reauth-text">
            {reauth.reauthMessage ?? `Your old ${reauth.label} sign-in no longer works.`}
          </span>
          <div className="login-reauth-actions">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => setActive(reauth)}
            >
              Reconnect
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => dismissReauth(reauth)}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
      {setup ? (
        <div className="setup-provider">
          <div className="setup-row">
            {selected && <ProviderMark provider={selected.value} size={20} />}
            <Dropdown
              label="AI provider"
              disabled={setup.disabled}
              value={selected?.value ?? ""}
              options={providers.map((p) => ({ value: p.value, label: p.label }))}
              onChange={setChoice}
            />
            <Pill
              primary={!selected?.connected}
              disabled={setup.disabled}
              onClick={() => selected && setActive(selected)}
            >
              {selected?.connected ? "Manage" : "Connect"}
            </Pill>
          </div>
          <Pill disabled={setup.disabled} onClick={() => setLocalOpen(true)}>
            <Icon name="server" />
            Set up local models
          </Pill>
        </div>
      ) : (
        <ProvidersList
          providers={providers}
          tools={tools}
          localConnected={localConnected}
          onOpen={setActive}
          onOpenLocal={() => setLocalOpen(true)}
          onOpenHfPull={() => setHfOpen(true)}
        />
      )}
    </>
  );

  return (
    <div className={setup ? "setup-login" : onClose ? "picker" : "settings-panel providers-page"}>
      {onClose ? (
        <div className="picker-head" data-tauri-drag-region>
          <BackButton label="Back" onClick={onClose} />
          <span className="picker-title">AI Providers</span>
          {connectedBadge}
          {refreshButton}
        </div>
      ) : null}

      {headerSlot && !setup && createPortal(refreshButton, headerSlot)}
      {!setup && !onClose && headerSlot === undefined && refreshButton}
      {!setup && (tools.problem || tools.busy === "check" || tools.checked) && (
        <div role="status" className="provider-notice">
          {tools.busy === "check" ? (
            "Checking for updates…"
          ) : tools.problem ? (
            <>
              {tools.problem}{" "}
              <Pill onClick={checkAll} disabled={!!tools.busy}>
                Retry
              </Pill>
            </>
          ) : tools.status?.ollama.update ? (
            `Ollama v${tools.status.ollama.update} is available under On your machine.`
          ) : (
            "Update check complete."
          )}
        </div>
      )}
      {onClose ? (
        <div className="login-scroll">
          <p className="cs-note">Use “Show in model picker” to hide models without signing out.</p>
          {body}
        </div>
      ) : (
        body
      )}

      {active && (
        <ProviderLoginModal
          provider={active}
          onClose={() => setActive(null)}
          onChanged={() => void refresh()}
          {...(active.value === "huggingface" ? { onOpenHfPull: openHfPull } : {})}
        />
      )}

      {localOpen && (
        <LocalModelsModal
          onClose={() => {
            setLocalOpen(false);
            void refresh();
          }}
        />
      )}

      {hfOpen && (
        <HfPullModal
          onClose={() => {
            setHfOpen(false);
            void refresh();
          }}
        />
      )}
    </div>
  );
}
