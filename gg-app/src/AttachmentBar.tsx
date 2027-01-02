import { useLayoutEffect, useMemo, useRef } from "react";
import { FileIcon } from "./FileIcon";
import { Icon } from "./Icon";
import type { PendingAttachment } from "./attachments";
import { pinSize, usePresenceList } from "./usePresenceList";

/** Exit duration of `.attach-bar.leaving` / `.attach-chip.leaving`: equal to `--dur-strip-out` in App.css; scripts/motion-tokens.test.mjs enforces it. */
const EXIT_MS = 220;

const keyOf = (a: PendingAttachment): string => String(a.id);

/**
 * Staged attachment chips shown above the chat input. Images show a thumbnail;
 * videos/files show an icon + name. Each has a remove button. Chips pop in when
 * added and collapse out when removed (or sent); the bar itself grows open and
 * folds shut so the composer glides instead of jumping.
 */
export function AttachmentBar({
  attachments,
  restoring,
  onRemove,
  onOpenImage,
  sendCount = 0,
}: {
  attachments: PendingAttachment[];
  restoring?: boolean;
  onRemove: (id: number) => void;
  /** Open an image chip's preview (a data URL) in the default image viewer. */
  onOpenImage: (previewUrl: string, from: HTMLElement) => void;
  /** Composer sends so far. A change drops chips the send cleared without an exit (see usePresenceList). */
  sendCount?: number;
}): React.ReactElement | null {
  const shown = usePresenceList(attachments, keyOf, EXIT_MS, sendCount);
  const empty = shown.length === 0;
  const barLeaving = !empty && shown.every((p) => p.leaving);
  const barRef = useRef<HTMLDivElement>(null);
  // Measure on mount (enter grows to this height) and again when the bar starts
  // leaving (exit folds from it).
  useLayoutEffect(() => {
    const bar = barRef.current;
    pinSize(bar);
    // Restoring a draft isn't adding a file: don't grow it over the new chat.
    if (restoring && bar) {
      for (const animation of bar.getAnimations?.({ subtree: true }) ?? []) animation.finish();
    }
  }, [barLeaving, empty, restoring]);

  if (empty) return null;
  return (
    <div ref={barRef} className={`attach-bar${barLeaving ? " leaving" : ""}`}>
      {shown.map(({ item: a, key, leaving }) => (
        <div
          key={key}
          ref={leaving ? pinSize : undefined}
          className={`attach-chip${a.previewUrl ? " tile" : ""}${leaving ? " leaving" : ""}`}
          title={a.name}
          inert={leaving}
        >
          {a.previewUrl ? (
            <button
              type="button"
              className="attach-thumb-open"
              aria-label={`Open ${a.name}`}
              onClick={(e) => a.previewUrl && onOpenImage(a.previewUrl, e.currentTarget)}
            >
              <img className="attach-thumb" src={a.previewUrl} alt="" />
            </button>
          ) : (
            <>
              <span className="attach-icon">
                <FileIcon name={a.name} size={16} />
              </span>
              <span className="attach-name">{a.name}</span>
            </>
          )}
          <button
            type="button"
            className="attach-remove"
            aria-label={`Remove ${a.name}`}
            onClick={() => onRemove(a.id)}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

/** An element picked in the preview panel, staged for the next message. */
export interface PickedChip {
  /** Shown on the chip, e.g. `<button> Pay $48`. */
  label: string;
  /** Where it is, for the tooltip. */
  title: string;
}

// One slot: a new pick replaces the chip in place rather than entering beside a leaving one.
const pickedKey = (): string => "picked";

/**
 * The picked element as a chip above the input, with the attachment chips'
 * look and their grow-in and fold-out.
 */
export function PickedElementBar({
  icon = "cursor",
  picked,
  onRemove,
  sendCount = 0,
}: {
  icon?: "cursor" | "chat-dots";
  picked: PickedChip | null;
  onRemove: () => void;
  sendCount?: number;
}): React.ReactElement | null {
  // One stable list per chip: usePresenceList diffs by identity, and a fresh array
  // every render would set its state on every render.
  const label = picked?.label ?? null;
  const title = picked?.title ?? "";
  const items = useMemo(() => (label === null ? [] : [{ label, title }]), [label, title]);
  const shown = usePresenceList(items, pickedKey, EXIT_MS, sendCount);
  const empty = shown.length === 0;
  const barLeaving = !empty && shown.every((p) => p.leaving);
  const barRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => pinSize(barRef.current), [barLeaving, empty]);

  if (empty) return null;
  return (
    <div ref={barRef} className={`attach-bar${barLeaving ? " leaving" : ""}`}>
      {shown.map(({ item: p, key, leaving }) => (
        <div
          // A new element remounts the chip, so it pops in like a new attachment.
          key={`${key}\n${p.label}\n${p.title}`}
          ref={leaving ? pinSize : undefined}
          className={`attach-chip${leaving ? " leaving" : ""}`}
          title={p.title}
          inert={leaving}
        >
          <span className="attach-icon">
            <Icon name={icon} size={16} />
          </span>
          <span className="attach-name">{p.label}</span>
          <button
            type="button"
            className="attach-remove"
            aria-label={`Remove ${p.label}`}
            onClick={onRemove}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
