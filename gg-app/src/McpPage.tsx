import { useCallback, useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { theme } from "./theme";
import { useSettingsPageReady } from "./settings-ready";
import { Choice, Field, Pill, SetActions, SetRow, SetSection, SetWide, Val } from "./settings-ui";
import { StudioIcon } from "./studio-icons";
import {
  openUrl,
  listMcpServers,
  addMcpServer,
  removeMcpServer,
  loginMcpServer,
  subscribe,
  type McpServerRow,
  type SidecarEvent,
} from "./agent";
import { toast } from "./toast";
import { RowsSkeleton } from "./Skeleton";

/**
 * Settings → MCP, mirroring `ggcoder mcp`. Lists configured servers with live
 * connection status + tool counts, adds them via the same paste-a-`claude mcp
 * add …` grammar (the sidecar reuses the CLI parser verbatim), and removes them.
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
    if (scope === "project" && projectPath) void refresh(projectPath).catch(() => {});
    if (scope === "global") void refresh().catch(() => {});
  }, [scope, projectPath, refresh]);

  async function add(): Promise<void> {
    const trimmed = line.trim();
    if (!trimmed || busy) return;
    if (scope === "project" && !projectPath) {
      toast("Enter or pick a project path first.", "warning");
      return;
    }
    setBusy(true);
    try {
      const result = await addMcpServer(
        trimmed,
        scope,
        scope === "project" ? projectPath : undefined,
      );
      setLine("");
      if (result.connected) {
        toast(`Added "${result.name}" — ${result.toolCount} tools.`, "success");
      } else if (result.requiresAuth) {
        toast(`Added "${result.name}". Click "Sign in" to connect.`, "info");
      } else {
        toast(
          `Saved "${result.name}" (not connected${result.error ? `: ${result.error}` : ""}).`,
          "warning",
        );
      }
      await refresh(scope === "project" ? projectPath : undefined);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    } finally {
      setBusy(false);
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
        await refresh(listCwd);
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
          <RowsSkeleton rows={3} trail={false} label="Checking servers…" />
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
                <StudioIcon name="x" size={14} />
              </Pill>
            </SetRow>
          ))
        )}
      </SetSection>
      <SetSection title="Add a server">
        <SetRow
          name="Command"
          desc={
            <>
              Paste a <code>claude mcp add</code> command. Open windows load it right away
            </>
          }
          stack
        />
        <SetWide>
          <Field
            wide
            aria-label="MCP command"
            value={line}
            placeholder="claude mcp add --transport http notion https://mcp.notion.com/mcp"
            onChange={(e) => setLine(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void add();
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
    </>
  );
}
