// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { GitReviewPane } from "./GitReviewPane";
import { getGitMergeImpact, getGitReview, undoTurn } from "./agent";
vi.mock("./agent", () => ({
  getGitMergeImpact: vi.fn(),
  getGitReview: vi.fn(),
  undoTurn: vi.fn(),
}));
afterEach(cleanup);
it("waits for the active checkout before requesting a restored turn", async () => {
  const review = vi.mocked(getGitReview);
  review.mockClear().mockResolvedValue({ files: [], selection: { paths: [], fingerprint: "" } });
  const pane = (pending: boolean) => (
    <GitReviewPane
      pending={pending}
      initialTurn
      running={false}
      turn={{ conversationId: "chat", runId: "saved", count: 1, uncertain: false }}
    >
      {() => null}
    </GitReviewPane>
  );
  const view = render(pane(true));
  const turn = screen.getByText("This turn");
  expect(turn.closest("[inert]")).not.toBeNull();
  expect(review).not.toHaveBeenCalled();
  await act(async () => view.rerender(pane(false)));
  expect(review).toHaveBeenCalledExactlyOnceWith("turn", undefined, "saved");
  expect(screen.getByText("This turn")).toBe(turn);
});

it("binds a line range to its turn and keeps the edit if sending is refused", async () => {
  vi.mocked(getGitReview).mockResolvedValue({
    files: [{ path: "a.ts", patch: "@@ -1 +7,2 @@\n+first\n+second" }],
    selection: { paths: [], fingerprint: "" },
  });
  const send = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
  render(
    <GitReviewPane
      initialTurn
      turn={{ conversationId: "chat", runId: "run", count: 1, uncertain: true }}
      running={false}
      onSend={send}
    >
      {() => null}
    </GitReviewPane>,
  );
  fireEvent.click(await screen.findByText("a.ts"));
  expect(getGitReview).toHaveBeenCalledWith("turn", undefined, "run");
  fireEvent.click(await screen.findByText(/first/));
  fireEvent.click(screen.getByText(/second/), { shiftKey: true });
  fireEvent.change(screen.getByLabelText("Private review note"), { target: { value: "fix this" } });
  expect(screen.queryByRole("button", { name: "Discard note" })).toBeNull();
  fireEvent.click(screen.getByText("Add note"));
  expect(send).not.toHaveBeenCalled();
  const saved = screen.getByRole("listitem");
  expect(saved.contains(screen.getByText("fix this"))).toBe(true);
  expect(saved.matches(".sp-row, .deck")).toBe(false);
  expect(screen.getByText("a.ts:7–8").closest("[title]")).toBeNull();
  const newNote = screen.getByLabelText("Private review note");
  expect(screen.getAllByRole("textbox")).toEqual([newNote]);
  expect(newNote.matches(".deck-box > .deck-main .inputrow .input-stack .input")).toBe(true);
  fireEvent.change(newNote, { target: { value: "Another draft" } });
  fireEvent.click(screen.getByRole("button", { name: "Edit note 1" }));
  const editing = screen.getByLabelText("Edit private note");
  expect(editing).toBe(newNote);
  expect(screen.getByDisplayValue("fix this")).toBe(editing);
  fireEvent.change(editing, { target: { value: "Not saved" } });
  fireEvent.keyDown(editing, { key: "Escape" });
  expect(screen.getByText("fix this")).toBeTruthy();
  expect(screen.getByDisplayValue("Another draft")).toBe(newNote);
  fireEvent.click(screen.getByRole("button", { name: "Edit note 1" }));
  fireEvent.change(editing, { target: { value: "check return" } });
  fireEvent.click(screen.getByText("Save changes"));
  expect(screen.getByText("check return")).toBeTruthy();
  expect(screen.getByDisplayValue("Another draft")).toBe(newNote);
  expect(send).not.toHaveBeenCalled();
  const list = screen.getByRole("list", { name: "Private notes" });
  Object.defineProperty(list, "scrollHeight", { value: 180 });
  fireEvent.keyDown(newNote, { key: "Enter" });
  expect(list.scrollTop).toBe(180);
  list.scrollTop = 0;
  fireEvent.click(screen.getByRole("button", { name: "Remove note 2" }));
  expect(list.scrollTop).toBe(0);
  expect(screen.queryByText("Another draft")).toBeNull();
  fireEvent.click(screen.getByText("Send 1 note"));
  expect(send).toHaveBeenCalledWith(
    expect.stringContaining("a.ts:7–8\ncheck return"),
    "Review notes",
  );
  await waitFor(() => expect(screen.getByText("Send 1 note").hasAttribute("disabled")).toBe(false));
  fireEvent.click(screen.getByText("Send 1 note"));
  await waitFor(() => expect(screen.queryByText("check return")).toBeNull());
});

