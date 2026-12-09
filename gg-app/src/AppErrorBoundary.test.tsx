// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AppErrorBoundary } from "./AppErrorBoundary";
import { isAppReady, resetAppReadyForTests } from "./boot";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function Boom(): never {
  throw new Error("render exploded");
}

describe("AppErrorBoundary", () => {
  it("shows a reload panel instead of a blank window when a child throws", () => {
    // React logs caught render errors to console.error; keep the output clean.
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });

    render(
      <AppErrorBoundary>
        <Boom />
      </AppErrorBoundary>,
    );

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("This window hit a problem");
    expect(alert.textContent).toContain("render exploded");
    fireEvent.click(screen.getByRole("button", { name: "Reload window" }));
    expect(reload).toHaveBeenCalledOnce();
    const toggle = screen.getByRole("button", { name: "Error details" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById("app-crash-details")?.hidden).toBe(true);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById("app-crash-details")?.hidden).toBe(false);
  });

  it("copies the error for a bug report", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const writeText = vi.fn(async (_text: string) => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    render(
      <AppErrorBoundary>
        <Boom />
      </AppErrorBoundary>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Copy error" }));
    expect(writeText.mock.calls[0]?.[0]).toContain("render exploded");
    expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy();
  });

  it("renders children untouched when nothing throws", () => {
    render(
      <AppErrorBoundary>
        <p>fine</p>
      </AppErrorBoundary>,
    );
    expect(screen.getByText("fine")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("lifts the launch splash so the crash card shows", () => {
    resetAppReadyForTests();
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <AppErrorBoundary>
        <Boom />
      </AppErrorBoundary>,
    );
    expect(isAppReady()).toBe(true);
  });
});
