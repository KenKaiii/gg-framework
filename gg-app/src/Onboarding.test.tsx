// @vitest-environment jsdom
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { open } from "@tauri-apps/plugin-dialog";
import * as agent from "./agent";
import { currentAppearance, installAppearance, readAppearance } from "./appearance";
import { Onboarding } from "./Onboarding";
import setupCss from "./Onboarding.css?raw";
vi.mock("./agent", () => ({
  getSettings: vi.fn(async () => ({ projectsRoot: "/projects", configured: false })),
  saveSettings: vi.fn(),
  createProject: vi.fn(async (name: string, root: string) => `${root}/${name}`),
  selectProject: vi.fn(),
  setProjectHidden: vi.fn(async () => {}),
  enableNotifications: vi.fn(async () => false),
  openPermissionsSettings: vi.fn(async () => false),
  finishOnboarding: vi.fn(),
  authStatus: vi.fn(),
  hasModelSource: vi.fn(async () => false),
  subscribe: () => () => {},
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("./useDust", () => ({ useDust: () => {} }));
vi.mock("./ProviderLoginModal", () => ({
  ProviderLoginModal: ({ onChanged, onClose }: { onChanged: () => void; onClose: () => void }) => (
    <button
      type="button"
      onClick={() => {
        onChanged();
        onClose();
      }}
    >
      Sign in
    </button>
  ),
}));
const finish = vi.fn();
const button = (name: string) => screen.getByRole("button", { name });
const click = async (name: string) => {
  await act(async () => {
    fireEvent.click(button(name));
  });
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.mocked(agent.authStatus).mockResolvedValue([]);
  vi.mocked(agent.hasModelSource).mockResolvedValue(false);
  document.documentElement.classList.add("platform-macos");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.documentElement.classList.remove("platform-macos");
});
it("keeps the setup background behind the untitled drag region and the welcome screen", async () => {
  await act(async () => {
    render(<Onboarding onFinish={finish} />);
  });
  const main = screen.getByRole("main");
  expect(main.closest('.app > .studio-win[data-layout="solo"]')).not.toBeNull();
  const header = main.querySelector("header[data-tauri-drag-region]");
  expect(header?.querySelector(".app-brand-mark")).toBeNull();
  expect(header?.textContent).not.toContain("GG Coder");
  expect(header?.closest(".studio-main")).toBe(main);
  expect(screen.getByRole("heading", { name: "Welcome to GG Coder" }).closest(".studio-main")).toBe(
    main,
  );
});
it("keeps the chosen background on Back without resetting the palette or motion", async () => {
  const look = { palette: "Forest", wallpaper: "night-shift", motion: false };
  localStorage.setItem("gg.appearance", JSON.stringify(look));
  const stop = installAppearance();
  try {
    await act(async () => {
      render(<Onboarding onFinish={finish} />);
    });
    expect(button("Café").getAttribute("aria-pressed")).toBe("true");
    await click("Cabin");
    expect(readAppearance()).toEqual({ ...look, wallpaper: "cabin" });
    await click("Start now");
    await click("Back");
    expect(button("Cabin").getAttribute("aria-pressed")).toBe("true");
    expect(currentAppearance()).toEqual(readAppearance());
    expect(button("Café").getAttribute("aria-pressed")).toBe("false");
  } finally {
    await act(async () => {
      localStorage.removeItem("gg.appearance");
      window.dispatchEvent(new StorageEvent("storage", { key: "gg.appearance" }));
    });
    stop();
  }
});

it("keeps Yaa in the centered flow instead of translating beyond the scroll area", () => {
  const guide = setupCss.match(/\.setup-guide\s*\{([^}]*)\}/)?.[1];
  expect(guide).toContain("margin-top: auto");
  expect(setupCss).not.toMatch(/\.setup-guide\s*\{[^}]*(?:translate|position:\s*absolute)/);
});

async function start() {
  render(<Onboarding onFinish={finish} />);
  await click("Start now");
}
it("moves the same guide between steps with different expressions and restores it on Back", async () => {
  const { container } = render(<Onboarding onFinish={finish} />);
  const guide = container.querySelector(".setup-guide")!;
  const face = () => guide.querySelector(".yaa")?.getAttribute("data-pose");
  expect(face()).toBe("wave");
  await click("Start now");
  expect(face()).toBe("panik");
  await click("Continue");
  expect(face()).toBe("smug");
  await click("Skip");
  expect(face()).toBe("derp");
  await click("Back");
  expect(face()).toBe("smug");
});
it("allows keyboard back, optional denial and failed settings links", async () => {
  await start();
  expect(screen.getByRole("heading")).toBe(document.activeElement);
  await click("Allow");
  expect(button("Not allowed")).toBeTruthy();
  await click("Open Accessibility");
  expect(agent.openPermissionsSettings).toHaveBeenCalledWith("accessibility");
  expect(screen.getByText(/Open System Settings/)).toBeTruthy();
  await click("Continue");
  fireEvent.keyDown(screen.getByRole("heading"), { key: "Escape" });
  await click("Back");
  expect(button("Start now")).toBeTruthy();
});
async function chooseProject() {
  await start();
  await click("Continue");
  await click("Skip");
}

it("keeps every control in place while choosing or cancelling a project", async () => {
  document.documentElement.classList.remove("platform-macos");
  await start();
  expect(screen.queryByText("Automation")).toBeNull();
  await click("Continue");
  expect(screen.getByText(/read your AI providers/)).toBeTruthy();
  await click("Skip");
  expect(screen.getByRole("heading", { name: "Your first project" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Skip" })).toBeNull();
  let cancel!: () => void;
  vi.mocked(open).mockImplementationOnce(
    () =>
      new Promise<null>((resolve) => {
        cancel = () => resolve(null);
      }),
  );
  const before = screen.getByRole("main").innerHTML;
  await click("Open a project");
  expect(screen.getByRole("main").innerHTML).toBe(before);
  await click("Open a project");
  expect(open).toHaveBeenCalledTimes(1);
  await act(async () => cancel());
  expect(screen.getByRole("main").innerHTML).toBe(before);
  expect(agent.selectProject).not.toHaveBeenCalled();
  expect(agent.saveSettings).not.toHaveBeenCalled();
  expect(agent.finishOnboarding).not.toHaveBeenCalled();
  expect(finish).not.toHaveBeenCalled();
});

it("opens the chosen project, not its parent, before completing setup", async () => {
  await chooseProject();
  vi.mocked(open).mockResolvedValueOnce("/outside/app").mockResolvedValueOnce("/outside/app");
  vi.mocked(agent.selectProject).mockRejectedValueOnce("Folder unavailable");
  await click("Open a project");
  expect(within(screen.getByRole("main")).getByRole("alert").textContent).toContain(
    "Folder unavailable",
  );
  expect(agent.saveSettings).not.toHaveBeenCalled();
  expect(finish).not.toHaveBeenCalled();
  await click("Open a project");
  expect(agent.selectProject).toHaveBeenCalledWith("/outside/app");
  expect(agent.setProjectHidden).toHaveBeenCalledWith("/outside/app", false);
  expect(agent.createProject).not.toHaveBeenCalled();
  expect(agent.saveSettings).toHaveBeenCalledWith("/projects");
  expect(agent.finishOnboarding).toHaveBeenCalledTimes(1);
  expect(finish).toHaveBeenCalledTimes(1);
});

it("keeps the location on cancel and reuses the new project on retry", async () => {
  await chooseProject();
  await click("New project");
  expect((button("Create project") as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "My App" } });
  expect(screen.getByText("Folder name: my-app")).toBeTruthy();
  fireEvent.keyDown(screen.getByLabelText("Name"), { key: "Escape" });
  await click("New project");
  expect(screen.getByDisplayValue("My App")).toBeTruthy();
  vi.mocked(open).mockResolvedValueOnce(null).mockResolvedValueOnce("/chosen");
  await click("Browse");
  expect(screen.getByDisplayValue("/projects")).toBeTruthy();
  await click("Browse");
  expect(agent.saveSettings).not.toHaveBeenCalled();
  vi.mocked(agent.createProject).mockRejectedValueOnce("Folder already exists");
  await click("Create project");
  expect(within(screen.getByRole("main")).getByRole("alert").textContent).toContain(
    "already exists",
  );
  expect(agent.selectProject).not.toHaveBeenCalled();
  expect(agent.saveSettings).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "My Site" } });
  vi.mocked(agent.saveSettings).mockRejectedValueOnce("Not writable");
  await click("Create project");
  expect(screen.getByText(/Not writable/)).toBeTruthy();
  expect(finish).not.toHaveBeenCalled();
  await click("Create project");
  expect(agent.createProject).toHaveBeenCalledTimes(2);
  expect(agent.createProject).toHaveBeenLastCalledWith("my-site", "/chosen");
  expect(agent.selectProject).toHaveBeenCalledWith("/chosen/my-site");
  expect(agent.saveSettings).toHaveBeenCalledWith("/chosen");
  expect(agent.finishOnboarding).toHaveBeenCalledTimes(1);
  expect(finish).toHaveBeenCalledTimes(1);
});
it("refreshes the real source gate after a provider action", async () => {
  vi.mocked(agent.authStatus).mockResolvedValue([
    {
      value: "openai",
      label: "OpenAI",
      description: "",
      methods: ["oauth"],
      connectedMethods: [],
      connected: false,
    },
  ]);
  await start();
  await click("Continue");
  await click("Connect");
  vi.mocked(agent.hasModelSource).mockResolvedValue(true);
  await click("Sign in");
  await click("Continue");
  expect(finish).not.toHaveBeenCalled();
  vi.mocked(open).mockResolvedValueOnce("/chosen");
  await click("Open a project");
  expect(finish).toHaveBeenCalledTimes(1);
});

