// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";

vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: "main", setTitle: vi.fn() }),
}));

import {
  controlFixAll,
  getFeatureMap,
  getFixAll,
  markFeatureMapAction,
  startFixAll,
  type FixAllState,
} from "./agent";

afterEach(() => clearMocks());

const NONE = {
  state: "none",
  reason: null,
  checkedAt: "2026-10-10T00:00:00.000Z",
  commit: null,
  scanned: 0,
  truncated: false,
  features: [],
  rules: [],
  buildPrompt: "Build a feature map",
};

describe("feature map wrappers", () => {
  it("reads and checks the snapshot", async () => {
    mockIPC((command) => {
      if (command === "sidecar_port") return 12345;
      if (command === "agent_feature_map") return NONE;
      return null;
    });
    expect(await getFeatureMap()).toEqual(NONE);
  });

  it("refuses an unreadable snapshot", async () => {
    mockIPC((command) => {
      if (command === "sidecar_port") return 12345;
      if (command === "agent_feature_map") return { state: "ready" };
      return null;
    });
    await expect(getFeatureMap()).rejects.toThrow(/unreadable/);
  });

  it("notes an action with its ids", async () => {
    const calls: unknown[] = [];
    mockIPC((command, args) => {
      if (command === "sidecar_port") return 12345;
      if (command === "agent_feature_map_act") {
        calls.push(args);
        return { ok: true };
      }
      return null;
    });
    expect(await markFeatureMapAction("core", "split:a.ts")).toBe(true);
    expect(calls).toEqual([{ featureId: "core", actionId: "split:a.ts" }]);
  });
});

const GROUP = {
  id: "unused:a",
  phase: "clear",
  title: "Remove unused exports in a.ts",
  findings: [
    {
      featureId: "core",
      actionId: "unused:a",
      kind: "unused",
      label: "Remove unused exports in a.ts",
      subject: "a.ts",
      files: ["src/a.ts"],
    },
  ],
} as const;

const RUNNING: FixAllState = {
  status: "running",
  step: "checking",
  reason: null,
  branch: "gg/fix-all-20261202-0905",
  phase: "clear",
  index: 2,
  total: 3,
  current: GROUP,
  done: [{ group: GROUP, commit: "abc1234" }],
  setAside: [{ group: GROUP, reason: "needs you" }],
  needsYou: [],
  next: [GROUP],
  discard: [],
  startedAt: "2026-12-02T09:05:00.000Z",
  updatedAt: "2026-12-02T09:06:00.000Z",
  preview: null,
};

describe("fix all wrappers", () => {
  it("reads the state through agent_fix_all_state", async () => {
    const calls: string[] = [];
    mockIPC((command) => {
      if (command === "sidecar_port") return 12345;
      calls.push(command);
      if (command === "agent_fix_all_state") return { state: RUNNING };
      return null;
    });
    expect(await getFixAll()).toEqual(RUNNING);
    expect(calls).toEqual(["agent_fix_all_state"]);
  });

  it("accepts an idle state with its preview", async () => {
    const idle: FixAllState = {
      ...RUNNING,
      status: "idle",
      step: null,
      branch: null,
      phase: null,
      current: null,
      done: [],
      setAside: [],
      next: [],
      preview: {
        fixable: 4,
        phases: { clear: 1, safety: 1, correct: 1, consolidate: 0, restructure: 1 },
        needsYou: [GROUP.findings[0]],
        branch: "gg/fix-all-20261202-0905",
      },
    };
    mockIPC((command) => {
      if (command === "sidecar_port") return 12345;
      if (command === "agent_fix_all_state") return { state: idle };
      return null;
    });
    expect(await getFixAll()).toEqual(idle);
  });

  it("reads the run's folder and session, and a state from a sidecar without them", async () => {
    const at = { worktree: "/wt/gg-fix-all-x", sessionPath: "/wt/gg-fix-all-x/s.jsonl" };
    for (const [state, want] of [
      [{ ...RUNNING, ...at }, at],
      [RUNNING, { worktree: undefined, sessionPath: undefined }],
    ] as const) {
      mockIPC((command) => {
        if (command === "sidecar_port") return 12345;
        if (command === "agent_fix_all_state") return { state };
        return null;
      });
      const got = await getFixAll();
      expect({ worktree: got.worktree, sessionPath: got.sessionPath }).toEqual(want);
    }
  });

  it("reads the unchecked note, and a state from a sidecar without one", async () => {
    const note = "3 fixes are in Swift code no check runs on, so they're left for you.";
    for (const [state, want] of [
      [{ ...RUNNING, unchecked: note }, note],
      [RUNNING, undefined],
    ] as const) {
      mockIPC((command) => {
        if (command === "sidecar_port") return 12345;
        if (command === "agent_fix_all_state") return { state };
        return null;
      });
      expect((await getFixAll()).unchecked).toBe(want);
    }
  });

  it("refuses a malformed state", async () => {
    for (const bad of [
      null,
      { state: { ...RUNNING, unchecked: 3 } },
      { state: { ...RUNNING, status: "exploded" } },
      { state: { ...RUNNING, phase: "later" } },
      { state: { ...RUNNING, done: [{ group: GROUP }] } },
      { state: { ...RUNNING, total: -1 } },
      { state: { ...RUNNING, preview: { fixable: 1 } } },
      { state: { ...RUNNING, worktree: 7 } },
      { state: { ...RUNNING, sessionPath: { path: "/x" } } },
    ]) {
      mockIPC((command) => {
        if (command === "sidecar_port") return 12345;
        if (command === "agent_fix_all_state") return bad;
        return null;
      });
      await expect(getFixAll()).rejects.toThrow(/unreadable/);
    }
  });

  it("starts, surfacing a refused start's reason", async () => {
    mockIPC((command) => {
      if (command === "sidecar_port") return 12345;
      if (command === "agent_fix_all_start") return { state: RUNNING };
      return null;
    });
    expect((await startFixAll()).status).toBe("running");
    mockIPC((command) => {
      if (command === "sidecar_port") return 12345;
      if (command === "agent_fix_all_start") throw "There is 1 uncommitted file.";
      return null;
    });
    await expect(startFixAll()).rejects.toThrow("There is 1 uncommitted file.");
  });

  it("sends controls with their action and the restructure confirmation", async () => {
    const calls: unknown[] = [];
    mockIPC((command, args) => {
      if (command === "sidecar_port") return 12345;
      if (command === "agent_fix_all_control") {
        calls.push(args);
        return { state: { ...RUNNING, status: "paused" } };
      }
      return null;
    });
    await controlFixAll("pause");
    await controlFixAll("resume", { confirmRestructure: true });
    expect((await controlFixAll("stop")).status).toBe("paused");
    expect(calls).toEqual([
      { action: "pause", confirmRestructure: null },
      { action: "resume", confirmRestructure: true },
      { action: "stop", confirmRestructure: null },
    ]);
    mockIPC((command) => {
      if (command === "sidecar_port") return 12345;
      if (command === "agent_fix_all_control") throw "No run is working.";
      return null;
    });
    await expect(controlFixAll("pause")).rejects.toThrow("No run is working.");
  });
});
