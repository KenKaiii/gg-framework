import { useCallback, useEffect, useId, useRef, useState } from "react";
import { exitModal } from "./modal-exit";
import { Modal } from "./Modal";
import { ProviderMark } from "./ProviderMark";
import { ModalDismissButton } from "./modal-embed";
import {
  Choice,
  Field,
  FormActions,
  FormField,
  LinkPill,
  Pill,
  SetNote,
  SetRow,
  Val,
} from "./settings-ui";
import {
  openUrl,
  authApiKey,
  authOAuthStart,
  authOAuthCode,
  authLogout,
  authSetBaseUrl,
  openRouterCatalog,
  subscribe,
  type AuthProvider,
  type AuthMethod,
  type SidecarEvent,
} from "./agent";

function defaultVariantKey(provider: AuthProvider): string | undefined {
  return provider.apiKeyVariants?.[0]?.key;
}

/** "in 3h" / "in 12m" — how long OAuth stays sidelined, not an absolute stamp. */
function untilLabel(epochMs: number): string {
  const mins = Math.max(1, Math.round((epochMs - Date.now()) / 60_000));
  if (mins < 60) return `${mins}m`;
  return `${Math.round(mins / 60)}h`;
}

const CHATGPT_USAGE_URL = "https://chatgpt.com/settings/usage";
const CHATGPT_WELCOMED_KEY = "gg-chatgpt-plan-welcomed";

/** True once the first-sign-in ChatGPT plan notice was shown on this machine. */
function chatgptWelcomed(): boolean {
  try {
    return localStorage.getItem(CHATGPT_WELCOMED_KEY) === "1";
  } catch {
    return true;
  }
}

