// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { FileMentionMenu } from "./FileMentionMenu";

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(cleanup);

const base = { activeIndex: 0, isRecent: false, onSelect: vi.fn(), onHover: vi.fn() };

describe("FileMentionMenu", () => {
  it("lists files as options of a labelled listbox", () => {
    render(<FileMentionMenu {...base} files={[{ path: "src/app.ts", name: "app.ts" }]} />);
    expect(screen.getByRole("listbox", { name: "Files" })).toBeTruthy();
    expect(screen.getByRole("option", { name: /app\.ts/ })).toBeTruthy();
  });

  it("shows placeholder rows while the search is out", () => {
    const { container } = render(<FileMentionMenu {...base} files={[]} query="ap" loading />);
    expect(container.querySelectorAll(".menu-placeholder")).toHaveLength(3);
    expect(screen.queryByText(/No files/)).toBeNull();
  });

  it("says so when no file matches", () => {
    render(<FileMentionMenu {...base} files={[]} query="zz" />);
    expect(screen.getByText("No files matching “zz”")).toBeTruthy();
  });

  it("says no files were found before anything is typed", () => {
    render(<FileMentionMenu {...base} files={[]} query="" />);
    expect(screen.getByText("No files found")).toBeTruthy();
  });
});
