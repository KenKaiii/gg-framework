import { useCallback, useMemo, useState } from "react";
import {
  MARK_LIMIT,
  type MarkCheck,
  type Placement,
  type PickedElement,
  type PreviewMark,
  type PinView,
} from "../live-preview/protocol";
import { useSessionSelection } from "./session-attachments";

export interface DraftMark extends PreviewMark {
  moved?: boolean;
}
const empty: DraftMark[] = [];
export function usePreviewNotes(owner: string | null, opening: boolean) {
  const [draft, setDraft, restore] = useSessionSelection(owner, opening, empty);
  const [last, setLast] = useSessionSelection(owner, opening, empty);
  const [visit, setVisit] = useState<{ id: number; owner: string | null } | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const add = useCallback(
    (url: string, element: PickedElement, placement: Placement) => {
      setDraft((prev) => {
        if (prev.length >= MARK_LIMIT) return prev;
        return [
          ...prev,
          { url, element, ...placement, id: (prev[prev.length - 1]?.id ?? 0) + 1, note: "" },
        ];
      });
      setActive(null);
      setVisit(null);
    },
    [setDraft],
  );
  const check = useCallback(
    (checks: MarkCheck[], url: string) => {
      setDraft((prev) => {
        let changed = false;
        const next = prev.map((mark) => {
          const check = mark.url === url && checks.find((c) => c.id === mark.id);
          if (!check || mark.moved === check.moved) return mark;
          changed = true;
          return { ...mark, moved: check.moved };
        });
        return changed ? next : prev;
      });
    },
    [setDraft],
  );
  const selected = active ?? draft[draft.length - 1]?.id ?? null;
  const pins = useMemo(
    () =>
      draft.map(({ id, url, box, anchor, element: { selector, tag, text } }) => ({
        id,
        url,
        box,
        anchor,
        selector,
        tag,
        text,
      })),
    [draft],
  );
  const view = useCallback(
    (page: string, reveal: boolean): PinView => ({
      pins: pins
        .filter((p) => p.url === page)
        .map(({ id, box, anchor, selector, tag, text }) => ({
          id,
          box,
          anchor,
          selector,
          tag,
          text,
        })),
      active: selected,
      reveal,
    }),
    [pins, selected],
  );
  const revisit = visit?.owner === owner ? visit : null;
  return {
    draft,
    active: selected,
    add,
    check,
    view,
    revisit,
    blocked: draft.some((m) => m.moved !== false),
    hasText: draft.some((m) => m.note.trim()),
    edit: (id: number, note: string) =>
      setDraft((prev) => prev.map((m) => (m.id === id ? { ...m, note } : m))),
    focus: (id: number) => setActive(id),
    show: (id: number) => {
      setActive(id);
      setVisit({ id, owner });
    },
    remove: (id: number) => {
      setDraft((prev) => prev.filter((m) => m.id !== id));
      setVisit(null);
      setActive(null);
    },
    reset: () => {
      setLast(empty);
      setDraft(empty);
      setVisit(null);
      setActive(null);
    },
    clear: () => {
      setDraft(empty);
      setVisit(null);
      setActive(null);
    },
    recall:
      last.length && !draft.length
        ? () => {
            setDraft(last.map((m) => ({ ...m, moved: undefined })));
            setVisit({ id: last[0].id, owner });
            setActive(last[0].id);
          }
        : null,
    sent: () => {
      if (!draft.length) return;
      setLast(draft);
      setDraft(empty);
      setVisit(null);
      setActive(null);
    },
    restore: () => restore(draft),
  };
}
export type PreviewNotes = ReturnType<typeof usePreviewNotes>;

export function noteText(input: string, marks: DraftMark[]): string {
  return [input, ...marks.filter((m) => m.note.trim()).map((m) => `#${m.id}: ${m.note.trim()}`)]
    .filter(Boolean)
    .join("\n");
}
export function noteMeta(marks: DraftMark[], convert: (url: string) => string) {
  const batch = marks.map(({ id, element, url, box, anchor, note }) => ({
    id,
    element,
    url: convert(url),
    box,
    anchor,
    note: note.trim(),
  }));
  return { url: batch[0].url, element: null, marks: batch };
}
