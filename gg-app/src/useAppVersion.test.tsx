// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const getVersion = vi.fn(() => Promise.resolve("1.2.3"));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: () => getVersion() }));

import { loadAppVersion, useAppVersion } from "./useAppVersion";

afterEach(cleanup);

function Version(): React.ReactElement {
  return <span data-testid="v">{useAppVersion() ?? "none"}</span>;
}

describe("useAppVersion", () => {
  it("has the version on its first render once it was loaded, asking Tauri only once", async () => {
    await loadAppVersion();
    await loadAppVersion();
    render(<Version />);
    // No waiting: a view mounting later (the home screen) paints its label at once.
    expect(screen.getByTestId("v").textContent).toBe("1.2.3");
    expect(getVersion).toHaveBeenCalledTimes(1);
  });
});
