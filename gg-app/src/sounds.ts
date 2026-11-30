// UI sound effects. Every cue but fugu is synthesized (ascii-sounds.ts) in the
// Studio's terminal palette; fugu stays a bundled mp3, cloned per play so
// overlapping plays never cut each other off.
import fuguUrl from "./assets/fugu.mp3";
import { playSynth } from "./ascii-sounds";

export type UiSound =
  "click" | "warning" | "hover" | "done" | "fugu" | "levelUp" | "xp" | "updateReady" | "error";

// Per-sound master volume: clicks are frequent so they sit quietest.
const VOLUME: Record<UiSound, number> = {
  click: 0.18,
  warning: 0.4,
  hover: 0.12,
  done: 0.45,
  fugu: 0.6,
  levelUp: 0.45,
  xp: 0.4,
  updateReady: 0.42,
  error: 0.42,
};

let fugu: HTMLAudioElement | null = null;

const STORAGE_KEY = "gg-sound-enabled";

function loadEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "0";
  } catch {
    return true;
  }
}

let enabled = loadEnabled();

/** Whether UI sounds are currently enabled. */
export function isSoundEnabled(): boolean {
  return enabled;
}

/** Toggle all UI sounds. Persisted per-machine in localStorage. */
export function setSoundEnabled(on: boolean): void {
  enabled = on;
  try {
    localStorage.setItem(STORAGE_KEY, on ? "1" : "0");
  } catch {
    // Storage unavailable — keep the in-memory toggle only.
  }
}

/** Play a UI sound. Best-effort: autoplay rejections and decode errors are
 *  swallowed so audio never disrupts the UI. */
export function playSound(sound: UiSound): void {
  if (!enabled) return;
  try {
    if (sound !== "fugu") {
      playSynth(sound, VOLUME[sound]);
      return;
    }
    fugu ??= Object.assign(new Audio(fuguUrl), { preload: "auto" });
    const node = fugu.cloneNode(true) as HTMLAudioElement;
    node.volume = VOLUME.fugu;
    void node.play().catch(() => {});
  } catch {
    // Audio unavailable — ignore.
  }
}
