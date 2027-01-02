import { useCallback, useLayoutEffect, useRef, type WheelEvent } from "react";
import { pinAfterScroll, pinAfterWheel } from "../../src/transcript-pin";

export function useThreadScroll() {
  const stickToBottomRef = useRef(true);
  const threadRef = useRef<HTMLDivElement>(null);
  const lastTop = useRef(0);
  const scrollToBottom = useCallback(() => {
    const thread = threadRef.current;
    if (!thread || !stickToBottomRef.current || !thread.clientHeight) return;
    thread.scrollTop = thread.scrollHeight;
    lastTop.current = thread.scrollTop;
  }, []);

  useLayoutEffect(() => {
    const thread = threadRef.current;
    if (!thread) return;
    const observer = new ResizeObserver(scrollToBottom);
    observer.observe(thread);
    // The working line grows on its own clock without a new transcript item.
    const lane = thread.querySelector(":scope > .turn-lane");
    if (lane) observer.observe(lane);
    return () => observer.disconnect();
  }, [scrollToBottom]);

  function onScroll() {
    const thread = threadRef.current;
    if (!thread || !thread.clientHeight) return;
    stickToBottomRef.current = pinAfterScroll(stickToBottomRef.current, lastTop.current, thread);
    lastTop.current = thread.scrollTop;
  }
  function onWheel(event: WheelEvent<HTMLDivElement>) {
    stickToBottomRef.current = pinAfterWheel(stickToBottomRef.current, event, event.currentTarget);
  }
  return { threadRef, stickToBottomRef, scrollToBottom, onScroll, onWheel };
}
