// @vitest-environment jsdom
import { holdModalExit } from "./modal-exit.test-support";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Modal } from "./Modal";
import { ModalDismissButton } from "./modal-embed";
import { withViewTransition } from "./view-transition";

vi.mock("./agent", () => ({ openUrl: vi.fn() }));
vi.mock("./view-transition", { spy: true });

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("Modal", () => {
  it.each(["Escape", "Close", "Cancel", "backdrop"])(
    "uses one dismissal transition for %s",
    async (path) => {
      const onClose = vi.fn();
      render(
        <Modal title="Evidence" onClose={onClose}>
          <ModalDismissButton onClick={onClose}>Cancel</ModalDismissButton>
        </Modal>,
      );
      const panel = screen.getByRole("dialog");
      const { animations, finish } = holdModalExit(panel);
      if (path === "Escape") fireEvent.keyDown(document, { key: "Escape" });
      else if (path === "backdrop") {
        const backdrop = document.querySelector(".modal-backdrop");
        if (!backdrop) throw new Error("Missing backdrop");
        fireEvent.mouseDown(backdrop);
      } else fireEvent.click(screen.getByRole("button", { name: path }));
      fireEvent.keyDown(document, { key: "Escape" });
      fireEvent.mouseDown(panel.parentElement!);
      expect(animations).toHaveBeenCalledOnce();
      expect(withViewTransition).not.toHaveBeenCalled();
      expect(panel.inert).toBe(true);
      expect(panel.parentElement?.hasAttribute("data-exiting")).toBe(true);
      expect(onClose).not.toHaveBeenCalled();
      await act(async () => finish());
      expect(onClose).toHaveBeenCalledOnce();
    },
  );

  it("dismisses only the top dialog, even on repeated Escape during its fade", async () => {
    const parent = vi.fn();
    const child = vi.fn();
    render(
      <>
        <Modal title="Parent" onClose={parent}>
          First
        </Modal>
        <Modal title="Child" onClose={child}>
          Second
        </Modal>
      </>,
    );
    const { cancel } = holdModalExit(screen.getByRole("dialog", { name: "Child" }));
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.keyDown(document, { key: "Escape" });
    await act(async () => cancel());
    expect(child).toHaveBeenCalledOnce();
    expect(parent).not.toHaveBeenCalled();
  });

  it("does not run a stale dismissal if navigation already removed the dialog", async () => {
    const remove = vi.fn();
    const { unmount } = render(
      <Modal title="Preview" onClose={remove}>
        First
      </Modal>,
    );
    const { finish } = holdModalExit(screen.getByRole("dialog"));
    fireEvent.keyDown(document, { key: "Escape" });
    unmount();
    await act(async () => finish());
    expect(remove).not.toHaveBeenCalled();
  });

  it("skips the wait for reduced motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const remove = vi.fn();
    render(
      <Modal title="Preview" onClose={remove}>
        First
      </Modal>,
    );
    const { animations } = holdModalExit(screen.getByRole("dialog"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(animations).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledOnce();
  });

  it("exposes dialog semantics, closes on Escape, and returns focus", () => {
    const onClose = vi.fn();
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const { unmount } = render(
      <Modal title="Evidence" onClose={onClose}>
        <button type="button" data-modal-initial-focus>
          First action
        </button>
      </Modal>,
    );

    const dialog = screen.getByRole("dialog", { name: "Evidence" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(screen.getByRole("button", { name: "First action" })).toBe(document.activeElement);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();

    unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("contains Tab focus and only dismisses from the backdrop itself", () => {
    const onClose = vi.fn();
    render(
      <Modal title="Evidence" onClose={onClose}>
        <button type="button" data-modal-initial-focus>
          First
        </button>
        <button type="button">Last</button>
      </Modal>,
    );
    const first = screen.getByRole("button", { name: "First" });
    const last = screen.getByRole("button", { name: "Last" });
    const close = screen.getByRole("button", { name: "Close" });
    expect(document.activeElement).toBe(first);
    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(close);
    close.focus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);

    fireEvent.mouseDown(screen.getByRole("dialog"));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(document.querySelector(".modal-backdrop")!);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("focuses the selected tab and uses the latest close callback", () => {
    const firstClose = vi.fn();
    const latestClose = vi.fn();
    const content = (onClose: () => void): React.ReactElement => (
      <Modal title="Brain" onClose={onClose}>
        <div role="tablist" aria-label="Memory type">
          <button type="button" role="tab" aria-selected="true">
            Memories
          </button>
          <button type="button" role="tab" aria-selected="false" tabIndex={-1}>
            Jiwa
          </button>
        </div>
      </Modal>
    );
    const { rerender } = render(content(firstClose));

    expect(screen.getByRole("tab", { name: "Memories" })).toBe(document.activeElement);
    rerender(content(latestClose));
    fireEvent.keyDown(document, { key: "Escape" });

    expect(firstClose).not.toHaveBeenCalled();
    expect(latestClose).toHaveBeenCalledOnce();
  });
});
