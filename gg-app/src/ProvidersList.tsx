import type { AuthProvider } from "./agent";
import { Icon } from "./Icon";
import { ProviderMark } from "./ProviderMark";
import { setProviderVisible, useHiddenProviders } from "./provider-visibility";
import { Pill, SetRow as Row, SetSection, Switch } from "./settings-ui";
import { groupProviders, type ProviderGroupId } from "./provider-groups";
import type { useProviderTools } from "./useProviderTools";

type Tools = ReturnType<typeof useProviderTools>;
interface Props {
  providers: AuthProvider[];
  tools: Tools;
  localConnected: boolean;
  onOpen: (provider: AuthProvider) => void;
  onOpenLocal: () => void;
  onOpenHfPull: () => void;
}

const ORDER: readonly ProviderGroupId[] = ["us", "jp", "gw", "cn", "other"];

function connection(p: AuthProvider): string {
  if (!p.connected) {
    if (p.reauthRequired) return "Reconnect";
    if (p.methods.includes("oauth"))
      return p.methods.includes("apikey") ? "Sign in or API key" : "Sign in";
    return p.apiKeyVariants?.some((v) => v.kind === "plan") ? "Plan or API key" : "API key";
  }
  const method = p.activeMethod ?? p.connectedMethods?.[0] ?? p.methods[0];
  if (method === "oauth") return p.value === "openai" ? "ChatGPT" : "Subscription";
  return p.apiKeyVariants?.find((v) => v.connected)?.label ?? "API key";
}

function versionLabel(installed: string, update: string | null): string {
  return update && installed !== update ? `v${installed} → v${update}` : `v${installed}`;
}

function ClaudeAction({ tools }: { tools: Tools }) {
  const c = tools.status?.claude;
  if (!c?.supported || c.installed === c.target) return null;
  const action = c.installed ? "Update" : "Install";
  const phase = tools.busy === "install" ? "download" : c.phase;
  if (phase !== "idle" && phase !== "failed") {
    return (
      <span role="status" className="provider-progress">
        {phase === "verify"
          ? "Verifying…"
          : phase === "extract"
            ? "Extracting…"
            : c.percent === null
              ? "Downloading…"
              : `Downloading ${c.percent}%`}
      </span>
    );
  }
  return (
    <>
      {phase === "failed" && <span role="alert">Install failed</span>}
      <Pill
        className="provider-update"
        data-dust="off"
        disabled={!!tools.busy}
        aria-label={`${phase === "failed" ? "Retry installing" : action} Claude Code ${c.target}`}
        onClick={tools.install}
      >
        {phase === "failed" ? "Retry" : action}
      </Pill>
    </>
  );
}

function AccountButton({
  provider: p,
  onOpen,
}: {
  provider: AuthProvider;
  onOpen: Props["onOpen"];
}) {
  return (
    <button
      type="button"
      className="provider-open"
      aria-label={`${p.connected ? "Manage" : "Connect"} ${p.label}`}
      title={`${p.connected ? "Manage" : "Connect"} ${p.label}`}
      onClick={() => onOpen(p)}
    >
      {!p.connected && "Connect"}
      <Icon name="chevr" size={12} />
    </button>
  );
}

export function ProvidersList({
  providers,
  tools,
  localConnected,
  onOpen,
  onOpenLocal,
  onOpenHfPull,
}: Props): React.ReactElement {
  const hidden = useHiddenProviders();
  function visibility(id: string, label: string) {
    return (
      <Switch
        label={`Show in model picker: ${label}`}
        checked={!hidden.has(id)}
        onChange={(visible) => setProviderVisible(id, visible)}
      />
    );
  }
  const groups = groupProviders(providers.filter((p) => p.value !== "huggingface")).sort(
    (a, b) => ORDER.indexOf(a.group.id) - ORDER.indexOf(b.group.id),
  );
  const hf = providers.find((p) => p.value === "huggingface");
  const c = tools.status?.claude;
  const ollama = tools.status?.ollama;
  const claudeVersion = c?.supported && c.installed ? versionLabel(c.installed, c.target) : null;
  return (
    <div className="providers-list">
      {groups.map(({ group, providers: list }) => {
        const on = list.filter((p) => p.connected).length;
        return (
          <SetSection key={group.id} title={group.name} count={`${on} of ${list.length}`}>
            {list.map((p) => (
              <Row
                key={p.value}
                leading={<ProviderMark provider={p.value} size={22} />}
                name={p.label}
                desc={
                  p.value === "anthropic" && claudeVersion ? (
                    <span title={`Claude Code (${connection(p)})`}>{claudeVersion}</span>
                  ) : (
                    connection(p)
                  )
                }
                on={p.connected}
              >
                {p.value === "anthropic" && <ClaudeAction tools={tools} />}
                <AccountButton provider={p} onOpen={onOpen} />
                {p.connected && visibility(p.value, p.label)}
              </Row>
            ))}
          </SetSection>
        );
      })}
      <SetSection title="On your machine">
        <Row
          leading={<ProviderMark provider="local" size={22} />}
          name="Local models"
          desc="Local endpoints"
        >
          <Pill
            aria-label="Set up local models"
            title="Ollama, LM Studio, llama.cpp, vLLM or any OpenAI-compatible endpoint"
            onClick={onOpenLocal}
          >
            Set up
          </Pill>
          {localConnected && visibility("local", "Local models")}
        </Row>
        <Row
          leading={<ProviderMark provider="local" endpoint="Ollama" size={22} />}
          name="Ollama"
          desc={
            !ollama
              ? tools.problem
                ? "Version unavailable"
                : "Local model client"
              : ollama.installed
                ? versionLabel(ollama.installed, ollama.update)
                : ollama.probeFailed
                  ? "Version unavailable"
                  : "Client not found"
          }
        >
          {ollama && (!ollama.installed || ollama.update) && (
            <Pill
              className="provider-update"
              data-dust="off"
              aria-label={ollama.update ? "Update Ollama on ollama.com" : "Download Ollama"}
              onClick={tools.download}
            >
              {ollama.update ? "Update" : "Download"}
              {/* ui-design: keep arrow-link — Settings marks actions that open the browser, unlike GG-managed installs. */}
              <span className="out" aria-hidden="true">
                {"↗"}
              </span>
            </Pill>
          )}
        </Row>
        <Row
          leading={<ProviderMark provider="huggingface" size={22} />}
          name="Hugging Face"
          desc={hf?.connected ? connection(hf) : "Download models to Ollama"}
          on={hf?.connected}
        >
          <Pill aria-label="Browse Hugging Face models" onClick={onOpenHfPull}>
            Browse
          </Pill>
          {hf && <AccountButton provider={hf} onOpen={onOpen} />}
          {hf?.connected && visibility(hf.value, hf.label)}
        </Row>
      </SetSection>
    </div>
  );
}
