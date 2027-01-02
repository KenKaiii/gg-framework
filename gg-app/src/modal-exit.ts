import type { MouseEventHandler } from "react";
import { skipExit } from "./view-transition";

export function exitModal(panel: HTMLElement | null, remove: () => void): void {
  if (!panel || panel.inert) return;
  const backdrop = panel.parentElement;
  if (!backdrop || !panel.getAnimations || document.hidden || skipExit()) return remove();

  // Escape can interrupt the entrance. Reverse from the live pose, including the scrim.
  const pose = getComputedStyle(panel);
  panel.style.opacity = pose.opacity;
  panel.style.transform = pose.transform;
  backdrop.style.backgroundColor = getComputedStyle(backdrop).backgroundColor;
  panel.inert = true;
  backdrop.dataset.exiting = "";
  const exit = panel
    .getAnimations()
    .find((a) => "animationName" in a && a.animationName === "surface-out");
  if (!exit) return remove();
  const finish = (): void => {
    if (panel.isConnected) remove();
  };
  void exit.finished.then(finish, finish);
}

export function modalDismissHandler(remove: () => void): MouseEventHandler<HTMLButtonElement> {
  return (event) => {
    const panel = event.currentTarget.closest<HTMLElement>(".modal");
    if (panel) exitModal(panel, remove);
    else remove();
  };
}
