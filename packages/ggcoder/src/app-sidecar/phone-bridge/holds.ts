// Who has each live session open: a desktop window, phones, or both. A phone
// holds a session like a window does; when the last holder lets go it is
// detached (still working) or closed, exactly as a window switching away.
import path from "node:path";
import type { WorkspaceMode } from "@kenkaiiii/gg-protocol";

export interface HoldableSession {
  mode: WorkspaceMode;
  chatAgent: string;
  sessionPath: () => string | undefined;
}

export function createSessionHolds(deps: {
  get: (id: string) => HoldableSession | undefined;
  /** No one holds it any more: detach it if it's worth keeping, else close it. */
  letGo: (id: string) => void;
}) {
  const windows = new Set<string>();
  // Session id → the phones (by phone id) holding it.
  const phones = new Map<string, Set<string>>();

  const phoneHeld = (id: string) => (phones.get(id)?.size ?? 0) > 0;

  return {
    windowOpened(id: string): void {
      windows.add(id);
    },
    /** A window let go. True: a phone still holds it, so leave it open. */
    windowClosed(id: string): boolean {
      windows.delete(id);
      return phoneHeld(id);
    },
    phoneHold(id: string, phone: string): void {
      let set = phones.get(id);
      if (!set) phones.set(id, (set = new Set()));
      set.add(phone);
    },
    phoneRelease(id: string, phone: string): void {
      const set = phones.get(id);
      if (!set?.delete(phone)) return;
      if (set.size > 0) return;
      phones.delete(id);
      if (!windows.has(id) && deps.get(id)) deps.letGo(id);
    },
    /** Every session this phone holds. */
    heldBy(phone: string): string[] {
      return [...phones].filter(([, set]) => set.has(phone)).map(([id]) => id);
    },
    holders(id: string): { window: boolean; phone: boolean } {
      return { window: windows.has(id), phone: phoneHeld(id) };
    },
    /**
     * A held session on this conversation: phone-held ones always (a window
     * opening what a phone has open shares it), window-held ones on request.
     */
    findHeld(
      sessionPath: string,
      mode: WorkspaceMode,
      chatAgent: string,
      { windows: includeWindows }: { windows: boolean },
    ): string | null {
      const want = path.resolve(sessionPath);
      const ids = new Set([...phones.keys(), ...(includeWindows ? windows : [])]);
      for (const id of ids) {
        const s = deps.get(id);
        const own = s?.sessionPath();
        if (!s || !own || path.resolve(own) !== want) continue;
        if (s.mode !== mode || (mode === "chat" && s.chatAgent !== chatAgent)) continue;
        return id;
      }
      return null;
    },
    /** The session closed (swept, disposed): forget every hold on it. */
    forget(id: string): void {
      windows.delete(id);
      phones.delete(id);
    },
  };
}

export type SessionHolds = ReturnType<typeof createSessionHolds>;
