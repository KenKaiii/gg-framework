// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { reviewExport, saveReview } from "./agent";
import { ShareReview } from "./ShareReview";
vi.mock("./agent", () => ({ reviewExport: vi.fn(), saveReview: vi.fn() }));
afterEach(cleanup);
it("requires a fresh preview for each selection, then saves only that exact digest", async () => {
  const choices = [
    { id: "one", kind: "file" as const, label: "file.ts" },
    { id: "two", kind: "evidence" as const, label: "image.png" },
  ];
  const source = { conversationId: "c", scope: "turn" as const, runId: "r" };
  vi.mocked(reviewExport)
    .mockResolvedValueOnce({ choices })
    .mockResolvedValue({ choices, html: "<!doctype html><pre>ok</pre>", digest: "checked" });
  vi.mocked(saveReview).mockResolvedValue(true);
  const close = vi.fn();
  render(<ShareReview source={source} onClose={close} />);
  const [first] = await screen.findAllByRole("checkbox");
  expect(screen.getByText("Preview selection").hasAttribute("disabled")).toBe(true);
  fireEvent.click(first);
  fireEvent.click(screen.getByText("Preview selection"));
  const frame = await screen.findByTitle("Selected review preview");
  expect(frame.getAttribute("sandbox")).toBe("");
  expect(frame.classList.contains("code-preview-frame")).toBe(true);
  expect(frame.getAttribute("srcdoc")).toBe("<!doctype html><pre>ok</pre>");
  expect(saveReview).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Edit selection"));
  expect(screen.queryByText("Save HTML")).toBeNull();
  fireEvent.click(screen.getByText("Preview selection"));
  fireEvent.click(await screen.findByText("Save HTML"));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(saveReview).toHaveBeenCalledWith({ ...source, selected: ["one"], digest: "checked" });
});

it("selects only filtered files in bulk and keeps Proofs separate until explicitly included", async () => {
  const files = Array.from({ length: 15 }, (_, i) => ({
    id: `f${i}`,
    kind: "file" as const,
    label: `${i < 3 ? "src" : "test"}/${i}.ts`,
  }));
  const choices = [...files, { id: "proof", kind: "evidence" as const, label: "Recording" }];
  vi.mocked(reviewExport)
    .mockResolvedValueOnce({ choices })
    .mockResolvedValueOnce({ choices, html: "<!doctype html><p>Preview</p>", digest: "preview" });
  render(<ShareReview source={{ conversationId: "test", scope: "all" }} onClose={() => {}} />);
  const filter = await screen.findByRole("searchbox");
  expect(screen.queryAllByRole("checkbox", { checked: true })).toHaveLength(0);
  fireEvent.click(screen.getByText("Select all"));
  expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(15);
  fireEvent.click(screen.getByRole("button", { name: "Changed files", expanded: true }));
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  expect(screen.getByRole("checkbox", { name: "Recording", checked: false })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Selected" }));
  expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(15);
  fireEvent.click(screen.getByText("Clear"));
  fireEvent.change(filter, { target: { value: "SRC/" } });
  fireEvent.click(screen.getByText("Select matches"));
  fireEvent.click(screen.getByText("Preview selection"));
  expect(await screen.findByTitle("Selected review preview")).toBeTruthy();
  expect(reviewExport).toHaveBeenLastCalledWith({
    conversationId: "test",
    scope: "all",
    selected: ["f0", "f1", "f2"],
  });
  fireEvent.click(screen.getByText("Edit selection"));
  expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(3);
});
