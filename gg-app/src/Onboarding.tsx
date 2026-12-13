import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  enableNotifications,
  finishOnboarding,
  getSettings,
  hasModelSource,
  openPermissionsSettings,
  saveSettings,
} from "./agent";
import { BackButton } from "./BackButton";
import { markAppReady } from "./boot";
import { LoginScreen } from "./LoginScreen";
import { musicMuted, rememberMute, startMusic } from "./onboarding-music";
import { SolarIcon } from "./SolarIcon";
import { fadeSetupPage } from "./setup-fade";
import { isSoundEnabled } from "./sounds";
import { Field, Pill, SetRow } from "./settings-ui";
import { studioMotionAllowed } from "./studio-ticker";
import { Toaster } from "./Toaster";
import { useDust } from "./useDust";
import { Yaa } from "./Yaa";
import "./Onboarding.css";

const guides = ["wave", "panik", "derp", "smug"] as const;
const panes = [
  ["fullDiskAccess", "Full Disk Access", "Read protected project files"],
  ["screenRecording", "Screen Recording", "Capture app previews"],
  ["accessibility", "Accessibility", "Click and type in apps"],
  ["automation", "Automation", "Control other apps"],
] as const;
const titles = [
  "Welcome to GG Coder",
  "Optional permissions",
  "Choose a projects folder",
  "Connect AI",
];

export function Onboarding({ onFinish }: { onFinish: () => void }): React.ReactElement {
  useDust();
  const [step, setStep] = useState(0);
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
  const [saved, setSaved] = useState<string>();
  const [busy, setBusy] = useState(false);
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
  }, [step]);
  useEffect(() => {
    markAppReady();
    void getSettings().then((settings) => setRoot((prev) => prev ?? settings?.projectsRoot ?? ""));
  }, []);
  useEffect(() => {
    if (step !== 3) return;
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
  async function browse(): Promise<void> {
    setBusy(true);
    setIssue("");
    try {
      const picked = await open({ directory: true, multiple: false, title: "Projects folder" });
      if (typeof picked === "string") setRoot(picked);
    } catch {
      setIssue("Couldn’t open the folder picker. Enter a path instead.");
    } finally {
      setBusy(false);
    }
  }
  async function confirmFolder(): Promise<void> {
    const path = root?.trim();
    if (!path || busy) return;
    setBusy(true);
    try {
      if (saved !== path) await saveSettings(path);
      setSaved(path);
      move(3);
    } catch (error) {
      setIssue(`Couldn’t save this folder. ${String(error)}`);
    } finally {
      setBusy(false);
    }
  }
  async function finish(): Promise<void> {
    if (busy || leaving.current) return;
    leaving.current = true;
    const setup = heading.current?.closest("main");
    const reduced = !studioMotionAllowed();
    try {
      started.current = false;
      stopMusic();
      if (setup) {
        // Freeze the outgoing controls without removing Back or dimming the buttons.
        setup.inert = true;
        await fadeSetupPage(setup, "out")?.finished.catch(() => {});
      }
      await finishOnboarding(reduced);
    } finally {
      onFinish();
    }
  }

  const next =
    step === 0
      ? "Start now"
      : step === 2
        ? "Use this folder"
        : step === 3 && !connected
          ? "Skip"
          : "Continue";
  return (
    <main
      className="studio studio-main setup"
      onKeyDown={(e) => {
        if (
          step &&
          !busy &&
          !leaving.current &&
          e.key === "Escape" &&
          !e.defaultPrevented &&
          e.currentTarget.contains(e.target as Node)
        )
          move(step - 1);
      }}
    >
      <header data-tauri-drag-region>
        {step > 0 && !busy && <BackButton onClick={() => move(step - 1)} />}
        <span
          role="progressbar"
          aria-label="Setup"
          aria-valuemin={1}
          aria-valuemax={4}
          aria-valuenow={step + 1}
        >
          {titles.map((title, i) => (
            <i key={title} data-lit={i <= step} />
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
          <SolarIcon name={muted || !isSoundEnabled() ? "mute" : "sound"} size={16} />
        </button>
      </header>
      <div className="setup-body" data-step={step}>
        <div className="setup-guide">
          <Yaa pose={step === 3 && connected ? "kalm" : issue ? "panik" : guides[step]!} />
        </div>
        <form
          key={step}
          onSubmit={(event) => {
            if (event.target !== event.currentTarget) return;
            event.preventDefault();
            if (busy) return;
            if (step === 2) void confirmFolder();
            else if (step === 3) void finish();
            else move(step + 1);
          }}
        >
          <h1 ref={heading} tabIndex={-1}>
            {titles[step]}
          </h1>
          {step === 0 && <p>Let’s get your workspace ready.</p>}
          {step === 1 && (
            <>
              <p>
                {mac
                  ? "macOS may ask when you first use a feature."
                  : "You can change notifications later in Settings."}
              </p>
              <div className="setup-permissions">
                <SetRow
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
                  panes.map(([pane, label, desc]) => (
                    <SetRow key={pane} name={label} desc={desc}>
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
              <p>GG will look here for your projects. You can change it later.</p>
              <div className="setup-row setup-folder">
                <Field
                  aria-label="Projects folder"
                  value={root ?? ""}
                  disabled={busy}
                  placeholder="Projects folder"
                  onChange={(event) => {
                    setRoot(event.target.value);
                    setIssue("");
                  }}
                />
                <Pill disabled={busy} onClick={() => void browse()}>
                  Browse
                </Pill>
              </div>
            </>
          )}
          {step === 3 && (
            <>
              <p role="status">
                {connected
                  ? "AI connected. You’re ready to go."
                  : "Choose a provider now or connect later in Settings."}
              </p>
              <LoginScreen setup={{ onRefresh: refreshSource, disabled: busy }} />
            </>
          )}
          {issue && <div role="alert">{issue}</div>}
          <button
            type="submit"
            className="btn btn-primary setup-next"
            disabled={busy || (step === 2 && !root?.trim())}
          >
            {next}
          </button>
        </form>
      </div>
      <Toaster />
    </main>
  );
}
