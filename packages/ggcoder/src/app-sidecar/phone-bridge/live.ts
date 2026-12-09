// The live session list phones see in their drawer: pushed when it changes.
import type { PhoneLiveSession } from "@kenkaiiii/gg-protocol";

export function createLiveFeed(opts: {
  list: () => PhoneLiveSession[];
  push: (sessions: PhoneLiveSession[]) => void;
  intervalMs?: number;
}) {
  let last = "";
  let timer: NodeJS.Timeout | null = null;
  const tick = (force = false) => {
    let now: PhoneLiveSession[];
    try {
      now = opts.list();
    } catch {
      return;
    }
    const text = JSON.stringify(now);
    if (!force && text === last) return;
    last = text;
    opts.push(now);
  };
  return {
    start() {
      if (timer) return;
      timer = setInterval(() => tick(), opts.intervalMs ?? 1500);
      timer.unref?.();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
    /** Check now; `force` pushes even when nothing changed (a phone just linked). */
    refresh(force = false) {
      tick(force);
    },
    current(): PhoneLiveSession[] {
      return opts.list();
    },
  };
}
