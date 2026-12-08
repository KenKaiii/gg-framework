import { describe, expect, it } from "vitest";
import { phoneRunStatus } from "./phone-status.js";

describe("phoneRunStatus", () => {
  const base = {
    id: "s",
    cwd: "/p",
    sessionPath: "/s.jsonl",
    title: " Fix login ",
    busy: false,
    awaitsUser: false,
    outcome: null,
  };
  const proof = {
    id: "p",
    title: "t",
    stage: "pass" as const,
    target: "web" as const,
    createdAt: "",
    updatedAt: "",
    stepsPassed: 1,
    stepsTotal: 1,
    sessionPath: "/s.jsonl",
  };

  it("says working, needs you, done or failed, with the run's own Proof once it ends", () => {
    expect(phoneRunStatus({ ...base, busy: true }, proof)).not.toHaveProperty("proof");
    expect(phoneRunStatus({ ...base, busy: true }, proof).state).toBe("working");
    expect(phoneRunStatus({ ...base, busy: true, awaitsUser: true }, proof).state).toBe(
      "needs_you",
    );
    expect(phoneRunStatus({ ...base, outcome: "failed" }, undefined).state).toBe("failed");
    expect(phoneRunStatus(base, proof)).toMatchObject({
      state: "done",
      title: "Fix login",
      proof: { id: "p" },
    });
    expect(phoneRunStatus(base, { ...proof, sessionPath: "/other.jsonl" }).proof).toBeUndefined();
  });
});
