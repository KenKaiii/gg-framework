import { useSyncExternalStore } from "react";

export type BannerTiming = "away" | "other" | "always";
const keys = {
  sound: "gg-sound-enabled",
  notifications: "gg-notifications-enabled",
  done: "gg.sound.done",
  input: "gg.sound.input",
  error: "gg.sound.error",
  previews: "gg.notifications.previews",
  timing: "gg.notifications.timing",
} as const;
type Preference = keyof typeof keys;
const cache = new Map<Preference, string | null>();
const listeners = new Set<() => void>();

function read(key: Preference): string | null {
  if (!cache.has(key)) {
    try {
      cache.set(key, localStorage.getItem(keys[key]));
    } catch {
      return null;
    }
  }
  return cache.get(key) ?? null;
}

// The window delivering alerts needn't be the one showing Settings.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    for (const key of Object.keys(keys) as Preference[]) {
      if (event.key === null || event.key === keys[key]) cache.delete(key);
    }
    for (const listener of listeners) listener();
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function alertEnabled(key: Exclude<Preference, "timing">): boolean {
  return key === "previews" ? read(key) === "1" : read(key) !== "0";
}

export function bannerTiming(): BannerTiming {
  const timing = read("timing");
  return timing === "always" || timing === "other" ? timing : "away";
}

export function setAlertPreference(key: "timing", value: BannerTiming): void;
export function setAlertPreference(key: Exclude<Preference, "timing">, value: boolean): void;
export function setAlertPreference(key: Preference, value: boolean | BannerTiming): void {
  const saved = typeof value === "string" ? value : value ? "1" : "0";
  cache.set(key, saved);
  try {
    localStorage.setItem(keys[key], saved);
  } catch {
    // Keep the in-memory choice if storage isn't available.
  }
  for (const listener of listeners) listener();
}

export function useAlertEnabled(key: Exclude<Preference, "timing">): boolean {
  return useSyncExternalStore(subscribe, () => alertEnabled(key));
}

export function useBannerTiming(): BannerTiming {
  return useSyncExternalStore(subscribe, bannerTiming);
}
