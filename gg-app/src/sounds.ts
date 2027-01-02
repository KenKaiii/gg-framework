// UI sound effects. Every cue but fugu is synthesized (ascii-sounds.ts) in the
// Studio's terminal palette; fugu stays a bundled mp3, cloned per play so
// overlapping plays never cut each other off.
import { alertEnabled, setAlertPreference } from "./notifications";
import fuguUrl from "./assets/fugu.mp3";
import { playSynth } from "./ascii-sounds";

export type UiSound =
  | "click"
  | "warning"
  | "hover"
  | "input"
  | "done"
  | "fugu"
  | "updateReady"
  | "error"
  | "lift"
  | "slot"
  | "drop";

// Velvet's click is mixed quieter than its chord; both use the sampler's default level.
const VOLUME: Record<UiSound, number> = {
  click: 0.55,
  warning: 0.4,
  hover: 0.12,
  done: 0.55,
  input: 0.5,
  fugu: 0.6,
  updateReady: 0.42,
  error: 0.42,
  lift: 0.35,
  slot: 0.16,
  drop: 0.55,
};

let fugu: HTMLAudioElement | null = null;

export const setSoundEnabled = (on: boolean): void => setAlertPreference("sound", on);
export const isSoundEnabled = (): boolean => alertEnabled("sound");

/** Play a UI sound, a synthesized one `delay` seconds from now. Best-effort:
 *  autoplay rejections and decode errors are swallowed so audio never disrupts the UI. */
export function playSound(sound: UiSound, delay = 0): void {
  if (!isSoundEnabled()) return;
  if ((sound === "done" || sound === "input" || sound === "error") && !alertEnabled(sound)) return;
  try {
    if (sound !== "fugu") {
      playSynth(sound, VOLUME[sound], delay);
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
