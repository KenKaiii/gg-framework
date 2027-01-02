import { useEffect, useRef, useState } from "react";
import { render } from "ink";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Message, Provider, Usage } from "@kenkaiiii/gg-ai";
import type * as CompactorModule from "@kenkaiiii/gg-engine/internal/core/compaction/compactor.js";
import type { SettingsManager } from "@kenkaiiii/gg-engine/internal/core/settings-manager.js";
import type { CompletedItem } from "../app-items.js";
import { useContextCompaction } from "./useContextCompaction.js";
import {
  getCalibratedRatio,
  setEstimatorModel,
} from "@kenkaiiii/gg-engine/internal/core/compaction/token-estimator.js";

const compactMock = vi.hoisted(() => vi.fn());
const persistCheckpoint = vi.fn(async (_checkpoint: unknown) => {});

vi.mock("@kenkaiiii/gg-engine/internal/core/compaction/compactor.js", async () => {
  const actual = await vi.importActual<typeof CompactorModule>(
    "@kenkaiiii/gg-engine/internal/core/compaction/compactor.js",
  );
  return { ...actual, compact: compactMock };
});

const defaultUsage: Usage = {
  inputTokens: 145_000,
  cacheRead: 2_000,
  cacheWrite: 1_000,
  outputTokens: 11_000,
};
const pendingMessage: Message = {
  role: "tool",
  content: [
    {
      type: "tool_result",
      toolCallId: "t1",
      content: "pending tool output ".repeat(200),
    },
  ],
};

function Harness({
  provider,
  accountId,
  model,
  subscription,
  compactAtTokens,
  usage = defaultUsage,
  reuseRecordedUsage = false,
  onTransformed,
}: {
  provider: Provider;
  accountId?: string;
  model?: string;
  subscription?: boolean;
  compactAtTokens?: number;
  usage?: Usage;
  reuseRecordedUsage?: boolean;
  onTransformed: (messages: Message[]) => void;
}) {
  const messagesRef = useRef<Message[]>([
    { role: "system", content: "sys" },
    { role: "user", content: "run tool" },
    {
      role: "assistant",
      content: [{ type: "tool_call", id: "t1", name: "read", args: {} }],
    },
    pendingMessage,
  ]);
  const settingsRef = useRef({
    get(key: string) {
      if (key === "autoCompact") return true;
      if (key === "compactAtTokens") return compactAtTokens;
      if (key === "compactThreshold") return accountId ? 0.85 : 0.8;
      return undefined;
    },
  } as unknown as SettingsManager);
  const approvedPlanPathRef = useRef<string | undefined>(undefined);
  const [, setLiveItems] = useState<CompletedItem[]>([]);
  const startedRef = useRef(false);
  const { transformContext, recordProviderUsage } = useContextCompaction({
    currentModel: model ?? (accountId ? "gpt-6.2-sol" : "test-model"),
    currentProvider: provider,
    contextWindowOptions: { provider, accountId },
    activeApiKey: "test-key",
    activeAccountId: accountId,
    activeBaseUrl: undefined,
    setLiveItems,
    getId: () => "compact-1",
    approvedPlanPathRef,
    settingsRef,
    persistCheckpoint,
  });

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    if (reuseRecordedUsage) {
      recordProviderUsage(usage, messagesRef.current.slice(0, -1));
      void transformContext(messagesRef.current, { pendingMessages: [] }).then(onTransformed);
      return;
    }
    void transformContext(
      messagesRef.current,
      {
        usage,
        pendingMessages: [pendingMessage],
      },
      {
        accountId,
        claudeCode: subscription
          ? { executable: "/fake/claude", cwd: "/tmp/project", env: {} }
          : null,
      },
    ).then(onTransformed);
  }, [
    onTransformed,
    recordProviderUsage,
    reuseRecordedUsage,
    transformContext,
    usage,
    accountId,
    subscription,
  ]);

  return null;
}

