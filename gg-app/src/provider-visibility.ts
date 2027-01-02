import { useMemo, useSyncExternalStore } from "react";
import type { ModelOption } from "./agent";

const KEY = "gg.hidden-providers";
export const RESTORE_PROVIDERS =
  "Models hidden. Turn on Show in model picker in Settings → AI Providers.";
const listeners = new Set<() => void>();
let fallback: string | null = null;

// Read even after a spell with no mounted pickers: another window may have changed it.
function snapshot(): string {
  try {
    return fallback ?? localStorage.getItem(KEY) ?? "[]";
  } catch {
    return fallback ?? "[]";
  }
}

function parse(raw: string): Set<string> {
  try {
    const ids: unknown = JSON.parse(raw);
    if (Array.isArray(ids))
      return new Set(ids.filter((id): id is string => typeof id === "string"));
  } catch {
    // Malformed preferences should never make models disappear.
  }
  return new Set();
}

function changed() {
  for (const listener of listeners) listener();
}
function storage(event: StorageEvent) {
  if (event.key !== KEY && event.key !== null) return;
  fallback = null;
  changed();
}
function subscribe(listener: () => void) {
  if (!listeners.size) window.addEventListener("storage", storage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener("storage", storage);
  };
}

export function setProviderVisible(provider: string, visible: boolean): void {
  const hidden = parse(snapshot());
  if (visible) hidden.delete(provider);
  else hidden.add(provider);
  const raw = JSON.stringify([...hidden]);
  try {
    localStorage.setItem(KEY, raw);
    fallback = null;
  } catch {
    fallback = raw;
  }
  changed();
}

export function useHiddenProviders(): ReadonlySet<string> {
  const raw = useSyncExternalStore(subscribe, snapshot, () => "[]");
  return useMemo(() => parse(raw), [raw]);
}

export function useVisibleModels(models: readonly ModelOption[]) {
  const hidden = useHiddenProviders();
  return useMemo(
    () => (hidden.size ? models.filter((m) => !hidden.has(m.provider)) : models),
    [models, hidden],
  );
}
