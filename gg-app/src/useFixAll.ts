import { useCallback, useEffect, useState, useRef } from "react";
import {
  controlFixAll,
  getFixAll,
  startFixAll,
  subscribe,
  type FixAllControlAction,
  type FixAllState,
} from "./agent";
import { parseFixAllState } from "./fix-all";

export interface FixAll {
  /** Null until read; idle carries a preview of what a run would do. */
  state: FixAllState | null;
  error: string | null;
  /** Start a run; resolves to the refusal's reason, or null when it started. */
  start: () => Promise<string | null>;
  /** Pause, resume or stop; resolves to the refusal's reason, or null. */
  control: (
    action: FixAllControlAction,
    opts?: { confirmRestructure?: boolean },
  ) => Promise<string | null>;
  /** Read it again (the confirm dialog's preview follows the latest map). */
  reload: () => void;
}

const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * The window's Fix all run, kept live by the sidecar's `fix_all` events. It lives outside the
 * session's transcript state, so the badge survives the fresh session each step starts.
 */
export function useFixAll({ enabled, cwd }: { enabled: boolean; cwd: string | null }): FixAll {
  const project = cwd ?? "";
  const [state, setState] = useState<FixAllState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => {
    getFixAll()
      .then((s) => {
        setState(s);
        setError(null);
      })
      .catch((e: unknown) => setError(reasonOf(e)));
  }, []);

  // Mid-switch the project reads as none: keep the badge until a different project arrives.
  const shownFor = useRef("");
  useEffect(() => {
    if (!enabled) {
      shownFor.current = "";
      setState(null);
      setError(null);
      return;
    }
    if (!project) return;
    if (project !== shownFor.current) {
      shownFor.current = project;
      setState(null);
      setError(null);
    }
    reload();
  }, [enabled, project, reload]);

  useEffect(() => {
    if (!enabled || !project) return;
    return subscribe((e) => {
      if (e.type !== "fix_all") return;
      const next = parseFixAllState(e.data);
      if (next) setState(next);
    });
  }, [enabled, project]);

  const start = useCallback(async (): Promise<string | null> => {
    try {
      setState(await startFixAll());
      return null;
    } catch (e) {
      return reasonOf(e);
    }
  }, []);

  const control = useCallback(
    async (
      action: FixAllControlAction,
      opts?: { confirmRestructure?: boolean },
    ): Promise<string | null> => {
      try {
        const next = await controlFixAll(action, opts);
        setState(next);
        // A dismissed run goes back to idle: read the preview for the next one.
        if (next.status === "idle" && !next.preview) reload();
        return null;
      } catch (e) {
        return reasonOf(e);
      }
    },
    [reload],
  );

  return { state, error, start, control, reload };
}
