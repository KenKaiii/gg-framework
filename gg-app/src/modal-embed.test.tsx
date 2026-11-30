// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Modal } from "./Modal";
import { withViewTransition } from "./view-transition";

// Pill comes from settings-ui, whose ./agent import needs the Tauri runtime.
vi.mock("./agent", () => ({ openUrl: vi.fn() }));
vi.mock("./view-transition", () => ({
  withViewTransition: vi.fn((update: () => void) => update()),
}));
import { EmbeddedModal, ModalDismissButton } from "./modal-embed";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function Panel({ onClose }: { onClose: () => void }): React.ReactElement {
  return (
    <Modal title="Panel" onClose={onClose}>
      <p>Panel body</p>
      <ModalDismissButton onClick={onClose}>Cancel</ModalDismissButton>
    </Modal>
  );
}

describe("Modal embedding", () => {
  it("keeps disabled and async-owned dismissals out of the transition helper", () => {
    const dismiss = vi.fn();
    const { rerender } = render(
      <ModalDismissButton onClick={dismiss} disabled>
        Cancel
      </ModalDismissButton>,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(dismiss).not.toHaveBeenCalled();
    rerender(
      <ModalDismissButton onClick={dismiss} animateDismiss={false}>
        Cancel
      </ModalDismissButton>,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(dismiss).toHaveBeenCalledOnce();
    expect(withViewTransition).not.toHaveBeenCalled();
  });

  it("is a dialog with its Cancel button by default", () => {
    const onClose = vi.fn();
    render(<Panel onClose={onClose} />);

    expect(screen.getByRole("dialog", { name: "Panel" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(withViewTransition).toHaveBeenCalledOnce();
  });

  it("renders as a page section inside EmbeddedModal, without dismiss controls", () => {
    render(
      <EmbeddedModal>
        <Panel onClose={vi.fn()} />
      </EmbeddedModal>,
    );

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("region", { name: "Panel" })).toBeTruthy();
    expect(screen.getByText("Panel body")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });

  it("opens a real dialog from inside an embedded page", () => {
    render(
      <EmbeddedModal>
        <Modal title="Page" onClose={vi.fn()}>
          <Modal title="Nested" onClose={vi.fn()}>
            <ModalDismissButton onClick={vi.fn()}>Cancel</ModalDismissButton>
          </Modal>
        </Modal>
      </EmbeddedModal>,
    );

    expect(screen.getByRole("region", { name: "Page" })).toBeTruthy();
    const nested = screen.getByRole("dialog", { name: "Nested" });
    // The nested dialog is a normal one: its own Cancel shows.
    expect(nested.querySelector("button.cs-pill")?.textContent).toBe("Cancel");
  });
});
