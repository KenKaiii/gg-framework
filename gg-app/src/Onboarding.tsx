import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  createProject,
  enableNotifications,
  finishOnboarding,
  getSettings,
  hasModelSource,
  openPermissionsSettings,
  saveSettings,
  selectProject,
  setProjectHidden,
} from "./agent";
import {
  currentAppearance,
  saveAppearance,
  wallpaperImage,
  wallpaperLabel,
  type Wallpaper,
} from "./appearance";
import { asciiFluidStyle } from "./ascii-metrics";
import { BackButton } from "./BackButton";
import { markAppReady } from "./boot";
import { useHomeBackgroundEnabled } from "./home-background";
import { LoginScreen } from "./LoginScreen";
import { projectSlug } from "./NewProjectModal";
import { musicMuted, rememberMute, startMusic } from "./onboarding-music";
import { Icon } from "./Icon";
import { PerchedCritters } from "./PerchedCritters";
import { fadeSetupPage } from "./setup-fade";
import { isSoundEnabled } from "./sounds";
import { Field, Pill, SetRow } from "./settings-ui";
import { studioMotionAllowed } from "./studio-ticker";
import { Toaster } from "./Toaster";
import { useDust } from "./useDust";
import { dissolve } from "./vendor/ascii-rest/dissolve";
import { Yaa } from "./Yaa";
import "./Onboarding.css";

const guides = ["wave", "panik", "smug", "derp"] as const;
const panes = [
  ["fullDiskAccess", "folder", "Full Disk Access", "Read protected project files"],
  ["screenRecording", "monitor", "Screen Recording", "Capture app previews"],
  ["accessibility", "cursor", "Accessibility", "Click and type in apps"],
  ["automation", "window", "Automation", "Control other apps"],
] as const;
const titles = ["Welcome to GG Coder", "Optional permissions", "Connect AI", "Your first project"];

const cols = 86;
const wordmark = dissolve({ words: ["GG CODER"], cols, rows: 9 })(0);
const backdrops: readonly Wallpaper[] = ["onyx", "waves", "glade", "cabin", "atlantis", "stargaze"];

function Welcome({ choices }: { choices: readonly Wallpaper[] }): React.ReactElement {
  const title = useRef<HTMLPreElement>(null);
  const animate = useHomeBackgroundEnabled();
  const [selected, setSelected] = useState(() => currentAppearance().wallpaper);
  return (
    <>
      <div className="setup-logo hero" aria-hidden="true">
        <div className="hero-stage">
          <pre className="ascii hero-words" ref={title} style={asciiFluidStyle(4.5, cols)}>
            {wordmark}
          </pre>
          <PerchedCritters
            critters={["play", "code", "chat", "goals", "motion"]}
            wordsRef={title}
            cols={cols}
            still={!animate}
          />
        </div>
      </div>
      <p>Pick a background for your workspace.</p>
      <div className="setup-scenes" role="group" aria-label="Workspace background">
        {choices.map((wallpaper) => {
          const name = wallpaperLabel(wallpaper);
          return (
            <button
              type="button"
              key={wallpaper}
              aria-pressed={selected === wallpaper}
              aria-label={name}
              title={name}
              style={{ backgroundImage: wallpaperImage(wallpaper, true) }}
              onClick={() => {
                saveAppearance({ ...currentAppearance(), wallpaper });
                setSelected(wallpaper);
              }}
            >
              {selected === wallpaper && <Icon name="check" size={14} />}
            </button>
          );
        })}
      </div>
    </>
  );
}

