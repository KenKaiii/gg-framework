import { vi } from "vitest";

export function holdModalExit(panel: HTMLElement) {
  let finish!: () => void;
  let cancel!: () => void;
  const finished = new Promise<void>((resolve, reject) => {
    finish = resolve;
    cancel = () => reject(new DOMException("Cancelled", "AbortError"));
  });
  const animations = vi.fn(() => [{ animationName: "surface-out", finished }]);
  Object.defineProperty(panel, "getAnimations", { value: animations });
  return { animations, finish, cancel };
}
