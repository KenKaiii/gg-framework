import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { open } from "@tauri-apps/plugin-dialog";
import {
  getSettings,
  saveSettings,
  getPermissionsStatus,
  openPermissionsSettings,
  type PermissionsStatus,
} from "./agent";
import { setColorSchemePref, useColorSchemePref, type ColorSchemePref } from "./color-scheme";
import { setHomeBackgroundEnabled, useHomeBackgroundEnabled } from "./home-background";
import { useKeepAwake } from "./KeepAwakeButton";
import { isNotificationsEnabled, setNotificationsEnabled } from "./notifications";
import { isSoundEnabled, playSound, setSoundEnabled } from "./sounds";
import { useSettingsPageReady } from "./settings-ready";
import { Field, Pill, SetRow, SetSection, SetWide, Switch, Val } from "./settings-ui";
import { toast } from "./toast";
import type { UpdateInfo } from "./update";
import { UpdateDots } from "./UpdateDots";

export type GeneralUpdates = Pick<
  UpdateInfo,
  "phase" | "version" | "progress" | "error" | "install" | "checkNow"
>;

/** The app's version, a check by hand, and the install once one is found. */
export function UpdatesSection({
  updates,
}: {
  readonly updates: GeneralUpdates;
}): React.ReactElement {
  const [running, setRunning] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [latest, setLatest] = useState(false);
  useEffect(() => {
    let alive = true;
    void getVersion()
      .then((v) => alive && setRunning(v))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  async function check(): Promise<void> {
    setChecking(true);
    try {
      const found = await updates.checkNow();
      setLatest(found === "latest");
      if (found === "latest") toast("GG Coder is up to date.", "success");
      else if (found === "failed")
        toast("Couldn't check for updates. Check your connection and try again.", "error");
    } finally {
      setChecking(false);
    }
  }

  const { phase, version, progress } = updates;
  const on = running ? `You're on v${running}` : "Your version";
  let desc: string;
  let control: React.ReactElement;
  if (phase === "installing") {
    desc = `Installing v${version ?? ""}. GG Coder restarts when it's done`;
    const pct = Math.round(progress ?? 0);
    control = (
      <span className="update-meter" role="status" aria-label={`Updating ${pct}%`}>
        <UpdateDots percent={pct} />
        <span className="update-meter-v" aria-hidden="true">{`${pct}%`}</span>
      </span>
    );
  } else if (phase === "error" && version) {
    desc = updates.error ?? `The update to v${version} didn't install`;
    control = (
      <Pill primary onClick={() => void updates.install()}>
        Retry update
      </Pill>
    );
  } else if (phase === "available" && version) {
    desc = `v${version} is ready. ${on}`;
    control = (
      <Pill primary className="update-pill" onClick={() => void updates.install()}>
        Update and restart
      </Pill>
    );
  } else {
    desc = latest ? `${on}, the latest version` : `${on}. GG Coder also checks every hour`;
    control = (
      <Pill disabled={checking || phase === "checking"} onClick={() => void check()}>
        {checking || phase === "checking" ? "Checking…" : "Check for updates"}
      </Pill>
    );
  }
  return (
    <SetSection title="Updates">
      <SetRow name="App updates" desc={desc} on={phase === "available"}>
        {control}
      </SetRow>
    </SetSection>
  );
}

const LOOKS: readonly (readonly [ColorSchemePref, string])[] = [
  ["light", "Light"],
  ["dark", "Dark"],
  ["auto", "Auto"],
];

/** Light, dark or auto, as tiny sketches of each (the mockup's picture choices). */
export function AppearanceThumbs(): React.ReactElement {
  const pref = useColorSchemePref();
  return (
    <div className="cs-thumbs" role="radiogroup" aria-label="Appearance">
      {LOOKS.map(([id, name]) => (
        <button
          key={id}
          type="button"
          role="radio"
          className="cs-thumb"
          data-look={id}
          aria-checked={pref === id}
          aria-label={name}
          title={name}
          onClick={() => setColorSchemePref(id)}
        >
          <i />
          <i />
          <i />
          <i />
        </button>
      ))}
    </div>
  );
}

/** Sound, notifications and Home's animation, each saved on this computer as it's switched. */
export function EffectsSection(): React.ReactElement {
  const [sound, setSound] = useState(isSoundEnabled);
  const [notifications, setNotifications] = useState(isNotificationsEnabled);
  const homeAnimation = useHomeBackgroundEnabled();
  return (
    <SetSection title="Effects">
      <SetRow name="Sound" desc="Chimes when a session finishes or needs you">
        <Switch
          label="Sound"
          checked={sound}
          onChange={(next) => {
            setSoundEnabled(next);
            setSound(next);
            if (next) playSound("click");
          }}
        />
      </SetRow>
      <SetRow name="Notifications" desc="Notify me when a session finishes, fails or needs me">
        <Switch
          label="Notifications"
          checked={notifications}
          onChange={(next) => {
            setNotificationsEnabled(next);
            setNotifications(next);
          }}
        />
      </SetRow>
      <SetRow name="Home animation" desc="Animate Yaa and the ASCII headings on start pages">
        <Switch
          label="Home animation"
          checked={homeAnimation}
          onChange={setHomeBackgroundEnabled}
        />
      </SetRow>
    </SetSection>
  );
}

export function PowerSection(): React.ReactElement {
  const keepAwake = useKeepAwake();
  return (
    <SetSection title="Power">
      <SetRow
        name="Keep awake"
        desc="Stop your computer sleeping mid-task. The screen can still turn off"
      >
        <Switch
          label="Keep awake"
          checked={keepAwake.on ?? true}
          disabled={keepAwake.on === null || keepAwake.busy}
          onChange={() => void keepAwake.toggle()}
        />
      </SetRow>
    </SetSection>
  );
}

/** Granted in System Settings, so until then the row opens it. */
export function FullDiskAccessRow({ granted }: { readonly granted: boolean }): React.ReactElement {
  return (
    <SetRow name="Full Disk Access" desc="Lets your agent read files anywhere on this Mac">
      {granted ? (
        <Val glyph={"✓"} tone="ok">
          Granted
        </Val>
      ) : (
        <Pill onClick={() => void openPermissionsSettings()}>{"Grant access…"}</Pill>
      )}
    </SetRow>
  );
}

/**
 * Settings → General: how the app looks and behaves, and where projects go.
 * Everything saves as it changes; the folder saves when it's picked or the
 * field is left.
 */
export function GeneralPage({
  onSaved,
  updates,
}: {
  /** Called with the saved projects folder. */
  readonly onSaved?: (projectsRoot: string) => void;
  /** The window's app updater; absent hides the Updates section. */
  readonly updates?: GeneralUpdates;
}): React.ReactElement {
  const [projectsRoot, setProjectsRoot] = useState("");
  // What's on disk, so only a real change saves and the field can go back
  // after an empty entry or a failed save.
  const [savedRoot, setSavedRoot] = useState("");
  // False while the field only shows the default: nothing is on disk yet, so
  // Home still asks for a folder until this one is saved (issue #125).
  const [configured, setConfigured] = useState(true);
  const [busy, setBusy] = useState(false);
  const [permissions, setPermissions] = useState<PermissionsStatus | null>(null);
  const [settingsRead, setSettingsRead] = useState(false);
  useSettingsPageReady(settingsRead && permissions !== null);

  useEffect(() => {
    void getSettings()
      .then((s) => {
        if (!s) return;
        setProjectsRoot(s.projectsRoot);
        setSavedRoot(s.projectsRoot);
        setConfigured(s.configured);
      })
      .catch(() => {})
      .finally(() => setSettingsRead(true));
  }, []);

  // Granted outside the app (System Settings), so re-check when the window
  // comes back into focus.
  useEffect(() => {
    const refresh = (): void => void getPermissionsStatus().then(setPermissions);
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  async function persist(value: string): Promise<void> {
    const root = value.trim();
    if (!root) {
      setProjectsRoot(savedRoot);
      return;
    }
    if ((configured && root === savedRoot) || busy) return;
    setBusy(true);
    try {
      await saveSettings(root);
      setSavedRoot(root);
      setConfigured(true);
      setProjectsRoot(root);
      onSaved?.(root);
    } catch (e) {
      setProjectsRoot(savedRoot);
      toast(`Couldn't save: ${e instanceof Error ? e.message : String(e)}`, "error");
    } finally {
      setBusy(false);
    }
  }

  async function browse(): Promise<void> {
    const picked = await open({ directory: true, multiple: false, title: "Projects folder" });
    if (typeof picked !== "string") return;
    setProjectsRoot(picked);
    void persist(picked);
  }

  return (
    <>
      <SetSection title="Window">
        <SetRow name="Appearance" desc="Light or dark. Auto follows your computer's setting">
          <AppearanceThumbs />
        </SetRow>
      </SetSection>
      <EffectsSection />
      <PowerSection />
      <SetSection title="Files">
        <SetRow
          name="Project folder"
          desc={
            configured
              ? "Where new projects are created"
              : "Not saved yet. Press Enter to use this folder, or choose another"
          }
          stack
        >
          <Pill onClick={() => void browse()}>{"Choose…"}</Pill>
        </SetRow>
        <SetWide>
          <Field
            wide
            aria-label="Project folder"
            value={projectsRoot}
            placeholder="/Users/you/gg-projects"
            onChange={(e) => setProjectsRoot(e.target.value)}
            onBlur={(e) => void persist(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />
        </SetWide>
        {permissions?.applicable && <FullDiskAccessRow granted={permissions.granted} />}
      </SetSection>
      {updates && <UpdatesSection updates={updates} />}
    </>
  );
}
