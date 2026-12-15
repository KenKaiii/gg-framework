import { useCallback, useLayoutEffect, useRef } from "react";
import type { PendingAttachment } from "./attachments";
import { continuesSession } from "./session-continuations";
import { NEW_DRAFT_PREFIX } from "./session-drafts";

// Unsent composer attachments, kept per session like the text draft, so
// switching away and back never drops them. In memory only: they're file
// contents, too big for localStorage, and a restart may drop them.
const kept = new Map<string, PendingAttachment[]>();

/** Keep the composer's staged attachments with their session (keyed by `draftKey`). */
export function useSessionAttachments(
  key: string | null,
  attachments: PendingAttachment[],
  setAttachments: React.Dispatch<React.SetStateAction<PendingAttachment[]>>,
  store: Map<string, PendingAttachment[]> = kept,
): (files: PendingAttachment[]) => void {
  const ownerRef = useRef<string | null>(null);
  const switchingRef = useRef(false);
  const attachmentsRef = useRef(attachments);
  // Saved as they change, only while the composer shows the owner's session:
  // a switch clears them in the same render that drops the key.
  useLayoutEffect(() => {
    attachmentsRef.current = attachments;
    if (key === null || switchingRef.current || key !== ownerRef.current) return;
    if (attachments.length > 0) store.set(key, attachments);
    else store.delete(key);
  }, [key, attachments, store]);

  // Restore alongside the draft, before the empty composer can paint.
  useLayoutEffect(() => {
    if (key === null) {
      switchingRef.current = true;
      return;
    }
    const switching = switchingRef.current;
    switchingRef.current = false;
    const owner = ownerRef.current;
    if (owner === key) {
      if (switching) setAttachments(store.get(key) ?? []);
      return;
    }
    ownerRef.current = key;
    // The window's first session: nothing of this window's to bring back.
    if (owner === null) return;
    const firstSave =
      !switching && owner.startsWith(NEW_DRAFT_PREFIX) && !key.startsWith(NEW_DRAFT_PREFIX);
    if (firstSave || continuesSession(owner, key)) {
      store.delete(owner);
      if (attachmentsRef.current.length > 0) store.set(key, attachmentsRef.current);
      return;
    }
    const saved = store.get(key);
    if (saved) setAttachments(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return useCallback(
    (files: PendingAttachment[]) => {
      if (!key || !files.length) return;
      if (!switchingRef.current && ownerRef.current && continuesSession(key, ownerRef.current))
        setAttachments((prev) => [...prev, ...files]);
      else store.set(key, [...(store.get(key) ?? []), ...files]);
    },
    [key, setAttachments, store],
  );
}
