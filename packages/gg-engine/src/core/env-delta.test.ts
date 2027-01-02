import { describe, it, expect } from "vitest";
import {
  buildEnvDeltaMessage,
  buildKnowledgeUpdateMessage,
  buildPhonePromptNote,
  fingerprintEnvironment,
  toldByNotes,
} from "./env-delta.js";

describe("buildEnvDeltaMessage", () => {
  it("says nothing when the environment has not moved", () => {
    const env = { additionalRoots: ["/a"], networkAllow: ["example.com"] };

    expect(buildEnvDeltaMessage(env, { ...env })).toBeNull();
  });

  it("says nothing for two empty environments", () => {
    expect(buildEnvDeltaMessage({}, {})).toBeNull();
  });

  it("reports a network allowlist that changed after the prompt was written", () => {
    const message = buildEnvDeltaMessage(
      { networkAllow: ["old.example.com"] },
      { networkAllow: ["new.example.com", "api.example.com"] },
    );

    expect(message?.content).toContain("new.example.com, api.example.com");
    expect(message?.content).not.toContain("old.example.com");
  });

  it("reports an allowlist that stopped restricting hosts", () => {
    const message = buildEnvDeltaMessage({ networkAllow: ["old.example.com"] }, {});

    expect(message?.content).toContain("no longer restricts");
  });

  it("reports changed roots", () => {
    const message = buildEnvDeltaMessage(
      { additionalRoots: ["/one"] },
      { additionalRoots: ["/one", "/two"] },
    );

    expect(message?.content).toContain("/one, /two");
  });

  it("mentions only the fact that changed, so the note stays small", () => {
    const message = buildEnvDeltaMessage(
      { additionalRoots: ["/one"], networkAllow: ["a.example.com"] },
      { additionalRoots: ["/one"], networkAllow: ["b.example.com"] },
    );

    expect(message?.content).toContain("b.example.com");
    expect(message?.content).not.toContain("Additional roots");
  });

  it("stays hidden from the transcript and reads as runtime, not as the user", () => {
    const message = buildEnvDeltaMessage({}, { networkAllow: ["example.com"] });

    expect(message?.provenance).toMatchObject({ source: "runtime", visibility: "hidden" });
  });

  it("is small enough to be cheaper than re-rendering the prompt", () => {
    const message = buildEnvDeltaMessage({}, { networkAllow: ["example.com"] });

    // ~4 chars per token: a few hundred chars is tens of tokens, against the
    // thousands a prompt rebuild invalidates.
    expect((message?.content as string).length).toBeLessThan(500);
  });

  it("treats reordering as a change rather than pretending nothing happened", () => {
    const message = buildEnvDeltaMessage(
      { networkAllow: ["a.example.com", "b.example.com"] },
      { networkAllow: ["b.example.com", "a.example.com"] },
    );

    expect(message).not.toBeNull();
  });
});

describe("fingerprintEnvironment", () => {
  it("matches for equal environments and differs for changed ones", () => {
    expect(fingerprintEnvironment({ networkAllow: ["a"] })).toBe(
      fingerprintEnvironment({ networkAllow: ["a"] }),
    );
    expect(fingerprintEnvironment({ networkAllow: ["a"] })).not.toBe(
      fingerprintEnvironment({ networkAllow: ["b"] }),
    );
  });

  it("ignores absent-vs-empty so a fresh session does not self-trigger", () => {
    expect(fingerprintEnvironment({})).toBe(
      fingerprintEnvironment({ additionalRoots: [], networkAllow: [] }),
    );
  });
});

describe("user away note", () => {
  it("asks for one screenshot-first Proof for visible changes from a phone", () => {
    const msg = buildPhonePromptNote();
    expect(msg.provenance).toMatchObject({ source: "runtime", visibility: "hidden" });
    expect(msg.content).toContain("preceding user message only");
    expect(msg.content).toContain("from their paired phone");
    expect(msg.content).toContain("For visible changes");
    expect(msg.content).toContain("end with one Proof");
    expect(msg.content).toContain("Prefer screenshots");
  });

  it.each(["scheduled", "play", "goal", "fix_all"] as const)(
    "does not request Proof or video for %s",
    (userAway) => {
      const msg = buildEnvDeltaMessage({}, { userAway });
      expect(msg?.content).toContain("Being away alone does not call for a Proof or video");
      expect(msg?.content).not.toMatch(/end with|show screenshots|before a PR/);
      expect(buildEnvDeltaMessage({ userAway }, { userAway })).toBeNull();
    },
  );

  it("does not assume a human is watching the next run", () => {
    const msg = buildEnvDeltaMessage({ userAway: "scheduled" }, {});
    expect(msg?.content).toContain("previous unattended run has ended");
    expect(msg?.content).not.toContain("watching");
  });
});

describe("TLDR note", () => {
  it("sends the TLDR rules when it turns on", () => {
    const msg = buildEnvDeltaMessage({}, { tldr: true });
    expect(msg?.provenance).toMatchObject({ visibility: "hidden" });
    expect(String(msg?.content)).toContain("TLDR mode is on");
    expect(String(msg?.content)).toContain("outcome in one line");
    expect(String(msg?.content)).toContain("under 80 words");
  });

  it("says normal length is back when it turns off", () => {
    const content = String(buildEnvDeltaMessage({ tldr: true }, { tldr: false })?.content);
    expect(content).toContain("TLDR mode is off: reply at your normal length");
    expect(content).not.toContain("TLDR mode is on");
  });

  it("sends nothing while it stays the same, and treats unset as off", () => {
    expect(buildEnvDeltaMessage({ tldr: true }, { tldr: true })).toBeNull();
    expect(buildEnvDeltaMessage({}, { tldr: false })).toBeNull();
  });

  it("reads what the notes left in the history last said, never a person's own words", () => {
    const on = buildEnvDeltaMessage({}, { tldr: true, userAway: "fix_all" })!;
    const off = buildEnvDeltaMessage({ tldr: true, userAway: "fix_all" }, {})!;
    expect(toldByNotes([])).toEqual({});
    expect(toldByNotes([on, { role: "user", content: "hi" }])).toEqual({
      tldr: true,
      userAway: "fix_all",
    });
    expect(toldByNotes([on, off])).toEqual({ tldr: false, userAway: undefined });
    expect(toldByNotes([{ role: "user", content: String(on.content) }])).toEqual({});
  });
});

describe("buildKnowledgeUpdateMessage", () => {
  it("carries the new index as a hidden runtime note", () => {
    const note = buildKnowledgeUpdateMessage("- [API](api.md) · when: adding an endpoint");
    expect(note.provenance).toMatchObject({ source: "runtime", visibility: "hidden" });
    expect(String(note.content)).toContain("## Project knowledge");
    expect(String(note.content)).toContain("[API](api.md)");
  });

  it("says the index is gone when it was removed", () => {
    const note = buildKnowledgeUpdateMessage(null);
    expect(String(note.content)).toContain(".gg/knowledge/index.md was removed");
    expect(String(note.content)).not.toContain("## Project knowledge");
  });
});