function rememberChatgptWelcomed(): void {
  try {
    localStorage.setItem(CHATGPT_WELCOMED_KEY, "1");
  } catch {
    // Storage unavailable: the notice may show once more, which is harmless.
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

interface Props {
  provider: AuthProvider;
  onClose: () => void;
  /** Called after a successful connect/disconnect so the list can refresh. */
  onChanged: () => void;
  /** Hugging Face only: opens the search-and-pull modal for local models. */
  onOpenHfPull?: () => void;
}

/**
 * Per-provider login modal. Adapts to the provider's supported methods: a
 * method picker when both OAuth and API key are available, an API-key input,
 * or the interactive OAuth flow (opens the browser, collects a pasted code when
 * the provider needs one). Mirrors `ggcoder login`.
 */
export function ProviderLoginModal({
  provider: current,
  onClose: remove,
  onChanged,
  onOpenHfPull,
}: Props): React.ReactElement {
  const dialogRef = useRef<HTMLDivElement>(null);
  // The account refresh can turn Connect into Manage while the dialog is leaving.
  const [leaving, setLeaving] = useState<AuthProvider | null>(null);
  const provider = leaving ?? current;
  const onClose = useCallback(() => {
    if (!dialogRef.current || dialogRef.current.inert) return;
    setLeaving(provider);
    exitModal(dialogRef.current, remove);
  }, [provider, remove]);
  const single = provider.methods.length === 1 ? provider.methods[0] : null;
  const [method, setMethod] = useState<AuthMethod | null>(single);
  const [apiKey, setApiKey] = useState("");
  const [variantKey, setVariantKey] = useState<string | undefined>(() =>
    defaultVariantKey(provider),
  );
  const [code, setCode] = useState("");
  const [needCode, setNeedCode] = useState(false);
  const [codePrompt, setCodePrompt] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // This window started the sign-in (auth_done reaches every window).
  const startedSignIn = useRef(false);
  // OpenAI asks apps to confirm plan use once, after the first ChatGPT sign-in.
  const [planWelcome, setPlanWelcome] = useState(false);
  const [baseUrl, setBaseUrl] = useState(provider.currentBaseUrl ?? "");
  // Only OpenRouter syncs a catalog today; `null` = not checked yet.
  const syncsCatalog = provider.allowCustomBaseUrl === true && provider.value === "openrouter";
  const [catalog, setCatalog] = useState<{ synced: boolean; count: number } | null>(null);
  // The Models row waits for the first read, so it never shows the wrong list first.
  const [catalogRead, setCatalogRead] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const apiKeyId = useId();
  const baseUrlId = useId();
  const codeId = useId();
  const keyTypeId = useId();

  useEffect(() => {
    if (leaving || !syncsCatalog || !provider.connected) return;
    let cancelled = false;
    void openRouterCatalog("status")
      .then((s) => {
        if (!cancelled) setCatalog(s);
      })
      .catch(() => {
        // The note simply stays hidden; Sync still works.
      })
      .finally(() => {
        if (!cancelled) setCatalogRead(true);
      });
    return () => {
      cancelled = true;
    };
  }, [syncsCatalog, provider.connected, leaving]);

  // Listen for OAuth progress events while this modal is open.
  useEffect(() => {
    if (leaving) return;
    const unsub = subscribe((e: SidecarEvent) => {
      const d = e.data as Record<string, unknown>;
      switch (e.type) {
        case "auth_url":
          setStatus("Opening your browser to continue…");
          void openUrl(String(d.url ?? ""));
          break;
        case "auth_status":
          setStatus(String(d.message ?? ""));
          break;
        case "auth_need_code":
          setNeedCode(true);
          setCodePrompt(String(d.message ?? "Paste the code from the browser:"));
          setStatus(null);
          break;
        case "auth_done":
          if (d.provider === provider.value) {
            onChanged();
            if (provider.value === "openai" && startedSignIn.current && !chatgptWelcomed()) {
              setBusy(false);
              rememberChatgptWelcomed();
              setPlanWelcome(true);
              return;
            }
            onClose();
          }
          break;
        case "auth_error":
          if (d.provider === provider.value) {
            setBusy(false);
            setNeedCode(false);
            setError(String(d.message ?? "Login failed"));
            setStatus(null);
          }
          break;
      }
    });
    return () => unsub();
  }, [provider.value, onChanged, onClose, leaving]);

  async function submitApiKey(): Promise<void> {
    if (!apiKey.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await authApiKey(
        provider.value,
        apiKey.trim(),
        variantKey,
        provider.allowCustomBaseUrl ? baseUrl.trim() : undefined,
      );
      onChanged();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  async function saveBaseUrl(): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await authSetBaseUrl(provider.value, baseUrl);
      // A synced list describes the old endpoint; fall back until re-synced.
      if (catalog?.synced) setCatalog(await openRouterCatalog("reset"));
      setStatus(
        syncsCatalog
          ? "Base URL saved. Sync models to list what this endpoint serves."
          : "Base URL saved.",
      );
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function syncModels(reset = false): Promise<void> {
    if (syncing) return;
    setSyncing(true);
    setError(null);
    setStatus(null);
    try {
      const result = await openRouterCatalog(reset ? "reset" : "sync");
      setCatalog(result);
      setStatus(
        reset
          ? "Using the built-in model list."
          : `Synced ${result.count} model${result.count === 1 ? "" : "s"} from ${hostOf(result.baseUrl)}` +
              (result.skipped ? ` (${result.skipped} without tool calling left out).` : "."),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
    }
  }

  // `account: "new"` registers another ChatGPT account or workspace, and may
  // replace a sign-in that is still waiting on the browser.
  async function startOAuth(account?: "new"): Promise<void> {
    if (busy && account !== "new") return;
    setBusy(true);
    setError(null);
    setNeedCode(false);
    setStatus("Starting login…");
    startedSignIn.current = true;
    try {
      if (account) await authOAuthStart(provider.value, { account });
      else await authOAuthStart(provider.value);
    } catch (e) {
      startedSignIn.current = false;
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  async function submitCode(): Promise<void> {
    if (!code.trim()) return;
    setStatus("Verifying…");
    setNeedCode(false);
    try {
      await authOAuthCode(code.trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  // `method` omitted disconnects the provider entirely; passing one drops just
  // that credential, so a spent API key can go without signing out of the
  // subscription (and vice versa).
  async function disconnect(scope?: AuthMethod): Promise<void> {
    if (busy) return;
    setBusy(true);
    try {
      await authLogout(provider.value, scope);
      onChanged();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  const apiKeyLabel = provider.apiKeyLabel ?? provider.label;
  const baseUrlChanged =
    provider.allowCustomBaseUrl === true &&
    baseUrl.trim().replace(/\/+$/, "") !== (provider.currentBaseUrl ?? "");
  // A connected key can move to another endpoint without being pasted again.
  const savesBaseUrlOnly = provider.connected && !apiKey.trim() && baseUrlChanged;
  const connectedMethods = provider.connectedMethods ?? [];
  const guidance = provider.methodGuidance ?? [];

  // What this key bills: the chosen variant's line, or the provider's own
  // guidance (e.g. GLM's Coding Plan can't be used here).
  const variants = provider.apiKeyVariants ?? [];
  const variant = variants.find((v) => v.key === variantKey);
  const keyGuidance = guidance.find((g) => g.method === "apikey");
  const oauthGuidance = guidance.find((g) => g.method === "oauth");
  const variantHint = variants.length > 1 ? variant?.billing : undefined;
  const keyHint =
    variants.length <= 1 && single
      ? [keyGuidance?.billing, keyGuidance?.when].filter(Boolean).join(" ")
      : "";

  if (planWelcome) {
    return (
      <Modal
        title="You're using your ChatGPT plan"
        onClose={onClose}
        dialogRef={dialogRef}
        animateDismiss={false}
      >
        <SetNote>
          Eligible requests in GG Coder now use your ChatGPT plan. You can review usage and set a
          limit for GG Coder in ChatGPT settings.
        </SetNote>
        <FormActions>
          <LinkPill href={CHATGPT_USAGE_URL}>Manage usage</LinkPill>
          <Pill primary autoFocus onClick={onClose}>
            Got it
          </Pill>
        </FormActions>
      </Modal>
    );
  }

  return (
    <Modal
      title={
        <>
          <ProviderMark provider={provider.value} size={22} />
          <span className="provider-identity">
            {`${provider.connected ? "Manage" : "Connect"} ${provider.label}`}
            {provider.description && <small>{provider.description}</small>}
          </span>
        </>
      }
      onClose={onClose}
      dialogRef={dialogRef}
      animateDismiss={false}
      className="provider-modal"
    >
      {/* Method picker — only when the provider supports both. Each option spells
          out what it bills against and when to pick it, because the choice is not
          cosmetic: subscription vs. metered credits. Both can be connected at
          once, so each row also shows its own state and its own disconnect. */}
      {!single && !method && (
        <>
          {provider.oauthExhaustedUntil !== undefined && (
            <SetNote tone="ask">
              {`Subscription usage is out for ~${untilLabel(provider.oauthExhaustedUntil)} — requests are using the ${apiKeyLabel} API key until it resets.`}
            </SetNote>
          )}
          {/* Focus starts on the list, not a ring on its first Disconnect;
              Tab moves on to the rows' keys. */}
          <div tabIndex={-1} data-modal-initial-focus className="provider-options">
            {(guidance.length > 0
              ? guidance
              : provider.methods.map((m) => ({
                  method: m,
                  label: m === "oauth" ? "Sign in" : `${apiKeyLabel} API key`,
                  billing: "",
                  when: "",
                  requires: undefined as string | undefined,
                }))
            ).map((g) => {
              const isConnected = connectedMethods.includes(g.method);
              const isActive = provider.activeMethod === g.method;
              // One short line per option: what it bills. The rest shows once
              // it's picked.
              const desc = g.billing;
              return (
                <SetRow key={g.method} name={g.label} desc={desc || undefined} on={isConnected}>
                  {/* Which one runs only needs saying when both are connected. */}
                  {isConnected &&
                    connectedMethods.length > 1 &&
                    (isActive ? <Val tone="ok">In use</Val> : <Val>Standby</Val>)}
                  {isConnected && (
                    <Pill
                      className="provider-disconnect"
                      disabled={busy}
                      onClick={() => void disconnect(g.method)}
                    >
                      Disconnect
                    </Pill>
                  )}
                  <Pill primary={!isConnected} onClick={() => setMethod(g.method)}>
                    {isConnected ? "Replace" : "Connect"}
                  </Pill>
                </SetRow>
              );
            })}
          </div>
          {provider.priorityNote && <SetNote>{provider.priorityNote}</SetNote>}
        </>
      )}

      {/* API key entry. */}
      {method === "apikey" && (
        <>
          {variants.length > 1 && (
            <FormField label="Key type" labelId={keyTypeId} hint={variantHint}>
              <Choice
                label="Key type"
                value={variantKey ?? ""}
                options={variants.map((v) => [v.key, v.label] as const)}
                onChange={setVariantKey}
              />
            </FormField>
          )}
          <FormField
            label={`${apiKeyLabel} API key`}
            htmlFor={apiKeyId}
            hint={keyHint || undefined}
          >
            <Field
              id={apiKeyId}
              wide
              value={apiKey}
              type="password"
              placeholder="Paste your API key"
              data-modal-initial-focus
              autoFocus={!single}
              onChange={(e) => setApiKey(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void submitApiKey();
              }}
            />
          </FormField>
          {provider.allowCustomBaseUrl && (
            <FormField label="API base URL" optional htmlFor={baseUrlId}>
              <Field
                id={baseUrlId}
                wide
                value={baseUrl}
                aria-label="API base URL"
                inputMode="url"
                placeholder={provider.defaultBaseUrl ?? "https://"}
                onChange={(e) => setBaseUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  if (savesBaseUrlOnly) void saveBaseUrl();
                  else void submitApiKey();
                }}
              />
            </FormField>
          )}
          {syncsCatalog && provider.connected && catalogRead && (
            <SetRow
              name="Models"
              desc={
                catalog?.synced
                  ? `Model list synced from the endpoint (${catalog.count}).`
                  : "Using the built-in model list."
              }
            >
              {catalog?.synced && !syncing && (
                <Pill onClick={() => void syncModels(true)}>Use built-in list</Pill>
              )}
              <Pill disabled={syncing || busy} onClick={() => void syncModels()}>
                {syncing ? "Syncing\u2026" : "Sync models"}
              </Pill>
            </SetRow>
          )}
        </>
      )}

      {/* OAuth flow. */}
      {method === "oauth" && (
        <>
          {!busy && !status && (
            <SetNote>
              {[`You'll sign in to ${provider.label} in your browser.`, oauthGuidance?.when]
                .filter(Boolean)
                .join(" ")}
            </SetNote>
          )}
          {/* Each ChatGPT registration is bound to one account and workspace;
              picking another in OpenAI's page ends on its "only available to
              members of its workspace" error, with no way back to the app. */}
          {provider.value === "openai" && (
            <SetRow
              name={
                busy || needCode
                  ? "ChatGPT says the app is only for another workspace?"
                  : "Switching ChatGPT accounts or workspaces?"
              }
            >
              <Pill onClick={() => void startOAuth("new")}>
                Use a different account or workspace
              </Pill>
            </SetRow>
          )}
          {needCode && (
            <FormField label={codePrompt} htmlFor={codeId}>
              <Field
                id={codeId}
                wide
                value={code}
                placeholder="Paste the code or callback URL"
                autoFocus
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void submitCode();
                }}
              />
            </FormField>
          )}
        </>
      )}

      {status && <SetNote>{status}</SetNote>}
      {error && <SetNote tone="bad">{error}</SetNote>}

      {/* Hugging Face is the one provider with a local twin: same Hub, run on
          your machine via Ollama instead of the hosted router. Offer it here so
          people who came looking for open weights find the download path. */}
      {onOpenHfPull && (
        <SetRow
          name="Want to run a model locally instead?"
          desc="Search Hugging Face and download with Ollama"
        >
          <Pill aria-label="Search Hugging Face and download with Ollama" onClick={onOpenHfPull}>
            Browse
          </Pill>
        </SetRow>
      )}

      <FormActions>
        {/* While the option rows show, each has its own Disconnect; the footer
            only adds "Disconnect both". */}
        {provider.connected && (single || method || connectedMethods.length > 1) && (
          <Pill
            className="lead provider-disconnect"
            disabled={busy}
            onClick={() => void disconnect()}
          >
            {/* Dual-auth providers get per-method disconnects in the picker rows;
                this one is the blunt "remove everything" action, so say so when
                there are two credentials to remove. */}
            {connectedMethods.length > 1 ? "Disconnect both" : "Disconnect"}
          </Pill>
        )}
        {/* Picking a method is not a one-way door — let the user back out to the
            comparison instead of closing and reopening the modal. */}
        {!single && method && !busy && !needCode && (
          <Pill onClick={() => setMethod(null)}>Back</Pill>
        )}
        <ModalDismissButton onClick={onClose} animateDismiss={false}>
          {needCode || busy ? "Cancel" : "Close"}
        </ModalDismissButton>
        {method === "apikey" &&
          (savesBaseUrlOnly ? (
            <Pill primary disabled={busy} onClick={() => void saveBaseUrl()}>
              {busy ? "Saving…" : "Save base URL"}
            </Pill>
          ) : (
            <Pill primary disabled={!apiKey.trim() || busy} onClick={() => void submitApiKey()}>
              {busy
                ? "Connecting…"
                : connectedMethods.includes("apikey")
                  ? "Replace key"
                  : "Connect"}
            </Pill>
          ))}
        {method === "oauth" && needCode && (
          <Pill primary disabled={!code.trim()} onClick={() => void submitCode()}>
            Submit
          </Pill>
        )}
        {method === "oauth" && !needCode && (
          <Pill primary disabled={busy} onClick={() => void startOAuth()}>
            {/* OpenAI's sign-in button must read "Continue with ChatGPT". */}
            {busy ? "Waiting…" : provider.value === "openai" ? "Continue with ChatGPT" : "Continue"}
          </Pill>
        )}
      </FormActions>
    </Modal>
  );
}
