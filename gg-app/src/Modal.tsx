import { useEffect, useId, useRef, type RefObject } from "react";
import { Icon } from "./Icon";
import { createPortal } from "react-dom";
import { useDialogFocus } from "./dialog-focus";
import { exitModal } from "./modal-exit";
import { ModalEmbedProvider, useModalEmbedState } from "./modal-embed";

interface ModalProps {
  title: React.ReactNode;
  children: React.ReactNode;
  onClose: () => void;
  /** Extra class on the `.modal` box (e.g. width overrides). */
  className?: string;
  hideHeader?: boolean;
  dialogRef?: RefObject<HTMLDivElement | null>;
  /** Async dismissals own the transition around their eventual removal. */
  animateDismiss?: boolean;
  // A non-blocking picker keeps the surrounding window interactive.
  onOutsideClick?: (event: MouseEvent) => void;
}

/**
 * Reusable centered modal with Escape, focus containment, and focus return.
 * Inside `<EmbeddedModal>` (the Settings screen's tabs) it renders its content
 * as a page section instead.
 */
export function Modal(props: ModalProps): React.ReactElement {
  return useModalEmbedState() === "embed" ? (
    <ModalSection {...props} />
  ) : (
    <ModalDialog {...props} />
  );
}

/**
 * The page form: the modal's content in flow, nothing floating. Its title is
 * the section's accessible name only; the page header names it on screen.
 */
function ModalSection({ title, children, className }: ModalProps): React.ReactElement {
  const titleId = useId();
  return (
    <section
      className={className ? `settings-panel ${className}` : "settings-panel"}
      aria-labelledby={titleId}
    >
      <h2 id={titleId} className="sr-only">
        {title}
      </h2>
      <ModalEmbedProvider state="panel">{children}</ModalEmbedProvider>
    </section>
  );
}

function ModalDialog({
  title,
  children,
  onClose,
  className,
  hideHeader = false,
  dialogRef: externalRef,
  animateDismiss = true,
  onOutsideClick,
}: ModalProps): React.ReactElement {
  const ownRef = useRef<HTMLDivElement>(null);
  const dialogRef = externalRef ?? ownRef;
  const titleId = useId();
  // Escape, backdrop, × and ModalDismissButton share dismissal motion.
  // Save/Confirm/navigation remain separate actions owned by the parent.
  const dismiss = (): void => {
    if (animateDismiss) exitModal(dialogRef.current, onClose);
    else onClose();
  };
  useDialogFocus(dialogRef, dismiss, !onOutsideClick);
  useEffect(() => {
    if (!onOutsideClick) return;
    // Commit before the destination's click handler can replace this screen.
    const outside = (event: MouseEvent): void => {
      if (
        !dialogRef.current?.inert &&
        event.target instanceof Node &&
        !dialogRef.current?.contains(event.target)
      ) {
        onOutsideClick(event);
      }
    };
    document.addEventListener("click", outside, true);
    return () => document.removeEventListener("click", outside, true);
  }, [dialogRef, onOutsideClick]);

  // Portalled to <body>. A modal opened from a trigger nested inside the app
  // shell (the radio button lives in the nav bar) would otherwise be trapped in
  // that ancestor's stacking context, and paint UNDER later siblings — the
  // transcript showed straight through the panel. Rendering at the document
  // root makes every modal immune to wherever its trigger happens to live.
  return createPortal(
    <div
      className="modal-backdrop"
      style={onOutsideClick ? { pointerEvents: "none" } : undefined}
      onMouseDown={(event) => {
        if (!onOutsideClick && event.target === event.currentTarget) dismiss();
      }}
    >
      <div
        ref={dialogRef}
        className={className ? `modal ${className}` : "modal"}
        role="dialog"
        aria-modal={!onOutsideClick}
        style={onOutsideClick ? { pointerEvents: "auto" } : undefined}
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        {hideHeader ? (
          <h2 id={titleId} className="sr-only">
            {title}
          </h2>
        ) : (
          <div className="modal-head">
            <h2 id={titleId} className="modal-title">
              {title}
            </h2>
            <button
              className="modal-close"
              data-dust=""
              type="button"
              aria-label="Close"
              title="Close"
              onClick={dismiss}
            >
              <Icon name="close" />
            </button>
          </div>
        )}
        {/* A dialog's own contents are never embedded, even when a page
            section opened it. */}
        <ModalEmbedProvider state="none">{children}</ModalEmbedProvider>
      </div>
    </div>,
    document.body,
  );
}
