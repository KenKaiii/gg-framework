import { useCallback, useEffect, useState } from "react";
import { SolarIcon } from "./SolarIcon";
import { open } from "@tauri-apps/plugin-dialog";
import { theme } from "./theme";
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

/**
 * Why a server isn't fully usable, under its row: the connect error (e.g.
 * blocked as malware), and each tool the safety guard hid. Never a prompt.
 */
function McpRowNotes({ server }: { server: McpServerRow }): React.ReactElement | null {
  const lines: { text: string; tone: string }[] = [];
  if (!server.ok && !server.requiresAuth && server.error) {
    const error = server.error.split("\n")[0] ?? "";
    lines.push({
      text: error,
      tone: /^blocked/i.test(error) ? theme.text : theme.textMuted,
    });
  }
  const hidden = (server.warning ?? "")
    .split("\n")
    .filter(Boolean)
    // The row already names the server.
    .map((line) => line.replace(` from server "${server.name}"`, ""));
  for (const line of hidden.slice(0, MAX_NOTE_LINES)) lines.push({ text: line, tone: theme.text });
  if (hidden.length > MAX_NOTE_LINES) {
    lines.push({
      text: `and ${hidden.length - MAX_NOTE_LINES} more hidden`,
      tone: theme.textMuted,
    });
  }
  if (lines.length === 0) return null;
  return (
    <span className="mcp-notes">
      {lines.map((line, i) => (
        <span key={i} style={{ color: line.tone }}>
          {line.text}
        </span>
      ))}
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
      text: `Saved "${r.name}" (not connected${r.error ? `: ${r.error}` : ""}).`,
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
  const [servers, setServers] = useState<McpServerRow[]>([]);
  const [loading, setLoading] = useState(true);
  // In Settings, show the list rather than a frame of skeleton when it's quick.
  useSettingsPageReady(!loading);
  // The last list request failed; shown instead of "No MCP's configured".
  const [loadError, setLoadError] = useState(false);
  const [line, setLine] = useState("");
  const [scope, setScope] = useState<"global" | "project">("global");
  const [projectPath, setProjectPath] = useState<string>("");
  const [busy, setBusy] = useState(false);
  // The cwd the current `servers` list was loaded with, so project-scoped rows
  // are removed from the project they were listed under.
  const [listCwd, setListCwd] = useState<string | undefined>(undefined);
  // Name of the server currently mid-login (disables its button + shows status).
  const [loggingIn, setLoggingIn] = useState<string | null>(null);
  // Servers other apps already have, offered for import.
  const [sources, setSources] = useState<McpImportSource[]>([]);
  // The source being imported (its key), "all", or null.
  const [importing, setImporting] = useState<string | null>(null);

  const loadSources = useCallback(async (cwd?: string): Promise<void> => {
    try {
      setSources(await listMcpImportSources(cwd));
    } catch {
      // Optional extra: the section just stays hidden.
      setSources([]);
    }
  }, []);

  const refresh = useCallback(async (cwd?: string): Promise<void> => {
    setLoading(true);
    setListCwd(cwd);
    try {
      setServers(await listMcpServers(cwd));
      setLoadError(false);
    } catch (e) {
      setLoadError(true);
      throw e;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh().catch(() => {});
  }, [refresh]);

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
    if (scope === "project" && projectPath) {
      void refresh(projectPath).catch(() => {});
      void loadSources(projectPath);
    }
    if (scope === "global") {
      void refresh().catch(() => {});
      void loadSources();
    }
  }, [scope, projectPath, refresh, loadSources]);

  const targetCwd = scope === "project" ? projectPath : undefined;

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
  const visible = servers.filter((s) => s.scope === scope);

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
      <SetSection title="Servers" count={scope === "global" ? "Global" : "This project"}>
        {loading ? (
          <RowsSkeleton rows={3} label="Checking servers…" />
        ) : loadError ? (
          <SetRow name="Couldn't reach the agent to list servers.">
            <Pill onClick={() => void refresh(listCwd).catch(() => {})}>Try again</Pill>
          </SetRow>
        ) : visible.length === 0 ? (
          <SetRow name="No MCP servers yet" desc="Add one below" />
        ) : (
          visible.map((s) => (
            <SetRow
              key={`${s.scope}:${s.name}`}
              name={<span title={s.summary}>{s.name}</span>}
              on={s.ok}
              desc={
                <>
                  {s.ok
                    ? `${s.toolCount} tool${s.toolCount === 1 ? "" : "s"}`
                    : s.requiresAuth
                      ? "Requires login"
                      : "Not connected"}
                  <McpRowNotes server={s} />
                </>
              }
            >
              {status(s)}
              {s.requiresAuth && !s.ok && (
                <Pill
                  disabled={loggingIn === s.name}
                  title={`Sign in to "${s.name}"`}
                  onClick={() => void signIn(s.name, s.scope)}
                >
                  {loggingIn === s.name ? "Signing in\u2026" : "Sign in"}
                </Pill>
              )}
              <Pill
                className="icon"
                aria-label={`Delete ${s.name}`}
                title={`Remove "${s.name}"`}
                onClick={() => void remove(s.name, s.scope)}
              >
                <SolarIcon name="close" />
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
