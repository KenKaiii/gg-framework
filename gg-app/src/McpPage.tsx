import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import { open } from "@tauri-apps/plugin-dialog";
import { useSettingsPageReady } from "./settings-ready";
import {
  Choice,
  Field,
  Pill,
  SetActions,
  SetRow,
  SetSection,
  SetWide,
  TextArea,
  Val,
} from "./settings-ui";
import {
  openUrl,
  listMcpServers,
  addMcpServer,
  removeMcpServer,
  loginMcpServer,
  listMcpImportSources,
  importMcpServers,
  subscribe,
  type McpAddedServer,
  type McpImportSource,
  type McpServerRow,
  type SidecarEvent,
} from "./agent";
import { toast, type ToastTone } from "./toast";
import { RowsSkeleton } from "./Skeleton";

/**
 * Settings → MCP, mirroring `ggcoder mcp`. Lists configured servers with live
 * connection status + tool counts, adds them from whatever a server's docs hand
 * the user (a `claude mcp add …` line, docs JSON, an install link, a URL or a
 * launch command), imports ones other apps already have, and removes them.
 *
 * Scope: Global writes to ~/.gg/mcp.json (all sessions). Project writes to a
 * chosen project's `.gg/mcp.json`; a project field appears when Project is
 * chosen, since the page has no project of its own. Open windows load
 * an added/removed server right away (the sidecar syncs every session).
 */
/** Most hidden-tool lines shown under a row; the rest are counted. */
const MAX_NOTE_LINES = 3;

function connectionError(raw?: string): string {
  const message = raw?.trim().split("\n", 1)[0]?.trim();
  if (!message) return "Not connected";
  const status = /^SSE error: Non-200 status code \((\d{3})\)$/i.exec(message)?.[1];
  if (status === "405") return "The server rejected the request (HTTP 405). Check the MCP URL.";
  if (status) return `The SSE connection failed (HTTP ${status}).`;
  if (/^(?:fetch failed|failed to fetch|connect ECONNREFUSED\b.*)$/i.test(message)) {
    return "Couldn’t reach the server. Check that it’s running.";
  }
  return message;
}

function McpServerDescription({ server }: { server: McpServerRow }): React.ReactElement {
  const summary = server.ok
    ? plural(server.toolCount, "tool")
    : server.requiresAuth
      ? "Requires login"
      : connectionError(server.error);
  const detail =
    !server.ok && !server.requiresAuth ? server.error?.trim().split("\n", 1)[0] : undefined;
  const hidden = (server.warning ?? "")
    .split("\n")
    .map((line) => line.replace(` from server "${server.name}"`, "").trim())
    .filter(Boolean);
  return (
    <span className="mcp-notes">
      <span
        className={/^blocked/i.test(summary) ? "mcp-warning" : undefined}
        title={detail !== summary ? detail : undefined}
      >
        {summary}
      </span>
      {hidden.slice(0, MAX_NOTE_LINES).map((line, i) => (
        <span className="mcp-warning" key={i}>
          {line}
        </span>
      ))}
      {hidden.length > MAX_NOTE_LINES && (
        <span>and {hidden.length - MAX_NOTE_LINES} more hidden</span>
      )}
    </span>
  );
}

