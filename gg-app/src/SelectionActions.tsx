import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { barPosition, selectedTextIn } from "./selection-quote";

interface Props {
  /** The transcript scroller; only selections wholly inside it get the bar. */
  rootRef: React.RefObject<HTMLElement | null>;
  onQuote: (text: string) => void;
  onAttach: (text: string) => void;
}

/** Quote or Attach, floating by text the user selected in the chat. */
export function SelectionActions({ rootRef, onQuote, onAttach }: Props): React.ReactElement | null {
  const [text, setText] = useState<string | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const pointerDown = useRef(false);

  const read = useCallback(() => {
    const selected = selectedTextIn(window.getSelection(), rootRef.current);
    setText(selected);
    if (!selected) setPos(null);
  }, [rootRef]);

  const place = useCallback(() => {
    const selection = window.getSelection();
    const bar = barRef.current;
    if (!selection || selection.rangeCount === 0 || !bar) return;
    const rects = selection.getRangeAt(0).getClientRects();
    const end = rects[rects.length - 1] ?? selection.getRangeAt(0).getBoundingClientRect();
    setPos(
      barPosition(
        end,
        { width: bar.offsetWidth, height: bar.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
      ),
    );
  }, []);

  useEffect(() => {
    const onSelection = () => {
      // While dragging, only an emptied selection matters; the bar waits for the release.
      if (pointerDown.current) {
        if (window.getSelection()?.isCollapsed) setText(null);
        return;
      }
      read();
    };
    const onDown = (e: PointerEvent) => {
      if (barRef.current?.contains(e.target as Node)) return;
      pointerDown.current = true;
      setText(null);
    };
    const onUp = () => {
      if (!pointerDown.current) return;
      pointerDown.current = false;
      read();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setText(null);
    };
    document.addEventListener("selectionchange", onSelection);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("pointerup", onUp, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("selectionchange", onSelection);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("pointerup", onUp, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [read]);

  // Placed after it renders, so its real size keeps it on screen; follows the text on scroll.
  useLayoutEffect(() => {
    if (!text) return;
    place();
    const onScroll = () => place();
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [text, place]);

  if (!text) return null;
  const act = (run: (value: string) => void) => () => {
    run(text);
    window.getSelection()?.removeAllRanges();
    setText(null);
  };
  // Pressing a button must not clear the selection it acts on.
  const keep = (e: React.PointerEvent | React.MouseEvent) => e.preventDefault();
  return createPortal(
    <div
      ref={barRef}
      className="selection-bar"
      role="toolbar"
      aria-label="Selected text"
      style={pos ?? { left: 0, top: 0, visibility: "hidden" }}
    >
      <button
        type="button"
        className="selection-bar-btn"
        title="Quote it in your message"
        onPointerDown={keep}
        onMouseDown={keep}
        onClick={act(onQuote)}
      >
        Quote
      </button>
      <button
        type="button"
        className="selection-bar-btn"
        title="Attach it to your message as a file"
        onPointerDown={keep}
        onMouseDown={keep}
        onClick={act(onAttach)}
      >
        Attach
      </button>
    </div>,
    document.body,
  );
}
