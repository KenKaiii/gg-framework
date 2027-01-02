import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export function usePanelState<T extends object>(session: string | null) {
  const [panels, setPanels] = useState(() => new Map<string | null, Partial<T>>());
  const update = useCallback(
    (patch: Partial<T>) => {
      setPanels((prev) => new Map(prev).set(session, { ...prev.get(session), ...patch }));
    },
    [session],
  );
  const current: Partial<T> = panels.get(session) ?? {};
  return [current, update] as const;
}

function readLayout(key: string, widthKey: string) {
  try {
    const width = Number(localStorage.getItem(widthKey));
    return {
      key,
      open: localStorage.getItem(key) === "1",
      width: Number.isFinite(width) && width > 0 ? width : null,
    };
  } catch {
    return { key, open: false, width: null };
  }
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Unavailable storage: the choice lasts for this window only.
  }
}

export function usePanelLayout(
  panel: "preview" | "feature-map",
  project: string,
  session: string | null,
  enabled: boolean,
) {
  const scope = session ? JSON.stringify([project, session]) : project;
  const key = `gg-${panel}-open:${scope}`;
  const widthKey = `gg-${panel}-width:${scope}`;
  // A return to the same session must not accept replies from the earlier visit.
  const [visit, setVisit] = useState({ key, enabled });
  const changed = visit.key !== key || visit.enabled !== enabled;
  if (changed) setVisit({ key, enabled });
  const active = useRef<typeof visit | null>(null);
  useLayoutEffect(() => {
    active.current = visit;
    return () => {
      active.current = null;
    };
  }, [visit]);
  const isCurrent = useCallback(() => visit.enabled && active.current === visit, [visit]);
  const [layout, setLayout] = useState(() => readLayout(key, widthKey));
  // Never let the outgoing tab start a preview or close Git in the incoming session.
  const current = layout.key === key ? layout : readLayout(key, widthKey);
  if (layout !== current) setLayout(current);
  const show = useCallback(
    (open: boolean) => {
      setLayout((prev) => (prev.key === key ? { ...prev, open } : prev));
    },
    [key],
  );
  const setOpen = useCallback(
    (open: boolean) => {
      show(open);
      if (project) remember(key, open ? "1" : "0");
    },
    [project, key, show],
  );
  const hide = useCallback(() => show(false), [show]);
  const setWidth = useCallback(
    (next: number) => {
      const width = Math.round(next);
      setLayout((prev) => (prev.key === key ? { ...prev, width } : prev));
      if (project) remember(widthKey, String(width));
    },
    [key, project, widthKey],
  );
  useEffect(() => {
    if (!enabled || !project) return;
    const onStorage = (e: StorageEvent) => {
      if (e.key === key && e.newValue !== null) show(e.newValue === "1");
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [enabled, project, key, show]);
  return { open: current.open, width: current.width, setOpen, setWidth, hide, changed, isCurrent };
}
