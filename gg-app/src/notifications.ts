// Whether finished / waiting sessions raise an OS notification. Saved per
// machine in localStorage, like sounds.ts.
const STORAGE_KEY = "gg-notifications-enabled";

function loadEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "0";
  } catch {
    return true;
  }
}

let enabled = loadEnabled();

export function isNotificationsEnabled(): boolean {
  return enabled;
}

export function setNotificationsEnabled(on: boolean): void {
  enabled = on;
  try {
    localStorage.setItem(STORAGE_KEY, on ? "1" : "0");
  } catch {
    // Storage unavailable — keep the in-memory toggle only.
  }
}