const PLACEHOLDER = [
  "claude mcp add --transport http notion https://mcp.notion.com/mcp",
  "npx -y @upstash/context7-mcp",
  '{ "mcpServers": { … } }',
].join("\n");

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** One toast for a paste or an import, however many servers it saved. */
export function addedSummary(results: McpAddedServer[]): { text: string; tone: ToastTone } {
  const saved = results.filter((r) => r.ok);
  const failed = results.filter((r) => !r.ok);
  const failNote = failed.length
    ? `Couldn't add ${failed.map((f) => `"${f.name}"`).join(", ")}: ${failed[0]?.error ?? "unknown error"}`
    : "";
  if (saved.length === 0) return { text: failNote || "Nothing was added.", tone: "error" };
  if (saved.length === 1 && failed.length === 0) {
    const r = saved[0]!;
    if (r.connected)
      return { text: `Added "${r.name}" — ${plural(r.toolCount, "tool")}.`, tone: "success" };
    if (r.requiresAuth)
      return { text: `Added "${r.name}". Click "Sign in" to connect.`, tone: "info" };
    return {
      text: `Saved "${r.name}". ${r.error ? connectionError(r.error) : "Not connected."}`,
      tone: "warning",
    };
  }
  const needAuth = saved.filter((r) => !r.connected && r.requiresAuth).length;
  const down = saved.filter((r) => !r.connected && !r.requiresAuth).length;
  const notes = [
    needAuth ? `${needAuth} need${needAuth === 1 ? "s" : ""} "Sign in".` : "",
    down ? `${down} not connected.` : "",
    failNote,
  ].filter(Boolean);
  return {
    text: [`Added ${saved.map((r) => `"${r.name}"`).join(", ")}.`, ...notes].join(" "),
    tone: needAuth === 0 && down === 0 && failed.length === 0 ? "success" : "warning",
  };
}

function sourceKey(s: McpImportSource): string {
  return `${s.app}:${s.name}`;
}