export function Onboarding({ onFinish }: { onFinish: () => void }): React.ReactElement {
  useDust();
  const [step, setStep] = useState(0);
  const [choices] = useState(() => {
    const initial = currentAppearance().wallpaper;
    return backdrops.includes(initial) ? backdrops : [initial, ...backdrops.slice(0, -1)];
  });
  const [muted, setMuted] = useState(musicMuted);
  const music = useRef<(() => void) | undefined>(undefined);
  const started = useRef(false);
  const stopMusic = useCallback(() => {
    music.current?.();
    music.current = undefined;
  }, []);
  useEffect(() => {
    function visibility(): void {
      if (document.hidden) stopMusic();
      else if (started.current && !muted) music.current ??= startMusic();
    }
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, [muted, stopMusic]);
  useEffect(() => stopMusic, [stopMusic]);
  const [root, setRoot] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const slug = projectSlug(name);
  const [destination, setDestination] = useState<string>();
  const parent = (destination ?? root ?? "").trim();
  const created = useRef<{ parent: string; slug: string; path: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const picking = useRef(false);
  const leaving = useRef(false);
  const [issue, setIssue] = useState("");
  const [connected, setConnected] = useState(false);
  const [notifications, setNotifications] = useState<boolean>();
  const mac = document.documentElement.classList.contains("platform-macos");
  const heading = useRef<HTMLHeadingElement>(null);
  const latest = useRef(0);
  const refreshSource = useCallback(() => {
    const read = ++latest.current;
    void hasModelSource().then((value) => {
      if (read === latest.current) setConnected(value);
    });
  }, []);

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest(".setup-body")?.scrollTo?.(0, 0);
  }, [step, creating]);
  useEffect(() => {
    markAppReady();
    void getSettings().then((settings) => setRoot(settings?.projectsRoot));
  }, []);
  useEffect(() => {
    if (step !== 2) return;
    refreshSource();
    window.addEventListener("focus", refreshSource);
    return () => window.removeEventListener("focus", refreshSource);
  }, [step, refreshSource]);

  function move(to: number): void {
    setIssue("");
    if (step === 0) {
      started.current = true;
      if (!muted) music.current ??= startMusic();
    }
    setStep(to);
  }
  function back(): void {
    if (busy || picking.current || leaving.current) return;
    if (creating) {
      setIssue("");
      setCreating(false);
    } else move(step - 1);
  }
  async function pickFolder(title: string): Promise<string | null> {
    if (picking.current || busy || leaving.current) return null;
    // A native dialog can be cancelled. Keep the page and its focus intact until it returns a folder.
    picking.current = true;
    try {
      const picked = await open({ directory: true, multiple: false, title });
      return typeof picked === "string" && picked ? picked : null;
    } catch {
      setIssue(
        creating
          ? "Couldn’t open the folder picker. Enter a path instead."
          : "Couldn’t open the folder picker. Try again.",
      );
      return null;
    } finally {
      picking.current = false;
    }
  }
  async function browse(): Promise<void> {
    const picked = await pickFolder("Projects folder");
    if (!picked) return;
    setDestination(picked);
    setIssue("");
  }
  async function openFirstProject(): Promise<void> {
    if (busy || picking.current || leaving.current || (creating && (!slug || !parent))) return;
    let cwd = creating ? null : await pickFolder("Open a project");
    if (!creating && !cwd) return;
    setIssue("");
    setBusy(true);
    let action = "create the project";
    try {
      if (!cwd) {
        // A failed connection or settings write must not create a second folder on retry.
        if (created.current?.parent !== parent || created.current.slug !== slug) {
          const path = await createProject(slug, parent);
          created.current = { parent, slug, path };
        }
        cwd = created.current.path;
      }
      action = "read your projects folder";
      const projectsRoot = creating ? parent : (root ?? (await getSettings())?.projectsRoot);
      if (!projectsRoot) throw new Error("Try again or create a project in a folder you choose.");
      action = "open the project";
      await selectProject(cwd);
      action = "save your projects folder";
      await saveSettings(projectsRoot);
      if (!creating) void setProjectHidden(cwd, false).catch(() => {});
    } catch (error) {
      setIssue(`Couldn’t ${action}. ${error instanceof Error ? error.message : String(error)}`);
      return;
    } finally {
      setBusy(false);
    }
    await finish();
  }
  async function finish(): Promise<void> {
    if (leaving.current) return;
    leaving.current = true;
    const setup = heading.current?.closest("main");
    const reduced = !studioMotionAllowed();
    try {
      started.current = false;
      stopMusic();
      if (setup) {
        // Freeze the outgoing controls without removing Back or dimming the buttons.
        setup.inert = true;
        await fadeSetupPage(setup.closest(".app"), "out")?.finished.catch(() => {});
      }
      await finishOnboarding(reduced);
    } finally {
      onFinish();
    }
  }

  const title = creating ? "New project" : titles[step];
  const skip = step === 2 && !connected;
  const next = step === 0 ? "Start now" : skip ? "Skip" : creating ? "Create project" : "Continue";
  const page = (
    <main
      className="studio-main setup"
      onKeyDown={(e) => {
        if (
          step &&
          !busy &&
          !leaving.current &&
          e.key === "Escape" &&
          !e.defaultPrevented &&
          e.currentTarget.contains(e.target as Node)
        )
          back();
      }}
    >
      <header data-tauri-drag-region>
        {step > 0 && !busy && <BackButton onClick={back} />}
        <span
          role="progressbar"
          aria-label="Setup"
          aria-valuemin={1}
          aria-valuemax={titles.length}
          aria-valuetext={`Step ${step + 1} of ${titles.length}: ${title}`}
          aria-valuenow={step + 1}
        >
          {titles.map((title, i) => (
            <i key={title} data-lit={i <= step} aria-current={i === step ? "step" : undefined} />
          ))}
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-icon setup-mute"
          disabled={!isSoundEnabled()}
          aria-label={
            !isSoundEnabled() ? "Sound off in Settings" : muted ? "Unmute music" : "Mute music"
          }
          onClick={() => {
            rememberMute(!muted);
            setMuted(!muted);
            if (!muted) stopMusic();
            else if (started.current) music.current ??= startMusic();
          }}
        >
          <Icon name={muted || !isSoundEnabled() ? "mute" : "sound"} size={16} />
        </button>
      </header>
      <div className="setup-body" data-step={step}>
        <div className="setup-guide">
          <Yaa pose={step === 2 && connected ? "kalm" : issue ? "panik" : guides[step]!} />
        </div>
        <form
          key={title}
          aria-busy={busy}
          onSubmit={(event) => {
            if (event.target !== event.currentTarget) return;
            event.preventDefault();
            if (busy) return;
            if (step === 3) void openFirstProject();
            else move(step + 1);
          }}
        >
          <h1 ref={heading} tabIndex={-1} className={step === 0 ? "sr-only" : undefined}>
            {title}
          </h1>
          {step === 0 && <Welcome choices={choices} />}
          {step === 1 && (
            <>
              <p>
                {mac
                  ? "You can skip these and grant access when you need it."
                  : "You can change notifications later in Settings."}
              </p>
              <div className="setup-permissions">
                <SetRow
                  leading={<Icon name="comment" size={18} />}
                  name="Notifications"
                  desc="Know when work finishes"
                  on={notifications === true}
                >
                  <Pill
                    disabled={notifications === true || busy}
                    onClick={async () => {
                      setBusy(true);
                      const allowed = await enableNotifications();
                      setNotifications(allowed);
                      setBusy(false);
                    }}
                  >
                    {notifications === true
                      ? "Allowed"
                      : notifications === false
                        ? "Not allowed"
                        : "Allow"}
                  </Pill>
                </SetRow>
                {mac &&
                  panes.map(([pane, icon, label, desc]) => (
                    <SetRow
                      key={pane}
                      leading={<Icon name={icon} size={18} />}
                      name={label}
                      desc={desc}
                    >
                      <Pill
                        aria-label={`Open ${label}`}
                        disabled={busy}
                        onClick={async () => {
                          const opened = await openPermissionsSettings(pane);
                          setIssue(
                            opened
                              ? ""
                              : "Open System Settings → Privacy & Security to change this.",
                          );
                        }}
                      >
                        Open
                      </Pill>
                    </SetRow>
                  ))}
              </div>
            </>
          )}
          {step === 2 && (
            <>
              <p role="status">
                {connected
                  ? "AI connected. Next, choose your first project."
                  : "Choose a provider, run a local model, or connect later in Settings."}
              </p>
              <LoginScreen setup={{ onRefresh: refreshSource, disabled: busy }} />
            </>
          )}
          {step === 3 && !creating && (
            <>
              <p>Choose a folder to work in. GG will open it in Code.</p>
              <div className="setup-projects">
                <button type="submit" className="setup-row" disabled={busy}>
                  <Icon name="folder" size={20} />
                  <span>Open a project</span>
                  <Icon name="right" size={16} />
                </button>
                <button
                  type="button"
                  className="setup-row"
                  disabled={busy}
                  onClick={() => {
                    setIssue("");
                    setCreating(true);
                  }}
                >
                  <Icon name="plus" size={20} />
                  <span>New project</span>
                  <Icon name="right" size={16} />
                </button>
              </div>
            </>
          )}
          {creating && (
            <>
              <p>Name your project and choose where to create it.</p>
              <div className="setup-projects">
                <label className="setup-row">
                  <span>Name</span>
                  <Field
                    value={name}
                    disabled={busy}
                    placeholder="my-project"
                    autoCapitalize="none"
                    onChange={(event) => {
                      setName(event.target.value);
                      setIssue("");
                    }}
                  />
                </label>
                <div className="setup-row">
                  <label htmlFor="setup-parent">Location</label>
                  <Field
                    id="setup-parent"
                    title={parent}
                    value={destination ?? root ?? ""}
                    disabled={busy}
                    placeholder="Projects folder"
                    onChange={(event) => {
                      setDestination(event.target.value);
                      setIssue("");
                    }}
                  />
                  <Pill disabled={busy} onClick={() => void browse()}>
                    Browse
                  </Pill>
                </div>
                <span role="status" title={slug}>
                  {name &&
                    slug !== name &&
                    (slug ? `Folder name: ${slug}` : "Include a letter (a–z) or number.")}
                </span>
              </div>
            </>
          )}
          {issue && <div role="alert">{issue}</div>}
          {(step !== 3 || creating) && (
            <button
              type="submit"
              className={`btn setup-next ${skip ? "btn-ghost" : "btn-primary"}`}
              disabled={busy || (creating && (!slug || !parent))}
            >
              {next}
              <Icon name="right" size={16} />
            </button>
          )}
        </form>
      </div>
    </main>
  );
  return (
    <div className="app">
      <div className="studio studio-win" data-layout="solo">
        {page}
      </div>
      <Toaster />
    </div>
  );
}
