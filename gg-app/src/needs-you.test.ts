// @vitest-environment jsdom
import { expect, it } from "vitest";
import type { BackgroundSession, PlayRequest, WindowSession } from "./agent";
import { nextRequest, waitingRequests } from "./needs-you";
const live: WindowSession = {
  label: "second",
  mode: "code",
  cwd: "/p",
  sessionPath: "/s/a",
  title: "Live",
  status: "ask",
  requestAt: 3,
};
const held: BackgroundSession = {
  sessionId: "b",
  sessionPath: "/s/b",
  cwd: "/p",
  mode: "code",
  chatAgent: "general",
  title: "Plan",
  status: "plan",
  requestAt: 1,
};
const play: PlayRequest = {
  sessionId: "p",
  channelId: "c",
  sessionPath: "/play",
  project: null,
  askId: "ask-1",
  questions: [{ id: "q", kind: "text", question: "Where?" }],
  requestAt: 2,
};
it("lists each request once, oldest first and keeps the target when skipping", () => {
  const rows = waitingRequests(
    [live],
    [held, { ...held, sessionPath: live.sessionPath }],
    [play, play],
    "main",
  );
  expect(rows.map((r) => r.title)).toEqual(["Plan", "Where?", "Live"]);
  expect(nextRequest(rows, rows[0].key)?.play).toBe(play);
  expect(nextRequest(rows, rows[1].key)?.window).toBe("second");
  expect(nextRequest(rows, rows[2].key)).toBe(rows[0]);
  expect(nextRequest(rows.slice(1), rows[0].key)?.play).toBe(play);
});
it("a loaded window supersedes a stale detached request", () => {
  expect(
    waitingRequests(
      [{ ...live, status: "ok" }],
      [{ ...held, sessionPath: live.sessionPath }],
      [],
      "main",
    ),
  ).toEqual([]);
});