it("starts on a gesture, remembers music mute separately and releases the score on hide and unmount", async () => {
  const close = vi.fn(async () => {});
  const resume = vi.fn(async () => {});
  const fade = vi.fn();
  const param = {
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
    setTargetAtTime: fade,
  };
  function node() {
    return { gain: param, frequency: { value: 0 }, connect: node, start: vi.fn(), stop: vi.fn() };
  }
  vi.stubGlobal(
    "AudioContext",
    class {
      currentTime = 0;
      createGain = node;
      createOscillator = node;
      createBiquadFilter = node;
      close = close;
      resume = resume;
    },
  );
  vi.useFakeTimers();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  try {
    render(<Onboarding onFinish={finish} />);
    expect(resume).not.toHaveBeenCalled();
    await click("Start now");
    expect(resume).toHaveBeenCalledTimes(1);
    await click("Mute music");
    expect(fade).toHaveBeenCalled();
    expect(localStorage.getItem("gg-setup-music-muted")).toBe("1");
    cleanup();
    await start();
    expect(resume).toHaveBeenCalledTimes(1);
    await click("Unmute music");
    hidden.mockReturnValue(true);
    fireEvent(document, new Event("visibilitychange"));
    hidden.mockReturnValue(false);
    fireEvent(document, new Event("visibilitychange"));
    expect(resume).toHaveBeenCalledTimes(3);
    cleanup();
    vi.advanceTimersByTime(350);
    expect(close).toHaveBeenCalledTimes(3);
  } finally {
    hidden.mockRestore();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it("keeps the last step intact until setup fades out, then mounts Code once", async () => {
  let done!: () => void;
  vi.mocked(agent.finishOnboarding).mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        done = resolve;
      }),
  );
  await chooseProject();
  vi.mocked(open).mockResolvedValueOnce("/chosen");
  await click("Open a project");
  expect(button("Back")).toBeTruthy();
  expect(screen.getByRole("main").inert).toBe(true);
  expect((button("Open a project") as HTMLButtonElement).disabled).toBe(false);
  await click("Open a project");
  expect(agent.selectProject).toHaveBeenCalledTimes(1);
  expect(agent.finishOnboarding).toHaveBeenCalledTimes(1);
  expect(finish).not.toHaveBeenCalled();
  await act(async () => done());
  expect(finish).toHaveBeenCalledTimes(1);
});

it("requests an instant resize for reduced motion", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  try {
    await chooseProject();
    vi.mocked(open).mockResolvedValueOnce("/chosen");
    await click("Open a project");
    expect(agent.finishOnboarding).toHaveBeenCalledWith(true);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("never hides a new step behind a suspended fade in a background window", () => {
  const transitions = setupCss.match(/[^{}]+\{[^{}]*animation:\s*fade-in[^{}]*\}/g);
  expect(transitions).toHaveLength(1);
  expect(transitions?.[0]).toContain(':root[data-motion="full"] .setup-body > form');
});
