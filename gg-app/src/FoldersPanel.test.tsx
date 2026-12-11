// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FoldersPanel } from "./FoldersPanel";

afterEach(cleanup);

describe("FoldersPanel", () => {
  it("lists each added folder as a row with its own Remove key", () => {
    const onRemove = vi.fn();
    render(<FoldersPanel roots={["/w/sdk", "/w/docs/"]} busy={null} onRemove={onRemove} />);
    const remove = screen.getByRole("button", { name: "Remove docs" });
    expect(remove.getAttribute("title")).toBe("Remove");
    expect(remove.classList.contains("key")).toBe(true);
    fireEvent.click(remove);
    expect(onRemove).toHaveBeenCalledWith("/w/docs/");
    const row = screen.getByTitle("/w/sdk");
    expect(row.classList.contains("sp-row")).toBe(true);
    expect(row.getAttribute("data-dust")).toBe("");
    expect(row.querySelector(".sp-row-name")?.textContent).toBe("sdk");
    expect(row.querySelector(".sp-row-detail")?.textContent).toBe("/w");
  });

  it("names Windows folders by their last part", () => {
    render(<FoldersPanel roots={["C:\\work\\api"]} busy={null} onRemove={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Remove api" })).toBeDefined();
    expect(document.querySelector(".sp-row-detail")?.textContent).toBe("C:\\work");
  });

  it("holds every key while one folder is being removed", () => {
    render(<FoldersPanel roots={["/w/sdk", "/w/docs"]} busy="/w/sdk" onRemove={vi.fn()} />);
    for (const key of screen.getAllByRole("button")) expect(key).toHaveProperty("disabled", true);
  });

  it("says so when nothing is added", () => {
    render(<FoldersPanel roots={[]} busy={null} onRemove={vi.fn()} />);
    expect(screen.getByText("No folders added.")).toBeDefined();
  });
});
