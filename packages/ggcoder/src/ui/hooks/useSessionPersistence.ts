import { useCallback, useRef, type MutableRefObject } from "react";
import type { Message, Provider } from "@kenkaiiii/gg-ai";
import {
  appendMessagesToSession as appendSessionMessages,
  checkpointMetadata,
  createCompactedSessionCheckpoint,
  sourceFingerprint,
  visibleRetainedCount,
} from "@kenkaiiii/gg-engine/internal/core/session-compaction.js";
import type {
  SessionManager,
  TurnMetricPayload,
} from "@kenkaiiii/gg-engine/internal/core/session-manager.js";
import { log } from "@kenkaiiii/gg-core";
import type { SessionStats } from "../session-summary.js";

/** Minimal session-store surface the persistence layer mirrors into. */
interface PersistenceSessionStore {
  messages: Message[];
  sessionPath?: string;
  sessionId?: string;
}

interface UseSessionPersistenceOptions {
  sessionManagerRef: MutableRefObject<SessionManager | null>;
  sessionPathRef: MutableRefObject<string | undefined>;
  sessionStatsRef: MutableRefObject<SessionStats>;
  persistedIndexRef: MutableRefObject<number>;
  messagesRef: MutableRefObject<Message[]>;
  turnMetricsRef: MutableRefObject<TurnMetricPayload[]>;
  cwdRef: MutableRefObject<string>;
  currentProvider: Provider;
  currentModel: string;
  sessionStore?: PersistenceSessionStore;
  onCompactedSession?: (sessionId: string) => Promise<void>;
}

type Checkpoint =
  | { kind: "compaction"; messages: Message[]; retainedCount: number }
  | { kind: "plan"; messages: Message[] };

export function useSessionPersistence({
  sessionManagerRef,
  sessionPathRef,
  sessionStatsRef,
  persistedIndexRef,
  messagesRef,
  turnMetricsRef,
  cwdRef,
  currentProvider,
  currentModel,
  sessionStore,
  onCompactedSession,
}: UseSessionPersistenceOptions) {
  // A turn can still be flushing when the next compaction or approval starts.
  const pending = useRef(Promise.resolve());
  const persistNewMessages = useCallback(() => {
    const sm = sessionManagerRef.current;
    const path = sessionPathRef.current;
    if (!sm || !path) return Promise.resolve();
    const messages = [...messagesRef.current];
    const write = pending.current.then(async () => {
      while (persistedIndexRef.current < messages.length) {
        await appendSessionMessages(sm, path, [messages[persistedIndexRef.current]!]);
        persistedIndexRef.current++;
      }
      if (sessionStore && sessionStore.sessionPath === path) {
        sessionStore.messages = messages;
        sessionStore.sessionPath = path;
        sessionStore.sessionId = sessionStatsRef.current.sessionId;
      }
    });
    // Fail this checkpoint but let the next flush retry from the first unwritten row.
    pending.current = write.catch(() => {});
    return write;
  }, [
    sessionManagerRef,
    sessionPathRef,
    messagesRef,
    persistedIndexRef,
    sessionStore,
    sessionStatsRef,
  ]);

  const persistCheckpoint = useCallback(
    async (checkpoint: Checkpoint) => {
      const sm = sessionManagerRef.current;
      const path = sessionPathRef.current;
      if (!sm || !path) return;
      await persistNewMessages();
      const parent = await sm.load(path, { canonical: true });
      const source = messagesRef.current;
      const session = await createCompactedSessionCheckpoint(sm, {
        cwd: cwdRef.current,
        provider: currentProvider,
        model: currentModel,
        messages: checkpoint.messages,
        ...checkpointMetadata(parent, source),
        sourceFingerprint: checkpoint.kind === "compaction" ? sourceFingerprint(source) : undefined,
        retainedMessageCount:
          checkpoint.kind === "compaction"
            ? visibleRetainedCount(checkpoint.messages, checkpoint.retainedCount)
            : 0,
      });
      sessionPathRef.current = session.path;
      sessionStatsRef.current.sessionId = session.id;
      for (const metric of turnMetricsRef.current) {
        await sm.appendTurnMetric(session.path, metric);
      }
      persistedIndexRef.current = checkpoint.messages.length;
      if (sessionStore) {
        sessionStore.sessionPath = session.path;
        sessionStore.sessionId = session.id;
        sessionStore.messages = [...checkpoint.messages];
      }
      if (checkpoint.kind === "compaction") {
        await onCompactedSession?.(session.id);
        log("INFO", "compaction", "Persisted compacted session checkpoint", { path: session.path });
      }
      return session;
    },
    [
      currentModel,
      currentProvider,
      sessionStore,
      onCompactedSession,
      persistNewMessages,
      sessionManagerRef,
      sessionPathRef,
      sessionStatsRef,
      messagesRef,
      persistedIndexRef,
      cwdRef,
      turnMetricsRef,
    ],
  );

  return { persistCheckpoint, persistNewMessages };
}
