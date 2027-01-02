import type { BackgroundSession, PlayRequest, WindowSession } from "./agent";
import { sessionKey } from "./session-marks";
import type { ModeRow, SidebarSession } from "./useWindowSessions";

export interface RequestRow {
  key: string;
  at: number;
  title: string;
  status: "ask" | "plan";
  window?: string;
  path: string | null;
  play?: PlayRequest;
  route?: ModeRow;
}

export function waitingRequests(
  windows: readonly WindowSession[],
  background: readonly BackgroundSession[],
  play: readonly PlayRequest[],
  self: string,
): RequestRow[] {
  const seen = new Set<string>();
  const rows: RequestRow[] = [];
  for (const w of [...windows, ...background]) {
    const label = "label" in w ? w.label : null;
    const path = w.sessionPath;
    if (w.mode === "play" || !w.cwd || (!label && !path)) continue;
    const id = path ? sessionKey(path) : `window:${label}`;
    if (seen.has(id)) continue;
    seen.add(id);
    if (w.status !== "ask" && w.status !== "plan") continue;
    const title = w.title || w.cwd;
    const session: SidebarSession = {
      key: id,
      path,
      status: w.status,
      title,
      mode: w.mode,
      windowLabel: label,
      here: label === self,
      when: "now",
      ...("chatAgent" in w ? { chatAgent: w.chatAgent } : {}),
    };
    const at = w.requestAt || 0;
    rows.push({
      key: JSON.stringify([id, w.status, at]),
      at,
      title,
      status: w.status,
      path,
      window: label ?? undefined,
      route: { session, project: { path: w.cwd, name: w.cwd, sessions: [session], busy: true } },
    });
  }
  for (const request of play) {
    const key = JSON.stringify([request.sessionId, request.askId]);
    if (seen.has(key)) continue;
    seen.add(key);
    const owner =
      request.sessionPath &&
      windows.find((w) => w.mode === "play" && w.sessionPath === request.sessionPath);
    rows.push({
      key,
      at: request.requestAt || 0,
      title: request.questions[0]?.question || "Play request",
      status: "ask",
      path: request.sessionPath,
      play: request,
      window: owner ? owner.label : undefined,
    });
  }
  return rows.sort((a, b) => a.at - b.at);
}

export function nextRequest(
  rows: readonly RequestRow[],
  current: string | null,
): RequestRow | undefined {
  const index = rows.findIndex((r) => r.key === current);
  return rows[index + 1] ?? rows[0];
}
