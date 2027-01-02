import { isDeepStrictEqual } from "node:util";
import type { Message } from "@kenkaiiii/gg-ai";
import type {
  AppMarkerPayload,
  AutopilotMarkerPayload,
  KenTurnPayload,
  SessionHeader,
  SessionManager,
} from "./session-manager.js";
import { getHistoryMessageVisibility, reconstructCheckpointHistory } from "./session-history.js";

export interface TranscriptSource {
  getMessages(): Message[];
  getKenTurns(): KenTurnPayload[];
  getAutopilotMarkers(): AutopilotMarkerPayload[];
  getAppMarkers(): AppMarkerPayload[];
}

interface Transcript {
  messages: Message[];
  ken: KenTurnPayload[];
  autopilot: AutopilotMarkerPayload[];
  app: AppMarkerPayload[];
}

function snapshot(source: TranscriptSource): Transcript {
  return {
    messages: source.getMessages().filter((m) => m.role !== "system"),
    ken: [...source.getKenTurns()],
    autopilot: [...source.getAutopilotMarkers()],
    app: [...source.getAppMarkers()],
  };
}

type Checkpoint = Transcript & { header: SessionHeader };

function copiedPrefix(parent: Checkpoint, child: Checkpoint): number {
  // The count includes the system prompt. Copied tool arguments can be shorter than the originals.
  const counts = child.app.slice(parent.app.length).find((m) => m.kind === "compaction")?.data;
  const end = Number(counts?.newCount) - 1;
  if (
    counts?.originalCount === parent.messages.length + 1 &&
    Number.isInteger(end) &&
    end > 0 &&
    end <= child.messages.length
  )
    return end;

  // Legacy checkpoints or a partly persisted parent: skip only a verified overlap.
  const restored = new Set(reconstructCheckpointHistory([parent, child]));
  const firstNew = child.messages.findIndex((message) => restored.has(message));
  return firstNew < 0 ? child.messages.length : firstNew;
}

function appendMarkers<T extends { afterMessageCount: number; recordedAfterMessageCount?: number }>(
  out: T[],
  parent: T[],
  child: T[],
  shift: number,
): void {
  // Compaction re-saves the parent's markers in order with collapsed positions. Keep the originals.
  const payload = ({
    afterMessageCount: _anchor,
    recordedAfterMessageCount: _position,
    ...data
  }: T) => data;
  let copied = 0;
  while (
    copied < parent.length &&
    copied < child.length &&
    isDeepStrictEqual(payload(parent[copied]!), payload(child[copied]!))
  )
    copied++;
  for (const marker of child.slice(copied)) {
    out.push({
      ...marker,
      afterMessageCount: marker.afterMessageCount + shift,
      ...(marker.recordedAfterMessageCount === undefined
        ? {}
        : {
            recordedAfterMessageCount: marker.recordedAfterMessageCount + shift,
          }),
    });
  }
}

export async function restoreDisplayHistory(
  manager: SessionManager,
  path: string,
  header: SessionHeader | undefined,
  source: TranscriptSource,
): Promise<TranscriptSource> {
  if (!header?.parentSessionId) return source;
  const current = snapshot(source);
  const parents = await manager.loadCheckpointParents({ path, header }).catch(() => []);
  if (!parents.length) return source;
  const parts = [{ header, ...current }];
  for (const parent of parents.reverse()) {
    const { entries, header } = parent;
    const part = {
      header,
      messages: manager.getMessages(entries, header.leafId),
      ken: manager.getKenTurns(entries, header.leafId),
      autopilot: manager.getAutopilotMarkers(entries, header.leafId),
      app: manager.getAppMarkers(entries, header.leafId),
    };
    parts.unshift(part);
  }

  const first = parts[0]!;
  const messages = [...first.messages];
  const ken = [...first.ken];
  const autopilot = [...first.autopilot];
  const app = [...first.app];
  for (let i = 1; i < parts.length; i++) {
    const parent = parts[i - 1]!;
    const child = parts[i]!;
    // A plan handoff copies nothing; even identical messages and markers are new.
    const summary = child.messages[0];
    const compacted = summary && getHistoryMessageVisibility(summary) === "summary";
    const skip = compacted ? copiedPrefix(parent, child) : 0;
    if (compacted) messages.push(summary);
    const shift = messages.length - skip;
    appendMarkers(ken, compacted ? parent.ken : [], child.ken, shift);
    appendMarkers(autopilot, compacted ? parent.autopilot : [], child.autopilot, shift);
    appendMarkers(app, compacted ? parent.app : [], child.app, shift);
    for (const message of child.messages.slice(skip)) messages.push(message);
  }
  return {
    getMessages: () => messages,
    getKenTurns: () => ken,
    getAutopilotMarkers: () => autopilot,
    getAppMarkers: () => app,
  };
}
