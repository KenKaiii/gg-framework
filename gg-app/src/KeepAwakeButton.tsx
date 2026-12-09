import { useEffect, useState } from "react";
import { getKeepAwake, setKeepAwake } from "./agent";
import { toast } from "./toast";
import { useSettingsPageReady } from "./settings-ready";

/**
 * Keeping the computer from idle-sleeping while the agent works, read from the
 * sidecar and saved through it; applied live, including to a run already in
 * progress. `on` is null until the first read lands.
 */
export function useKeepAwake(): {
  on: boolean | null;
  busy: boolean;
  toggle: () => Promise<void>;
} {
  // null until the sidecar answers; the setting defaults to on.
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [read, setRead] = useState(false);
  // The switch is disabled (and assumes On) until the sidecar answers.
  useSettingsPageReady(read);

  useEffect(() => {
    let cancelled = false;
    void getKeepAwake()
      .then((enabled) => {
        if (!cancelled) setOn(enabled);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setRead(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function toggle(): Promise<void> {
    if (on === null || busy) return;
    setBusy(true);
    try {
      setOn(await setKeepAwake(!on));
    } catch (e) {
      toast(`Couldn't save: ${e instanceof Error ? e.message : String(e)}`, "error");
    } finally {
      setBusy(false);
    }
  }

  return { on, busy, toggle };
}