it("keeps notes private and available to retry when delivery fails asynchronously", async () => {
  vi.mocked(getGitReview).mockResolvedValue({
    files: [{ path: "a.ts", patch: "@@ -0,0 +1 @@\n+line" }],
    selection: { paths: [], fingerprint: "" },
  });
  let refuse!: (reason: Error) => void;
  const send = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<boolean>((_, reject) => {
          refuse = reject;
        }),
    )
    .mockResolvedValue(true);
  render(
    <GitReviewPane running={false} onSend={send}>
      {(open) => <button onClick={() => open("a.ts")}>Open</button>}
    </GitReviewPane>,
  );
  fireEvent.click(screen.getByText("Open"));
  fireEvent.change(await screen.findByLabelText("Private review note"), {
    target: { value: "keep me" },
  });
  fireEvent.click(screen.getByText("Add note"));
  fireEvent.click(screen.getByText("Send 1 note"));
  fireEvent.click(screen.getByText("Send 1 note"));
  expect(send).toHaveBeenCalledTimes(1);
  await act(async () => refuse(new Error("offline")));
  expect(screen.getByText("keep me")).toBeTruthy();
  fireEvent.click(screen.getByText("Send 1 note"));
  await waitFor(() => expect(screen.queryByText("keep me")).toBeNull());
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
});

it("keeps a removed note inert through its exit and renumbers the remaining actions immediately", async () => {
  const original = Object.getOwnPropertyDescriptor(Element.prototype, "animate");
  Object.defineProperty(Element.prototype, "animate", { configurable: true, value: vi.fn() });
  try {
    vi.mocked(getGitReview).mockResolvedValue({
      files: [{ path: "a.ts", patch: "@@ -0,0 +1 @@\n+first" }],
      selection: { paths: [], fingerprint: "" },
    });
    render(
      <GitReviewPane running={false}>
        {(open) => <button onClick={() => open("a.ts")}>Open</button>}
      </GitReviewPane>,
    );
    fireEvent.click(screen.getByText("Open"));
    const editor = await screen.findByLabelText("Private review note");
    for (const value of ["First note", "Second note"]) {
      fireEvent.change(editor, { target: { value } });
      fireEvent.click(screen.getByText("Add note"));
    }
    const remove = screen.getByRole("button", { name: "Remove note 1" });
    remove.focus();
    fireEvent.click(remove);
    expect(document.activeElement).toBe(editor);
    expect(screen.getByText("First note").closest('[inert][aria-hidden="true"]')).not.toBeNull();
    expect(screen.getByRole("button", { name: "Edit note 1" }).closest("li")).toBe(
      screen.getByText("Second note").closest("li"),
    );
    expect(screen.getByText("Send 1 note")).toBeTruthy();
  } finally {
    if (original) Object.defineProperty(Element.prototype, "animate", original);
    else Reflect.deleteProperty(Element.prototype, "animate");
  }
});

it("explains only the selected scope and reveals actual hunks with next and previous", async () => {
  vi.mocked(getGitReview).mockResolvedValue({
    files: [
      { path: "one.ts", patch: "@@ -0,0 +1 @@\n+export function read(){}" },
      { path: "two.ts", patch: "GIT binary patch" },
    ],
    selection: { paths: [], fingerprint: "" },
  });
  render(<GitReviewPane running={false}>{() => null}</GitReviewPane>);
  fireEvent.click(screen.getByText("Explain changes"));
  expect(await screen.findByText(/declarations: read/)).toBeTruthy();
  expect(screen.getByText("@@ -0,0 +1 @@")).toBeTruthy();
  fireEvent.click(screen.getByText("Next"));
  expect(screen.getByText(/Binary change/)).toBeTruthy();
  fireEvent.click(screen.getByText("Previous"));
  expect(screen.getByText(/one.ts/)).toBeTruthy();
});

it("only calls undo with confirmation after the reverse patch is reviewed", async () => {
  vi.mocked(undoTurn)
    .mockResolvedValueOnce({ patch: "-change", confirmation: "one" })
    .mockResolvedValueOnce({ recovery: "backup" });
  render(
    <GitReviewPane
      initialTurn
      running={false}
      turn={{ count: 1, conversationId: "c", runId: "r", uncertain: false }}
    >
      {() => null}
    </GitReviewPane>,
  );
  fireEvent.click(screen.getByText("Undo this turn"));
  expect(await screen.findByText("-change")).toBeTruthy();
  expect(undoTurn).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Confirm undo"));
  expect(await screen.findByText(/Recovery copy: backup/)).toBeTruthy();
  expect(undoTurn).toHaveBeenLastCalledWith("r", "one");
});

it("checks the opened staged file and offers retry without claiming an unavailable merge is clear", async () => {
  const selection = { paths: ["one"], fingerprint: "f".repeat(64) };
  vi.mocked(getGitReview).mockResolvedValue({
    files: [{ path: "one", patch: "+line" }],
    selection,
  });
  vi.mocked(getGitMergeImpact)
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce({
      fingerprint: selection.fingerprint,
      tasks: [{ task: "other", status: "not-checked", reason: "Unavailable" }],
    });
  render(<GitReviewPane running={false}>{() => null}</GitReviewPane>);
  fireEvent.click(screen.getByText("Staged"));
  fireEvent.click(await screen.findByText("one"));
  fireEvent.click(await screen.findByText("Merge impact"));
  expect(getGitMergeImpact).toHaveBeenCalledWith(selection);
  expect(await screen.findByText(/Refresh the staged patch/)).toBeTruthy();
  fireEvent.click(screen.getByText("Recheck merge impact"));
  expect(await screen.findByText(/Unavailable/)).toBeTruthy();
  expect(screen.queryByText(/Clear/)).toBeNull();
});

