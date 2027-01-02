import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { PendingAttachment } from "./attachments";
import { continuesSession } from "./session-continuations";
import { NEW_DRAFT_PREFIX } from "./session-drafts";

// File contents and page selections stay in this window, never in localStorage.
const kept = new Map<string, PendingAttachment[]>();
const noFiles: PendingAttachment[] = [];

function populated(value: unknown): boolean {
  return Array.isArray(value) ? value.length > 0 : value != null;
}

function useSessionPart<T>(
  key: string | null,
  value: T,
  setValue: Dispatch<SetStateAction<T>>,
  store: Map<string, T>,
  opening: boolean,
  empty: T,
) {
  const ownerRef = useRef<string | null>(null);
  const switchingRef = useRef(false);
  useLayoutEffect(() => {
    if (key === null || switchingRef.current || key !== ownerRef.current) return;
    if (populated(value)) store.set(key, value);
    else store.delete(key);
  }, [key, value, store]);

  useLayoutEffect(() => {
    if (key === null) {
      switchingRef.current = true;
      return;
    }
    const wasUnkeyed = switchingRef.current;
    switchingRef.current = false;
    const owner = ownerRef.current;
    ownerRef.current = key;
    if (owner === null) {
      if (populated(value)) store.set(key, value);
      return;
    }
    if (owner === key && !wasUnkeyed) return;
    const firstSave =
      !opening &&
      !wasUnkeyed &&
      owner.startsWith(NEW_DRAFT_PREFIX) &&
      !key.startsWith(NEW_DRAFT_PREFIX);
    if (owner !== key && (firstSave || continuesSession(owner, key))) {
      store.delete(owner);
      if (populated(value)) store.set(key, value);
      return;
    }
    const saved = store.get(key);
    // A reset cleared the old chips. Anything added while the key was unknown belongs here.
    if (wasUnkeyed && populated(value)) {
      if (Array.isArray(saved) && Array.isArray(value)) setValue(saved.concat(value) as T);
      else store.set(key, value);
    } else if (saved || populated(value)) setValue(saved ?? empty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return useCallback(
    (update: (previous: T) => T) => {
      if (!key) return;
      if (!switchingRef.current && ownerRef.current && continuesSession(key, ownerRef.current))
        setValue(update);
      else store.set(key, update(store.get(key) ?? empty));
    },
    [key, setValue, store, empty],
  );
}

export function useSessionAttachments(
  key: string | null,
  attachments: PendingAttachment[],
  setAttachments: Dispatch<SetStateAction<PendingAttachment[]>>,
  store: Map<string, PendingAttachment[]> = kept,
  opening = false,
): (files: PendingAttachment[]) => void {
  const restore = useSessionPart(key, attachments, setAttachments, store, opening, noFiles);
  return useCallback(
    (files: PendingAttachment[]) => {
      if (files.length) restore((previous) => [...previous, ...files]);
    },
    [restore],
  );
}

export function useSessionSelection<T>(key: string | null, opening: boolean, empty: T) {
  const [value, setValue] = useState(empty);
  const [store] = useState(() => new Map<string, T>());
  const restore = useSessionPart(key, value, setValue, store, opening, empty);
  return [
    value,
    setValue,
    (failed: T) => {
      if (populated(failed)) restore((current) => (populated(current) ? current : failed));
    },
    restore,
  ] as const;
}
