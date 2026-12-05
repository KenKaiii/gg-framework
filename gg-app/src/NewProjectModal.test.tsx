// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createProject, getSettings } from "./agent";
import { NewProjectModal, projectSlug } from "./NewProjectModal";

vi.mock("./agent", () => ({ createProject: vi.fn(), getSettings: vi.fn() }));

const createMock = vi.mocked(createProject);
vi.mocked(getSettings).mockResolvedValue({ projectsRoot: "/Users/me/gg-projects" } as never);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("projectSlug", () => {
  it("turns a typed name into a folder name", () => {
    expect(projectSlug("  My Cool App!! ")).toBe("my-cool-app");
    expect(projectSlug("---")).toBe("");
  });
});

describe("NewProjectModal", () => {
  it("shows where the folder goes and creates it", async () => {
    createMock.mockResolvedValue("/Users/me/gg-projects/my-app");
    const onCreated = vi.fn();
    render(<NewProjectModal onClose={() => {}} onCreated={onCreated} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "My App" } });
    await screen.findByText("/Users/me/gg-projects/my-app");
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("/Users/me/gg-projects/my-app"));
    expect(createMock).toHaveBeenCalledWith("my-app");
  });

  it("keeps the modal open with the reason when the folder can't be made", async () => {
    createMock.mockRejectedValue(new Error('A folder named "my-app" already exists.'));
    const onCreated = vi.fn();
    render(<NewProjectModal onClose={() => {}} onCreated={onCreated} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "my-app" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await screen.findByText('A folder named "my-app" already exists.');
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("can't create without a name", () => {
    render(<NewProjectModal onClose={() => {}} onCreated={() => {}} />);
    expect(screen.getByRole("button", { name: "Create" })).toHaveProperty("disabled", true);
  });
});
