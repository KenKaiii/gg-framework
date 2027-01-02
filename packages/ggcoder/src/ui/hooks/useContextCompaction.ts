import {
  useCallback,
  useRef,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import type { Message, Provider, Usage } from "@kenkaiiii/gg-ai";
import type { TransformContextOptions } from "@kenkaiiii/gg-agent";
import { compact, shouldCompact } from "@kenkaiiii/gg-engine/internal/core/compaction/compactor.js";
import { calculateActiveContextTokens } from "@kenkaiiii/gg-engine/internal/core/compaction/active-context.js";
import {
  pruneStaleToolResults,
  shouldPruneToolResults,
} from "@kenkaiiii/gg-engine/internal/core/compaction/tool-result-pruner.js";
import {
  estimateConversationTokens,
  calibrateEstimatorFromUsage,
} from "@kenkaiiii/gg-engine/internal/core/compaction/token-estimator.js";
import {
  getAuthStorageKeys,
  getContextWindow,
  usesOpenAICodexTransport,
  type ContextWindowOptions,
  log,
} from "@kenkaiiii/gg-core";
import { resolveCompactionPolicy } from "@kenkaiiii/gg-engine/internal/core/compaction/policy.js";
import {
  claudeCodeComplete,
  type ClaudeCodeProcess,
} from "@kenkaiiii/gg-engine/internal/core/claude-code/complete.js";
import type { AuthStorage } from "@kenkaiiii/gg-core";
import type { SettingsManager } from "@kenkaiiii/gg-engine/internal/core/settings-manager.js";
import type { CompletedItem, CompactedItem } from "../app-items.js";
import { toErrorItem } from "../error-item.js";

interface UseContextCompactionOptions {
  currentModel: string;
  currentProvider: Provider;
  authStorage?: AuthStorage;
  resolveClaudeCode?: () => Promise<ClaudeCodeProcess | null>;
  contextWindowOptions: ContextWindowOptions;
  activeApiKey: string | undefined;
  activeAccountId: string | undefined;
  activeBaseUrl: string | undefined;
  setLiveItems: Dispatch<SetStateAction<CompletedItem[]>>;
  getId: () => string;
  approvedPlanPathRef: MutableRefObject<string | undefined>;
  settingsRef: MutableRefObject<SettingsManager | null>;
  persistCheckpoint: (checkpoint: {
    kind: "compaction";
    messages: Message[];
    retainedCount: number;
  }) => Promise<unknown>;
}

export interface CompactionRoute {
  accountId?: string;
  claudeCode: ClaudeCodeProcess | null;
}

export interface ContextCompaction {
  compactionAbortRef: MutableRefObject<AbortController | null>;
  compactConversation: (messages: Message[], signal?: AbortSignal) => Promise<Message[]>;
  transformContext: (
    messages: Message[],
    options: TransformContextOptions,
    route?: CompactionRoute,
  ) => Promise<Message[]>;
  recordProviderUsage: (usage: Usage, messages: Message[]) => void;
}

/**
 * Owns context compaction: the manual `compactConversation` flow (spinner +
 * credential resolution + abort handling) and the `transformContext` callback
 * the agent loop calls before each turn / on overflow. Extracted verbatim from
 * `App.tsx`.
 */
export function useContextCompaction({
  currentModel,
  currentProvider,
  authStorage,
  resolveClaudeCode,
  contextWindowOptions,
  activeApiKey,
  activeAccountId,
  activeBaseUrl,
  setLiveItems,
  getId,
  approvedPlanPathRef,
  settingsRef,
  persistCheckpoint,
}: UseContextCompactionOptions): ContextCompaction {
  const compactionAbortRef = useRef<AbortController | null>(null);
  const lastCompactionTimeRef = useRef(0);
  const providerContextRef = useRef<{ usage: Usage; anchor: Message } | null>(null);
  const modelKey = `${currentProvider}:${currentModel}`;
  const providerContextModelKeyRef = useRef(modelKey);
  if (providerContextModelKeyRef.current !== modelKey) {
    providerContextModelKeyRef.current = modelKey;
    providerContextRef.current = null;
  }

  const rememberProviderUsage = useCallback(
    (usage: Usage, messages: Message[], pendingMessages: Message[]): void => {
      const anchorIndex = messages.length - pendingMessages.length - 1;
      const anchor = messages[anchorIndex];
      if (anchor?.role === "assistant") {
        providerContextRef.current = { usage: { ...usage }, anchor };
        // Feed the authoritative usage back into the token estimator so
        // char-based estimates track this session's real tokenizer.
        calibrateEstimatorFromUsage(messages.slice(0, anchorIndex), usage);
      }
    },
    [],
  );

  const recordProviderUsage = useCallback((usage: Usage, messages: Message[]): void => {
    for (let index = messages.length - 1; index >= 0; index--) {
      const anchor = messages[index];
      if (anchor?.role === "assistant") {
        providerContextRef.current = { usage: { ...usage }, anchor };
        return;
      }
    }
  }, []);

  const policyFor = useCallback(
    (accountId?: string, claudeCode = false) => {
      const route = { provider: currentProvider, accountId, claudeCode };
      const contextWindow = getContextWindow(currentModel, route);
      const policy = resolveCompactionPolicy({
        ...route,
        model: currentModel,
        contextWindow,
        threshold: settingsRef.current?.get("compactThreshold"),
        compactAtTokens: settingsRef.current?.get("compactAtTokens"),
        approvedPlanPath: approvedPlanPathRef.current,
      });
      return { ...policy, contextWindow };
    },
    [currentModel, currentProvider, settingsRef, approvedPlanPathRef],
  );

  const compactConversation = useCallback(
    async (
      messages: Message[],
      signal?: AbortSignal,
      route?: CompactionRoute,
    ): Promise<Message[]> => {
      const spinId = getId();
      // Show animated spinner
      setLiveItems((prev) => [...prev, { kind: "compacting", id: spinId }]);

      const ownedAbort = signal ? null : new AbortController();
      const compactionSignal = signal ?? ownedAbort?.signal;
      if (ownedAbort) compactionAbortRef.current = ownedAbort;

      try {
        // Resolve fresh credentials for compaction too
        const claudeCode = route ? route.claudeCode : await resolveClaudeCode?.();
        let compactApiKey = activeApiKey;
        let compactAccountId = route ? route.accountId : activeAccountId;
        let compactBaseUrl = activeBaseUrl;
        if (authStorage && !claudeCode) {
          const creds = await authStorage.resolveCredentials(currentProvider, {
            storageKeys: getAuthStorageKeys(currentProvider, currentModel),
          });
          compactApiKey = creds.accessToken;
          compactAccountId = creds.accountId;
          compactBaseUrl = creds.baseUrl ?? compactBaseUrl;
        }

        const { contextWindow, targetTokens } = policyFor(compactAccountId, Boolean(claudeCode));
        log("INFO", "compaction", `Running compaction`, {
          messages: String(messages.length),
          estimatedTokens: String(estimateConversationTokens(messages)),
          contextWindow: String(contextWindow),
        });
        const result = await compact(messages, {
          provider: currentProvider,
          model: currentModel,
          apiKey: claudeCode ? undefined : compactApiKey,
          claudeCode: Boolean(claudeCode),
          complete: claudeCode ? (req) => claudeCodeComplete({ ...claudeCode, ...req }) : undefined,
          accountId: compactAccountId,
          baseUrl: compactBaseUrl,
          contextWindow,
          targetTokens,
          signal: compactionSignal,
          approvedPlanPath: approvedPlanPathRef.current,
        });

        if (result.result.compacted && !compactionSignal?.aborted) {
          // The agent loop replaces the original array in place after this returns.
          await persistCheckpoint({
            kind: "compaction",
            messages: result.messages,
            retainedCount: result.result.retainedCount,
          });
          providerContextRef.current = null;
          // Replace spinner with completed notice
          setLiveItems((prev) =>
            prev.map((item) =>
              item.id === spinId
                ? ({
                    kind: "compacted",
                    originalCount: result.result.originalCount,
                    newCount: result.result.newCount,
                    tokensBefore: result.result.tokensBeforeEstimate,
                    tokensAfter: result.result.tokensAfterEstimate,
                    id: spinId,
                  } as CompactedItem)
                : item,
            ),
          );
        } else {
          // Nothing was actually compacted — remove spinner silently and keep
          // the original reference so the agent loop preserves its usage anchor.
          log("INFO", "compaction", `Compaction skipped: ${result.result.reason ?? "unknown"}`);
          setLiveItems((prev) => prev.filter((item) => item.id !== spinId));
          return messages;
        }

        return result.messages;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const isAbort =
          compactionSignal?.aborted || msg.includes("aborted") || msg.includes("abort");
        log(
          isAbort ? "WARN" : "ERROR",
          "compaction",
          isAbort ? "Compaction aborted" : `Compaction failed: ${msg}`,
        );
        setLiveItems((prev) =>
          isAbort
            ? prev.filter((item) => item.id !== spinId)
            : prev.map((item) =>
                item.id === spinId ? toErrorItem(err, spinId, "Compaction failed") : item,
              ),
        );
        return messages; // Return unchanged on failure/abort
      } finally {
        if (ownedAbort && compactionAbortRef.current === ownedAbort)
          compactionAbortRef.current = null;
      }
    },
    [
      currentModel,
      currentProvider,
      activeApiKey,
      activeAccountId,
      activeBaseUrl,
      policyFor,
      resolveClaudeCode,
      authStorage,
      persistCheckpoint,
      setLiveItems,
      getId,
      approvedPlanPathRef,
    ],
  );

  const transformContext = useCallback(
    async (
      messages: Message[],
      options: TransformContextOptions,
      route?: CompactionRoute,
    ): Promise<Message[]> => {
      if (options.usage) {
        rememberProviderUsage(options.usage, messages, options.pendingMessages);
      }

      const settings = settingsRef.current;
      const autoCompact = settings?.get("autoCompact") ?? true;

      // Force-compact on context overflow regardless of settings or cooldown.
      if (options.force) {
        const result = await compactConversation(messages, undefined, route);
        lastCompactionTimeRef.current = Date.now();
        return result;
      }

      if (!autoCompact) return messages;

      const accountId = route ? route.accountId : contextWindowOptions.accountId;
      const { contextWindow, threshold, targetTokens } = policyFor(
        accountId,
        Boolean(route?.claudeCode),
      );
      // Provider usage when there is some, else an estimate of the history.
      let usage = options.usage;
      let pendingMessages = options.pendingMessages;
      if (!usage && providerContextRef.current) {
        const anchorIndex = messages.lastIndexOf(providerContextRef.current.anchor);
        if (anchorIndex >= 0) {
          usage = providerContextRef.current.usage;
          pendingMessages = messages.slice(anchorIndex + 1);
        } else {
          providerContextRef.current = null;
        }
      }
      let activeTokens = calculateActiveContextTokens(messages, { usage, pendingMessages });

      // Cheap stale-tool-output pruning before the expensive LLM compaction
      // check, once the context is big enough for the freed tokens to be worth
      // a cache rewrite. In-place mutation preserves the usage anchor's
      // identity; drop the retained usage afterwards since it counted the
      // pruned content.
      if (
        !usesOpenAICodexTransport({ provider: currentProvider, accountId }) &&
        shouldPruneToolResults(activeTokens, targetTokens)
      ) {
        const pruneResult = pruneStaleToolResults(messages);
        if (pruneResult.pruned) {
          providerContextRef.current = null;
          log("INFO", "compaction", "Pruned stale tool outputs", {
            prunedResults: String(pruneResult.prunedResults),
            freedTokens: String(pruneResult.freedTokens),
          });
          // The turn's own usage also counted the pruned content — estimate the
          // (now smaller) history so the freed tokens actually defer compaction.
          activeTokens = calculateActiveContextTokens(messages, {
            pendingMessages: options.pendingMessages,
          });
        }
      }

      // Time-based cooldown: skip if compaction ran within the last 30 seconds.
      if (Date.now() - lastCompactionTimeRef.current < 30_000) {
        log("INFO", "compaction", `Skipping compaction — cooldown active`);
        return messages;
      }
      if (shouldCompact(messages, contextWindow, threshold, activeTokens, targetTokens)) {
        const result = await compactConversation(messages, undefined, route);
        lastCompactionTimeRef.current = Date.now();
        return result;
      }
      return messages;
    },
    [
      policyFor,
      compactConversation,
      currentProvider,
      contextWindowOptions,
      settingsRef,
      rememberProviderUsage,
    ],
  );

  return {
    compactionAbortRef,
    compactConversation,
    transformContext,
    recordProviderUsage,
  };
}
