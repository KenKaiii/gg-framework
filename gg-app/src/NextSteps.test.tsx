// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NextSteps } from "./NextSteps";
import { nextSteps } from "./agent";
vi.mock("./agent", () => ({ nextSteps: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const source = { conversationId: "chat", runId: "run" };
it("needs prerequisites and explicit consent, and never submits twice", async () => {
  vi.mocked(nextSteps)
    .mockResolvedValueOnce({
      ...source,
      steps: [
        { id: 1, text: "Add tests", status: "available" },
        { id: 2, text: "Run tests", status: "available", after: 1 },
      ],
    })
    .mockImplementation(() => new Promise(() => {}));
  render(<NextSteps source={source} disabled={false} onClose={vi.fn()} />);
  const [first, second, confirm] = await screen.findAllByRole("checkbox");
  const run = screen.getByRole<HTMLButtonElement>("button", { name: "Run in background" });
  fireEvent.click(second);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Run here" }).disabled).toBe(true);
  fireEvent.click(first);
  expect(run.disabled).toBe(true);
  fireEvent.click(confirm);
  fireEvent.click(run);
  fireEvent.click(run);
  expect(nextSteps).toHaveBeenCalledTimes(2);
  expect(nextSteps).toHaveBeenLastCalledWith({
    ...source,
    action: "background",
    selected: [2, 1],
    confirmExtraUsage: true,
  });
});
