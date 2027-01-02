import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { FloatingSurface } from "../../src/FloatingSurface";
import { Icon } from "../../src/Icon";
import { useAnchoredPopover } from "../../src/popover";
import { platformClass } from "../../src/platform";

const corners = ["Top left", "Top right", "Bottom left", "Bottom right"];
const shortcut = platformClass(navigator.userAgent) === "platform-macos" ? "⌥⇧G" : "Alt ⇧ G";

export function ChatOptions({
  place,
  hide,
}: {
  place: (p: { x: number; y: number }) => void;
  hide: () => void;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const { anchorRef, popoverRef, style, side } = useAnchoredPopover<
    HTMLButtonElement,
    HTMLDivElement
  >(open, close, "below", { align: "end" });
  useEffect(() => {
    if (!open) return;
    // An outside click on the preview page never sends a pointer event into this frame.
    const dismiss = () => setOpen(false);
    window.addEventListener("blur", dismiss);
    return () => window.removeEventListener("blur", dismiss);
  }, [open]);
  return (
    <>
      <button
        type="button"
        className="ghost lp-options"
        ref={anchorRef}
        title="Move or hide chat"
        aria-label="Chat options"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(!open)}
      >
        <Icon name="dots" size={16} />
      </button>
      {createPortal(
        <FloatingSurface>
          {open && (
            <div
              ref={popoverRef}
              className="studio pop-panel lp-options-panel"
              data-side={side}
              style={style}
              role="dialog"
              aria-label="Chat options"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <header className="pop-head">
                <h2 className="pop-title">Move to corner</h2>
              </header>
              <div className="pop-body pop-scroll">
                <div className="lp-corners">
                  {corners.map((name, i) => (
                    <button
                      className="ctx-item"
                      type="button"
                      key={name}
                      data-pop-focus={i === 0 ? "" : undefined}
                      onClick={() => {
                        close();
                        place({ x: i % 2, y: Math.floor(i / 2) });
                      }}
                    >
                      <span
                        className="ctx-icon"
                        style={{ rotate: `${[-135, -45, 135, 45][i]}deg` }}
                      >
                        <Icon name="right" size={14} />
                      </span>
                      {name}
                    </button>
                  ))}
                </div>
                <div className="ctx-sep" />
                <button
                  type="button"
                  className="ctx-item lp-hide"
                  aria-keyshortcuts="Alt+Shift+G"
                  title={`Press ${shortcut} or reload the page to bring chat back`}
                  onClick={() => {
                    close();
                    hide();
                  }}
                >
                  <span className="ctx-icon">
                    <Icon name="hide" size={15} />
                  </span>
                  <span className="ctx-label">Hide until reload</span>
                  <kbd className="ctx-key">{shortcut}</kbd>
                </button>
              </div>
            </div>
          )}
        </FloatingSurface>,
        document.body,
      )}
    </>
  );
}
