import { expect, it } from "vitest";
import type { AppMarkerPayload } from "@kenkaiiii/gg-engine/internal/core/session-manager.js";
import { createWorkerOutcomeRecorder, workerOutcomes } from "./worker-outcomes.js";

function setup() {
  const markers: AppMarkerPayload[] = [];
  const note = createWorkerOutcomeRecorder({
    markers: () => markers,
    save: (data) => markers.push({ version: 1, kind: "agent_end", afterMessageCount: 0, data }),
  });
  return { markers, note, outcome: (id: string) => workerOutcomes(markers).get(id) };
}

it("remembers a failure once, through the idle worker's later closing", () => {
  const { markers, note, outcome } = setup();
  note({ agent_id: "a", state: "running" });
  note({ agent_id: "a", state: "failed", error: "boom" });
  note({ agent_id: "a", state: "failed", error: "boom" });
  note({ agent_id: "a", state: "closed", error: "boom" });
  expect(outcome("a")).toBe("failed");
  expect(markers).toHaveLength(1);
});

it("keeps a stopped worker stopped after it is closed, and a cut-off one too", () => {
  const { note, outcome } = setup();
  note({ agent_id: "a", state: "running" });
  note({ agent_id: "a", state: "interrupted" });
  note({ agent_id: "a", state: "reaped" });
  note({ agent_id: "b", state: "starting" });
  note({ agent_id: "b", state: "closed" });
  expect([outcome("a"), outcome("b")]).toEqual(["interrupted", "interrupted"]);
});

it("saves a success only when a follow-up fixed an earlier failure", () => {
  const { markers, note, outcome } = setup();
  note({ agent_id: "a", state: "completed" });
  expect(markers).toEqual([]);
  note({ agent_id: "a", state: "failed" });
  note({ agent_id: "a", state: "running" });
  note({ agent_id: "a", state: "completed" });
  expect(outcome("a")).toBe("completed");
});