describe("useContextCompaction", () => {
  beforeEach(() => {
    persistCheckpoint.mockClear();
    compactMock.mockReset();
    compactMock.mockResolvedValue({
      messages: [
        { role: "system", content: "sys" },
        { role: "user", content: "[compacted]" },
      ],
      result: {
        compacted: true,
        originalCount: 4,
        retainedCount: 0,
        newCount: 2,
        tokensBeforeEstimate: 161_000,
        tokensAfterEstimate: 2_000,
      },
    });
  });

  it.each(["anthropic", "openai"] as const)(
    "counts cache, output, and pending messages for %s",
    async (provider) => {
      let transformed: Message[] | undefined;
      const mounted = render(
        <Harness provider={provider} onTransformed={(messages) => (transformed = messages)} />,
        { patchConsole: false },
      );

      await vi.waitFor(() => expect(transformed).toBeDefined());
      mounted.unmount();

      expect(compactMock).toHaveBeenCalledTimes(1);
      expect(persistCheckpoint).toHaveBeenCalledExactlyOnceWith({
        kind: "compaction",
        messages: transformed,
        retainedCount: 0,
      });
      expect(compactMock.mock.calls[0]?.[1]).toMatchObject({ targetTokens: 160_000 });
      expect(transformed).toEqual([
        { role: "system", content: "sys" },
        { role: "user", content: "[compacted]" },
      ]);
    },
  );

  it.each([
    [false, 100_000, 80_000],
    [true, 100_000, undefined],
    [true, 300_000, 300_000],
  ] as const)(
    "uses the Haiku route and configured limit (subscription %s, input %i)",
    async (subscription, inputTokens, expected) => {
      const onTransformed = vi.fn();
      const app = render(
        <Harness
          provider="anthropic"
          model="claude-haiku-5-5"
          subscription={subscription}
          compactAtTokens={300_000}
          usage={{ inputTokens, outputTokens: 0 }}
          onTransformed={onTransformed}
        />,
        { patchConsole: false },
      );
      try {
        await vi.waitFor(() => expect(onTransformed).toHaveBeenCalled());
        if (!expected) expect(compactMock).not.toHaveBeenCalled();
        else
          expect(compactMock.mock.lastCall![1]).toMatchObject({
            targetTokens: expected,
            complete: subscription ? expect.any(Function) : undefined,
          });
      } finally {
        app.unmount();
      }
    },
  );

  it.each([410_000, 450_000])("uses Sol's plan limit at %i tokens", async (inputTokens) => {
    let transformed: Message[] | undefined;
    const mounted = render(
      <Harness
        provider="openai"
        accountId="acct"
        usage={{ inputTokens, outputTokens: 0 }}
        onTransformed={(messages) => (transformed = messages)}
      />,
      { patchConsole: false },
    );
    await vi.waitFor(() => expect(transformed).toBeDefined());
    mounted.unmount();
    if (inputTokens < 450_000) {
      expect(compactMock).not.toHaveBeenCalled();
    } else {
      expect(compactMock.mock.calls[0]?.[1]).toMatchObject({
        accountId: "acct",
        contextWindow: 500_000,
        targetTokens: 450_000,
      });
    }
  });

  it("calibrates the token estimator from the anchored provider usage", async () => {
    // Model switch resets any calibration left over from previous tests.
    setEstimatorModel("calibration-reset-sentinel");
    setEstimatorModel("test-model");
    expect(getCalibratedRatio()).toBeNull();

    let transformed: Message[] | undefined;
    const mounted = render(
      <Harness provider="openai" onTransformed={(messages) => (transformed = messages)} />,
      { patchConsole: false },
    );

    await vi.waitFor(() => expect(transformed).toBeDefined());
    mounted.unmount();

    const ratio = getCalibratedRatio();
    expect(ratio).not.toBeNull();
    expect(ratio!).toBeGreaterThanOrEqual(2.0);
    expect(ratio!).toBeLessThanOrEqual(5.0);
  });

  it("reuses authoritative usage for the first context check of the next run", async () => {
    let transformed: Message[] | undefined;
    const mounted = render(
      <Harness
        provider="openai"
        reuseRecordedUsage
        onTransformed={(messages) => (transformed = messages)}
      />,
      { patchConsole: false },
    );

    await vi.waitFor(() => expect(transformed).toBeDefined());
    mounted.unmount();

    expect(compactMock).toHaveBeenCalledTimes(1);
    expect(transformed).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: "[compacted]" },
    ]);
  });
});
