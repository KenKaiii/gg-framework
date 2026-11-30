import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Modal } from "./Modal";
import { ModalDismissButton, useModalEmbedState } from "./modal-embed";
import { getSettings, saveSettings, getPermissionsStatus, type PermissionsStatus } from "./agent";
import { toast } from "./toast";
import { AppearanceThumbs, EffectsSection, FullDiskAccessRow, PowerSection } from "./GeneralPage";
import { useSettingsPageReady } from "./settings-ready";
import { Field, FormActions, Pill, SetRow, SetSection, SetWide } from "./settings-ui";

interface Props {
  onClose: () => void;
  /** Called with the saved projects root so callers can refresh. */
  onSaved?: (projectsRoot: string) => void;
}

export function SettingsModal({ onClose, onSaved }: Props): React.ReactElement {
  const embedded = useModalEmbedState() === "embed";
  const [projectsRoot, setProjectsRoot] = useState("");
  // What's on disk, so the page saves only a real change and can put the
  // field back after an empty entry or a failed save.
  const [savedRoot, setSavedRoot] = useState("");
  // False while the field only shows the default: nothing is on disk yet, so
  // Home still asks for a folder until this one is saved (issue #125).
  const [configured, setConfigured] = useState(true);
  const [busy, setBusy] = useState(false);
  const [permissions, setPermissions] = useState<PermissionsStatus | null>(null);
  const [settingsRead, setSettingsRead] = useState(false);
  // On the Settings page, wait for the folder and the Permissions row so the
  // page doesn't paint without them and then shift.
  useSettingsPageReady(settingsRead && permissions !== null);

  useEffect(() => {
    // Native (Rust) read — no sidecar wait needed.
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

  // The permission is granted OUTSIDE the app (System Settings), so re-check
  // whenever the window regains focus — the common flow is: click "Grant",
  // flip it in System Settings, alt-tab back. Not applicable on platforms with
  // nothing to grant (Windows/Linux) — the section hides itself in that case.
  useEffect(() => {
    const refresh = (): void => void getPermissionsStatus().then(setPermissions);
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  async function browse(): Promise<void> {
    const picked = await open({ directory: true, multiple: false, title: "Projects folder" });
    if (typeof picked !== "string") return;
    setProjectsRoot(picked);
    if (embedded) void persist(picked);
  }

  /**
   * The Settings page has no Save: like every other setting there, the folder
   * saves as soon as it's chosen or the field is left. An empty entry is never
   * saved; the field goes back to the saved folder.
   */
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

  async function save(): Promise<void> {
    if (!projectsRoot.trim() || busy) return;
    setBusy(true);
    try {
      // Saved natively in Rust (writes ~/.gg/gg-app.json) — no sidecar round-trip,
      // so this works even while the sidecar is still booting or has crashed.
      await saveSettings(projectsRoot.trim());
      onSaved?.(projectsRoot.trim());
      onClose();
    } catch (e) {
      toast(`Couldn't save: ${e instanceof Error ? e.message : String(e)}`, "error");
    } finally {
      setBusy(false);
    }
  }

  // The dialog saves the folder on Save, so "press Enter" only holds on the page.
  const folderDesc = !embedded
    ? "New projects are created inside this folder"
    : configured
      ? "Where new projects are created"
      : "Not saved yet. Press Enter to use this folder, or choose another";

  return (
    <Modal title={embedded ? "General" : "Settings"} onClose={onClose}>
      {permissions?.applicable && (
        <SetSection title="Permissions">
          <FullDiskAccessRow granted={permissions.granted} />
        </SetSection>
      )}
      <SetSection title="Window">
        <SetRow name="Appearance" desc="Light or dark. Auto follows your computer's setting">
          <AppearanceThumbs />
        </SetRow>
      </SetSection>
      <EffectsSection />
      <PowerSection />
      <SetSection title="Files">
        <SetRow name="Project folder" desc={folderDesc} stack>
          <Pill onClick={() => void browse()}>{"Choose…"}</Pill>
        </SetRow>
        <SetWide>
          <Field
            wide
            aria-label="Project folder"
            value={projectsRoot}
            placeholder="/Users/you/gg-projects"
            onChange={(e) => setProjectsRoot(e.target.value)}
            onBlur={embedded ? (e) => void persist(e.currentTarget.value) : undefined}
            onKeyDown={
              embedded
                ? (e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }
                : undefined
            }
          />
        </SetWide>
      </SetSection>
      {!embedded && (
        <FormActions>
          <ModalDismissButton onClick={onClose}>Cancel</ModalDismissButton>
          <Pill primary disabled={busy} onClick={() => void save()}>
            {busy ? "Saving…" : "Save"}
          </Pill>
        </FormActions>
      )}
    </Modal>
  );
}