it("returns to the worktree row with Escape and keeps an unfinished note on the selected lines", async () => {
  const path = "src/review.ts";
  const patch =
    'diff --git a/src/review.ts b/src/review.ts\nindex 123..456\n--- a/src/review.ts\n+++ b/src/review.ts\n@@ -12 +20,2 @@\n-const was = 2;\n+const next = 3;\n+const plain = "<img src=x>";';
  vi.mocked(getGitReview).mockResolvedValue({
    files: [{ path, patch }],
    selection: { paths: [], fingerprint: "" },
  });
  render(
    <GitReviewPane running={false}>
      {(open) => (
        <button data-review-file={path} onClick={() => open(path)}>
          review.ts
        </button>
      )}
    </GitReviewPane>,
  );
  const open = () => fireEvent.click(screen.getByRole("button", { name: "review.ts" }));
  open();
  const editor = await screen.findByLabelText("Private review note");
  expect(editor.title).toBe("Select a line or Shift-click a range");
  expect(editor.closest(".review-editor")?.querySelector(".deck-rail")?.childElementCount).toBe(0);
  const diff = screen.getByRole("region", { name: "File diff" });
  expect(diff.querySelector(".hljs-keyword")?.textContent).toBe("const");
  expect(diff.querySelector("img")).toBeNull();
  expect(diff.textContent).not.toContain("diff --git");
  expect(screen.getByRole("button", { name: /Removed line 12/ }).dataset.kind).toBe("del");
  const first = screen.getByRole("button", { name: /Added line 20/ });
  fireEvent.click(first);
  fireEvent.keyDown(first, { key: "ArrowDown", shiftKey: true });
  expect(screen.getByText("Lines 20–21")).toBeTruthy();
  fireEvent.change(editor, { target: { value: "Keep this draft" } });
  fireEvent.keyDown(editor, { key: "Escape" });
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "review.ts" }));
  open();
  expect(await screen.findByDisplayValue("Keep this draft")).toBeTruthy();
  expect(screen.getByText("Lines 20–21")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Back to files" }));
  expect(screen.getByRole("button", { name: "review.ts" })).toBeTruthy();
});

it("keeps Back available while reading and ignores a late patch", async () => {
  let resolve!: (r: Awaited<ReturnType<typeof getGitReview>>) => void;
  vi.mocked(getGitReview).mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  render(
    <GitReviewPane running={false}>
      {(open) => <button onClick={() => open("slow.md")}>Read</button>}
    </GitReviewPane>,
  );
  fireEvent.click(screen.getByText("Read"));
  expect(
    screen.getByRole("status", { name: "Reading file changes" }).querySelector(".skeleton"),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Back to files" }));
  resolve({
    files: [{ path: "slow.md", patch: "@@ -0,0 +1 @@\n+## Example" }],
    selection: { paths: [], fingerprint: "" },
  });
  expect(await screen.findByText("Read")).toBeTruthy();
  expect(screen.queryByLabelText("Private review note")).toBeNull();
});

it("shows the highlighted hunk in the tour without opening raw patch disclosures", async () => {
  vi.mocked(getGitReview).mockResolvedValue({
    files: [{ path: "docs/guide.md", patch: "@@ -1 +1 @@\n+## Workspace interactions" }],
    selection: { paths: [], fingerprint: "" },
  });
  render(<GitReviewPane running={false}>{() => <p>Worktree</p>}</GitReviewPane>);
  fireEvent.click(screen.getByText("Explain changes"));
  expect(await screen.findByText(/New or edited headings: Workspace interactions/)).toBeTruthy();
  expect(
    screen.getByRole("region", { name: "File diff" }).querySelector(".hljs-section")?.textContent,
  ).toContain("Workspace interactions");
  fireEvent.click(screen.getByRole("button", { name: "Back to files" }));
  expect(screen.getByText("Worktree")).toBeTruthy();
});

it("keeps unfamiliar and extensionless file contents as literal text", async () => {
  const files = ["samples/file.unlistedformat", "samples/README"].map((path) => ({
    path,
    patch: "@@ -1 +1 @@\n+<img src=not-a-request>",
  }));
  vi.mocked(getGitReview).mockResolvedValue({ files, selection: { paths: [], fingerprint: "" } });
  render(
    <GitReviewPane running={false}>
      {(open) => (
        <>
          {files.map(({ path }) => (
            <button key={path} onClick={() => open(path)}>
              {path}
            </button>
          ))}
        </>
      )}
    </GitReviewPane>,
  );
  for (const { path } of files) {
    fireEvent.click(screen.getByText(path));
    const diff = await screen.findByRole("region", { name: "File diff" });
    expect(diff.querySelector("code")?.textContent).toBe("<img src=not-a-request>");
    expect(diff.querySelector("img")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to files" }));
  }
});
