import { useSyncExternalStore } from "react";

// Starred models, on this computer and shared by every window (localStorage).
const KEY = "gg.model-favorites";
const EMPTY: readonly string[] = [];
let cache: readonly string[] | null = null;
const listeners = new Set<() => void>();

function read(): readonly string[] {
  if (cache) return cache;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    cache = Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string") : EMPTY;
  } catch {
    cache = EMPTY;
  }
  return cache;
}

export function modelFavorites(): readonly string[] {
  return read();
}

export function toggleModelFavorite(id: string): void {
  const current = read();
  const next = current.includes(id) ? current.filter((f) => f !== id) : [...current, id];
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the star still holds for this window.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent): void => {
    if (event.key !== KEY) return;
    cache = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useModelFavorites(): readonly string[] {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}