export function McpPage(): React.ReactElement {
  const [{ servers, listCwd }, setList] = useState<{ servers: McpServerRow[]; listCwd?: string }>({
    servers: [],
  });
  const listRequest = useRef(0);
  const sourceRequest = useRef(0);
  const [loading, setLoading] = useState<"list" | "refresh" | null>("list");
  // In Settings, show the list rather than a frame of skeleton when it's quick.
  useSettingsPageReady(!loading);
  // The last list request failed; shown instead of "No MCP's configured".
  const [loadError, setLoadError] = useState(false);
  const [line, setLine] = useState("");
  const [scope, setScope] = useState<"global" | "project">("global");
  const [projectPath, setProjectPath] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const targetCwd = scope === "project" ? projectPath : undefined;
  const selectedCwd = useRef(targetCwd);
  // Name of the server currently mid-login (disables its button + shows status).
  const [loggingIn, setLoggingIn] = useState<string | null>(null);
  // Servers other apps already have, offered for import.
  const [sources, setSources] = useState<McpImportSource[]>([]);
  // The source being imported (its key), "all", or null.
  const [importing, setImporting] = useState<string | null>(null);

  const loadSources = useCallback(async (cwd?: string): Promise<void> => {
    if (cwd !== selectedCwd.current) return;
    const request = ++sourceRequest.current;
    try {
      const items = await listMcpImportSources(cwd);
      if (request === sourceRequest.current) setSources(items);
    } catch {
      // Optional extra: the section just stays hidden.
      if (request === sourceRequest.current) setSources([]);
    }
  }, []);

  const refresh = useCallback(
    async (cwd?: string, mode: "list" | "refresh" = "list"): Promise<void> => {
      if (cwd !== selectedCwd.current || cwd === "") return;
      const request = ++listRequest.current;
      setLoading(mode);
      try {
        const rows = await listMcpServers(cwd);
        if (request !== listRequest.current) return;
        // Bind destructive controls to the same project as the rows, never a pending request.
        setList({ servers: rows, listCwd: cwd });
        setLoadError(false);
      } catch (e) {
        if (request !== listRequest.current) return;
        setLoadError(true);
        throw e;
      } finally {
        if (request === listRequest.current) setLoading(null);
      }
    },
    [],
  );

  // Stream OAuth login progress for remote MCP servers. `mcp_auth_url` opens the
  // system browser; done/error give the user clear feedback and refresh the list
  // so a freshly-authorized server flips to connected.
  useEffect(() => {
    const unsub = subscribe((e: SidecarEvent) => {
      const d = e.data as Record<string, unknown>;
      const name = String(d.name ?? "");
      switch (e.type) {
        case "mcp_auth_url":
          toast(`Opening your browser to sign in to "${name}"\u2026`, "info");
          void openUrl(String(d.url ?? ""));
          break;
        case "mcp_auth_done": {
          setLoggingIn(null);
          const tools = Number(d.toolCount ?? 0);
          toast(`Signed in to "${name}" \u2014 ${tools} tools.`, "success");
          void refresh(listCwd).catch(() => {});
          break;
        }
        case "mcp_auth_error":
          setLoggingIn(null);
          toast(`Login failed for "${name}": ${String(d.message ?? "unknown error")}`, "error");
          break;
      }
    });
    return () => unsub();
  }, [refresh, listCwd]);

  async function chooseProject(): Promise<void> {
    const picked = await open({ directory: true, multiple: false, title: "Project folder" });
    if (typeof picked === "string") setProjectPath(picked);
  }

  // Re-list when the selected project changes (project servers differ per project).
  useEffect(() => {
    selectedCwd.current = targetCwd;
    setSources([]);
    if (targetCwd === "") {
      ++listRequest.current;
      ++sourceRequest.current;
      setLoading(null);
      setLoadError(false);
      return;
    }
    void refresh(targetCwd).catch(() => {});
    void loadSources(targetCwd);
  }, [targetCwd, refresh, loadSources]);

  async function add(): Promise<void> {
    const trimmed = line.trim();
    if (!trimmed || busy) return;
    if (scope === "project" && !projectPath) {
      toast("Enter or pick a project path first.", "warning");
      return;
    }
    setBusy(true);
    try {
      const result = await addMcpServer(trimmed, scope, targetCwd);
      setLine("");
      const { text, tone } = addedSummary(result.added ?? [{ ...result, ok: true }]);
      toast(text, tone);
      await Promise.all([refresh(targetCwd), loadSources(targetCwd)]);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setBusy(false);
    }
  }

  async function importServers(items: McpImportSource[], key: string): Promise<void> {
    if (importing || items.length === 0) return;
    if (scope === "project" && !projectPath) {
      toast("Enter or pick a project path first.", "warning");
      return;
    }
    setImporting(key);
    try {
      const results = await importMcpServers(
        items.map((i) => ({ app: i.app, name: i.name })),
        scope,
        targetCwd,
      );
      const { text, tone } = addedSummary(results);
      toast(text, tone);
      await Promise.all([refresh(targetCwd), loadSources(targetCwd)]);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setImporting(null);
    }
  }

  async function signIn(name: string, rowScope: "global" | "project"): Promise<void> {
    if (loggingIn) return;
    setLoggingIn(name);
    try {
      await loginMcpServer(name, rowScope, rowScope === "project" ? listCwd : undefined);
      // Outcome arrives via the mcp_auth_* events above.
    } catch (e) {
      setLoggingIn(null);
      toast(e instanceof Error ? e.message : String(e), "error");
    }
  }

  async function remove(name: string, rowScope: "global" | "project"): Promise<void> {
    try {
      const { removed } = await removeMcpServer(
        name,
        rowScope,
        rowScope === "project" ? listCwd : undefined,
      );
      if (removed) {
        toast(`Removed "${name}".`, "success");
        await Promise.all([refresh(listCwd), loadSources(listCwd)]);
      } else {
        toast(`No "${name}" found.`, "warning");
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    }
  }

  // Only show servers for the selected scope — loadServers merges global +
  // project, so without this a project-scoped row could surface in the Global
  // view and its delete would have no project cwd to target. The toggle selects
  // which scope you're managing.
  const visible = listCwd === targetCwd ? servers.filter((s) => s.scope === scope) : [];

  const status = (s: McpServerRow): React.ReactElement =>
    s.ok ? (
      <Val glyph={"\u2713"} tone="ok">
        Ready
      </Val>
    ) : s.requiresAuth ? (
      <Val glyph="?" tone="ask">
        Needs you
      </Val>
    ) : (
      <Val glyph={"\u00d7"} tone="bad">
        Failed
      </Val>
    );

  return (
    <>
      <SetSection
        title="Servers"
        count={scope === "global" ? "Global" : "This project"}
        action={
          !loadError &&
          visible.length > 0 && (
            <Pill
              disabled={!!loading}
              title="Check servers and reconnect open sessions"
              onClick={() => void refresh(listCwd, "refresh").catch(() => {})}
            >
              {loading ? "Refreshing…" : "Refresh"}
            </Pill>
          )
        }
      >
        {loading === "list" ? (
          <RowsSkeleton rows={3} label="Checking servers…" />
        ) : loadError ? (
          <SetRow name="Couldn't reach the agent to list servers.">
            <Pill onClick={() => void refresh(targetCwd).catch(() => {})}>Try again</Pill>
          </SetRow>
        ) : visible.length === 0 ? (
          <SetRow name="No MCP servers yet" desc="Add one below" />
        ) : (
          visible.map((s) => (
            <SetRow
              key={`${s.scope}:${s.name}`}
              name={<span title={s.summary}>{s.name}</span>}
              on={s.ok}
              desc={<McpServerDescription server={s} />}
            >
              {status(s)}
              {s.requiresAuth && !s.ok && (
                <Pill
                  disabled={!!loading || loggingIn === s.name}
                  title={`Sign in to "${s.name}"`}
                  onClick={() => void signIn(s.name, s.scope)}
                >
                  {loggingIn === s.name ? "Signing in\u2026" : "Sign in"}
                </Pill>
              )}
              <Pill
                className="icon"
                disabled={!!loading}
                aria-label={`Delete ${s.name}`}
                title={`Remove "${s.name}"`}
                onClick={() => void remove(s.name, s.scope)}
              >
                <Icon name="close" />
              </Pill>
            </SetRow>
          ))
        )}
      </SetSection>
      <SetSection title="Add a server">
        <SetRow
          name="Paste"
          desc="Paste a command, the JSON from a server's docs, an install link, a URL or a launch command. Open windows load it right away"
          stack
        />
        <SetWide>
          <TextArea
            aria-label="MCP server to add"
            rows={3}
            spellCheck={false}
            autoComplete="off"
            value={line}
            placeholder={PLACEHOLDER}
            onChange={(e) => setLine(e.target.value)}
            onKeyDown={(e) => {
              // Enter adds; Shift+Enter starts a new line.
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void add();
              }
            }}
          />
        </SetWide>
        <SetRow
          name="Where"
          desc={scope === "global" ? "Global works in every project" : "Only in the project below"}
        >
          <Choice
            label="Where"
            value={scope}
            options={[
              ["global", "Global"],
              ["project", "Project"],
            ]}
            onChange={setScope}
          />
        </SetRow>
        {scope === "project" && (
          <SetRow name="Project" desc="The project folder this server is for">
            <Field
              aria-label="Project path"
              value={projectPath}
              placeholder="~/gg-projects/app"
              onChange={(e) => setProjectPath(e.target.value)}
            />
            <Pill onClick={() => void chooseProject()}>{"Choose\u2026"}</Pill>
          </SetRow>
        )}
        <SetActions>
          <Pill primary disabled={!line.trim() || busy} onClick={() => void add()}>
            {busy ? "Adding\u2026" : "Add server"}
          </Pill>
        </SetActions>
      </SetSection>
      {sources.length > 0 && (
        <SetSection
          title="Import from your apps"
          count={scope === "global" ? "Global" : "This project"}
        >
          {sources.map((s) => (
            <SetRow
              key={sourceKey(s)}
              name={s.name}
              desc={
                <>
                  From {s.apps.join(" and ")}: <code className="mcp-import-cmd">{s.summary}</code>
                </>
              }
            >
              {s.added ? (
                <Val glyph={"\u2713"} tone="ok">
                  Added
                </Val>
              ) : (
                <Pill
                  disabled={importing !== null}
                  aria-label={`Import ${s.name}`}
                  onClick={() => void importServers([s], sourceKey(s))}
                >
                  {importing === sourceKey(s) ? "Importing\u2026" : "Import"}
                </Pill>
              )}
            </SetRow>
          ))}
          {sources.filter((s) => !s.added).length > 1 && (
            <SetActions>
              <Pill
                disabled={importing !== null}
                onClick={() =>
                  void importServers(
                    sources.filter((s) => !s.added),
                    "all",
                  )
                }
              >
                {importing === "all" ? "Importing\u2026" : "Import all"}
              </Pill>
            </SetActions>
          )}
        </SetSection>
      )}
    </>
  );
}
