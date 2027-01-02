import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import { flushSync } from "react-dom";
import type { createChatLayoutMotion } from "./chat-layout-motion";
import { firstOpenAskId } from "./ask-user";
import { isHiddenScroller, pinAfterScroll, pinAfterWheel } from "./transcript-pin";
import { viewportScale } from "./motion-geometry";
import { readingInset, readingRow, restoreReadingRow, type ReaderPlace } from "./scroll-anchor";
import { createBookmarks, type Conversation } from "./transcript-cache";
import {
  bookmark,
  resolveBookmark,
  type ReadingBookmark,
  earlierStartId,
  windowStartIndex,
} from "./transcript-window";
import { dissolveInAbove, teleport } from "./transcript-motion";
import type { Item } from "./transcript-item";

/**
 * Transcript scroll pinning, the mounted history window, and the jump controls
 * (latest / new / open question). Extracted from App.tsx; App passes the shared
 * transcript ref + layout motion in and reads everything back.
 */
export function useTranscriptScroll({
  items,
  scrollRef,
  chatLayout,
  loadOlder,
  before,
  hydrating = false,
}: {
  hydrating?: boolean;
  loadOlder?: (reveal: (firstId: number) => void) => void;
  before?: number;
  items: Item[];
  scrollRef: RefObject<HTMLDivElement | null>;
  chatLayout: ReturnType<typeof createChatLayoutMotion>;
}) {
  // Whether the transcript is "pinned" to the bottom. Auto-scroll only runs
  // while pinned. The user scrolling up un-pins it — so they can read freely
  // even while the agent keeps streaming — and scrolling back down to the
  // bottom re-pins (rules in transcript-pin.ts). Default true so a fresh
  // transcript follows the newest output.
  const stickToBottomRef = useRef(true);
  // The transcript's offset as last seen by a scroll event or left by our own
  // scrollToBottom — the baseline that tells an up-scroll from a down-scroll.
  const lastScrollTopRef = useRef(0);
  // The transcript's viewport size as last seen, so a scroll caused by a
  // resize or a zoom step isn't mistaken for the reader's (transcript-pin.ts).
  const lastViewportRef = useRef({ width: 0, height: 0 });
  const noteTranscriptViewport = useCallback((el: HTMLElement): boolean => {
    const last = lastViewportRef.current;
    const { clientWidth: width, clientHeight: height } = el;
    if (last.width === width && last.height === height) return false;
    lastViewportRef.current = { width, height };
    // The first measurable frame can already contain a reader's scroll into history.
    return last.height > 0;
  }, []);

  // Pin to the bottom. Images (screenshots / attachments) load asynchronously
  // and grow the content after this fires, so it's also called from each image's
  // onLoad to keep the newest content visible.
  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    // Lifted, not cancelled: this also runs every frame the dock resizes, and
    // ending a glide there snapped the chat the rest of the way in one frame.
    chatLayout.still(() => {
      const height = el.scrollHeight;
      if (el.scrollTop !== height - el.clientHeight) el.scrollTo({ top: height });
      // A reader's scroll landing in this same frame shares one scroll event with
      // this jump; measuring it from the pre-jump offset would read up as down.
      lastScrollTopRef.current = el.scrollTop;
    });
  }, [chatLayout, scrollRef]);

  // Same as scrollToBottom, but a no-op while the user has scrolled up to read.
  const maybeScrollToBottom = useCallback(() => {
    if (stickToBottomRef.current) scrollToBottom();
  }, [scrollToBottom]);

  // ── History window + the way back down ──
  // Only the newest page of turns stays mounted (rules in transcript-window.ts);
  // reading up to the top mounts the page before it. `windowStartId` null
  // follows the newest turns; once the reader scrolls up it pins the first
  // mounted row so nothing they're reading shifts as replies arrive below, and
  // returning to the bottom lets go, unmounting the older pages again.
  const [windowStartId, setWindowStartId] = useState<number | null>(null);
  // Mirrors stickToBottomRef for rendering the jump controls.
  const [following, setFollowing] = useState(true);
  // Newest row id the reader had when they scrolled up; anything newer shows
  // the "new chats" pill. Null while following.
  const [seenUpToId, setSeenUpToId] = useState<number | null>(null);
  const [places] = useState(createBookmarks);
  const [reveal, setReveal] = useState(false);
  const readerPlaceRef = useRef<ReaderPlace | null>(null);
  const intent = useRef(0);
  const [pending, setPending] = useState<{ place: ReadingBookmark; intent: number } | null>(null);
  const restored = useMemo(
    () => (pending && items.length ? resolveBookmark(items, pending.place) : null),
    [items, pending],
  );
  const startId = restored?.start ?? windowStartId;
  const windowStart = useMemo(() => windowStartIndex(items, startId), [items, startId]);
  const visibleItems = useMemo(
    () => (windowStart === 0 ? items : items.slice(windowStart)),
    [items, windowStart],
  );
  const firstNewId = useMemo(
    () =>
      seenUpToId === null ? null : (visibleItems.find((it) => it.id > seenUpToId)?.id ?? null),
    [visibleItems, seenUpToId],
  );
  // Latest list + window start for the scroll handlers, which are stable
  // callbacks and don't re-capture render values.
  const windowRef = useRef<{ items: readonly Item[]; start: number }>({ items: [], start: 0 });
  useLayoutEffect(() => {
    windowRef.current = { items, start: windowStart };
  }, [items, windowStart]);
  // The oldest question still waiting on the user, for the "You have a
  // question" pill, and where it sits in the transcript.
  const openAskId = useMemo(() => firstOpenAskId(items), [items]);
  const openAskPromptId = useMemo(() => {
    const ask = items.find((it) => it.id === openAskId);
    return ask?.kind === "ask" ? ask.prompt.id : null;
  }, [items, openAskId]);
  // Where that question is relative to the view: on screen, or above / below
  // it (the agent kept talking after asking, or the reader scrolled away).
  // Null when there is no open question.
  const [askPlace, setAskPlace] = useState<"visible" | "above" | "below" | null>(null);
  // The row that was first before older turns mounted above it, and where it
  // sat on screen, so the layout effect below can hold it in place.
  const pendingLoadRef = useRef<{ anchor: Element; top: number } | null>(null);
  const newMarkerRef = useRef<HTMLDivElement>(null);
  const cancelTeleportRef = useRef<(() => void) | null>(null);

  const seen = useRef<number | null>(null);
  // Keep scroll listeners stable: changing them detaches the transcript host.
  const paging = useRef({ loadOlder, before });
  useLayoutEffect(() => {
    seen.current = seenUpToId;
    paging.current = { loadOlder, before };
  }, [seenUpToId, loadOlder, before]);
  const capture = useCallback(() => {
    const el = scrollRef.current;
    if (!el || stickToBottomRef.current) return null;
    const row = readingRow(el);
    const view = windowRef.current;
    const place = row && bookmark(view.items, view.start, seen.current, row);
    if (place) place.before = paging.current.before;
    return place;
  }, [scrollRef]);
  // Settings and pickers temporarily remove the host without switching sessions.
  const detached = useRef<ReadingBookmark | null>(null);
  const changing = useRef(false);
  const onHostChange = useCallback(
    (attached: boolean) => {
      if (!attached) {
        cancelTeleportRef.current?.();
        if (!changing.current) detached.current = capture();
        return;
      }
      changing.current = false;
      const place = detached.current;
      detached.current = null;
      if (place && !stickToBottomRef.current) setPending({ place, intent: intent.current });
    },
    [capture],
  );
  const switchReading = (from: Conversation | null, to: Conversation | null) => {
    cancelTeleportRef.current?.();
    pendingLoadRef.current = null;
    setReveal(false);
    if (from && items.length && (!scrollRef.current || !isHiddenScroller(scrollRef.current))) {
      const place = detached.current ?? capture();
      if (place || stickToBottomRef.current) places.save(from, place);
    }
    changing.current = true;
    detached.current = null;
    const place = to && places.get(to);
    intent.current++;
    setPending(place ? { place, intent: intent.current } : null);
    stickToBottomRef.current = !place;
    setFollowing(!place);
    setSeenUpToId(null);
    setWindowStartId(null);
  };
  const preserveReading = useCallback(
    (session?: Conversation) => {
      // A picker can supply the destination only in the confirmed snapshot.
      const empty = windowRef.current.items.length === 0;
      const place = empty && session ? places.get(session) : capture();
      if (place) {
        stickToBottomRef.current = false;
        const version = intent.current;
        setPending((saved) => (saved?.intent === version ? saved : { place, intent: version }));
      }
    },
    [capture, places],
  );
  useLayoutEffect(() => {
    if (!pending || !items.length || !scrollRef.current) return;
    // A preview may not yet include the page holding the saved reading position.
    if (
      hydrating &&
      pending.place.before !== undefined &&
      restored?.id !== pending.place.row.id &&
      pending.intent === intent.current
    )
      return;
    setPending(null);
    if (pending.intent !== intent.current || stickToBottomRef.current) return;
    const el = scrollRef.current;
    if (!restored || !restoreReadingRow(el, restored)) {
      stickToBottomRef.current = true;
      scrollToBottom();
      return;
    }
    lastScrollTopRef.current = el.scrollTop;
    readerPlaceRef.current?.remember();
    setWindowStartId(restored.start);
    setSeenUpToId(restored.seen);
    setFollowing(false);
  }, [pending, items, restored, scrollRef, scrollToBottom, hydrating]);

  const revealOlder = useCallback(
    (firstId: number) => {
      const el = scrollRef.current;
      const anchor = el?.firstElementChild;
      if (
        !el ||
        !anchor ||
        stickToBottomRef.current ||
        isHiddenScroller(el) ||
        el.scrollTop > Math.min(400, el.clientHeight / 2)
      )
        return;
      // Measure when the response arrives, not where the reader was at request time.
      pendingLoadRef.current = { anchor, top: anchor.getBoundingClientRect().top };
      setReveal(true);
      setWindowStartId(firstId);
    },
    [scrollRef],
  );

  // Read the reader's position after the pin rules ran: follow or hold the
  // window, track what's new, and mount older turns near the top.
  const syncReaderPosition = useCallback(
    (el: HTMLDivElement): void => {
      const pinned = stickToBottomRef.current;
      setFollowing(pinned);
      if (pinned) {
        setWindowStartId(null);
        setSeenUpToId(null);
        return;
      }
      const { items: all, start } = windowRef.current;
      const newestId = all[all.length - 1]?.id ?? 0;
      setSeenUpToId((prev) => prev ?? newestId);
      setWindowStartId((prev) => prev ?? all[start]?.id ?? null);
      if (el.scrollTop > Math.min(400, el.clientHeight / 2) || pendingLoadRef.current) return;
      const earlier = earlierStartId(all, start);
      if (earlier !== null) revealOlder(earlier);
      else paging.current.loadOlder?.(revealOlder);
    },
    [revealOlder],
  );

  // Track the user's scroll intent by direction, not distance: while a reply
  // streams, every commit re-pins, so any "near the bottom" allowance snapped a
  // small scroll up straight back down. The wheel handler runs before the
  // scroll it causes, so a commit landing in between can't erase the move.
  const onTranscriptScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (isHiddenScroller(el)) return;
    const resized = noteTranscriptViewport(el);
    const moved = el.scrollTop !== lastScrollTopRef.current;
    if (moved && !resized) {
      intent.current++;
      chatLayout.cancel();
    }
    stickToBottomRef.current = pinAfterScroll(
      stickToBottomRef.current,
      lastScrollTopRef.current,
      el,
      resized,
    );
    if (!stickToBottomRef.current && moved && !resized) readerPlaceRef.current?.remember();
    lastScrollTopRef.current = el.scrollTop;
    syncReaderPosition(el);
  }, [syncReaderPosition, chatLayout, scrollRef, noteTranscriptViewport]);
  const onTranscriptWheel = useCallback(
    (e: Pick<WheelEvent, "deltaY" | "deltaX" | "ctrlKey">) => {
      const el = scrollRef.current;
      if (!el) return;
      chatLayout.cancel();
      cancelTeleportRef.current?.();
      stickToBottomRef.current = pinAfterWheel(stickToBottomRef.current, e, el);
      // A chat whose newest page fits on screen can't scroll, so no scroll event
      // will ever ask for older turns: a wheel up is the request.
      if (
        !e.ctrlKey &&
        e.deltaY < -Math.abs(e.deltaX) &&
        el.scrollTop <= 0 &&
        (windowRef.current.start > 0 || paging.current.loadOlder)
      ) {
        stickToBottomRef.current = false;
        syncReaderPosition(el);
      }
    },
    [syncReaderPosition, chatLayout, scrollRef],
  );

  // The reader can reach the top while a preview is still awaiting its first cursor.
  useEffect(() => {
    const el = scrollRef.current;
    if (loadOlder && el && !stickToBottomRef.current && el.scrollTop <= 0 && !isHiddenScroller(el))
      syncReaderPosition(el);
  }, [loadOlder, scrollRef, syncReaderPosition]);

  const firstVisibleId = visibleItems[0]?.id;
  // Older turns just mounted above: put the reader's row back where it was
  // (prepending pushed it down), then dissolve the new rows in.
  useLayoutEffect(() => {
    const pending = pendingLoadRef.current;
    pendingLoadRef.current = null;
    const el = scrollRef.current;
    if (!pending || !el || !pending.anchor.isConnected) return;
    el.scrollTop +=
      (pending.anchor.getBoundingClientRect().top - pending.top) /
      viewportScale(el, el.getBoundingClientRect());
    lastScrollTopRef.current = el.scrollTop;
    dissolveInAbove(el, pending.anchor);
  }, [windowStart, firstVisibleId, scrollRef]);

  // Anything that re-pins the chat to the bottom without a scroll (a session
  // reset, a hydrate, a project switch) also drops the reader's scrolled-up
  // state: a short new chat never scrolls, so no scroll event would.
  //
  // Only a value that is actually off gets set. While a transition is pending
  // on App (the opening history), a no-op set still forces an urgent render,
  // which re-applies queued item updates into a new `items` array and runs
  // this again: an endless loop that blanked the window.
  useLayoutEffect(() => {
    if (!stickToBottomRef.current) return;
    if (reveal) setReveal(false);
    if (!following) setFollowing(true);
    if (seenUpToId !== null) setSeenUpToId(null);
    if (windowStartId !== null) setWindowStartId(null);
  }, [items, following, seenUpToId, windowStartId, reveal]);

  useEffect(() => () => cancelTeleportRef.current?.(), []);
  const jumpTo = useCallback(
    (land: (el: HTMLDivElement) => void) => {
      const el = scrollRef.current;
      if (!el) return;
      intent.current++;
      cancelTeleportRef.current?.();
      const token = intent.current;
      const before = windowRef.current.items;
      cancelTeleportRef.current = teleport(el, () => {
        if (scrollRef.current !== el || token !== intent.current) return;
        const now = windowRef.current.items;
        if (
          stickToBottomRef.current &&
          now.length > before.length &&
          now.slice(before.length).some((it) => it.kind === "user")
        )
          return;
        land(el);
      });
    },
    [scrollRef],
  );
  const jumpToLatest = useCallback(() => {
    jumpTo(() => {
      stickToBottomRef.current = true;
      setFollowing(true);
      setSeenUpToId(null);
      setWindowStartId(null);
      scrollToBottom();
    });
  }, [jumpTo, scrollToBottom]);
  const jumpToNew = useCallback(() => {
    jumpTo((el) => {
      const marker = newMarkerRef.current;
      const { items: all } = windowRef.current;
      setSeenUpToId(all[all.length - 1]?.id ?? null);
      if (!marker) return;
      // Land with the first new row at the top, a little breathing room above.
      el.scrollTop += marker.getBoundingClientRect().top - el.getBoundingClientRect().top - 8;
    });
  }, [jumpTo]);

  // Track the open question's place against the transcript viewport. Observed
  // rather than measured on scroll, so it also catches the agent's later output
  // pushing it up out of view. A band outside the mounted history window (older
  // pages are unmounted) has no element, so it counts as above.
  useEffect(() => {
    const root = scrollRef.current;
    if (!openAskPromptId || !root) {
      setAskPlace(null);
      return;
    }
    const band = root.querySelector(`.ask-band[data-ask-prompt="${CSS.escape(openAskPromptId)}"]`);
    if (!band) {
      setAskPlace("above");
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        const bounds = entry.rootBounds ?? root.getBoundingClientRect();
        setAskPlace(
          entry.isIntersecting
            ? "visible"
            : entry.boundingClientRect.top >= bounds.bottom
              ? "below"
              : "above",
        );
      },
      { root },
    );
    observer.observe(band);
    return () => observer.disconnect();
  }, [openAskPromptId, windowStart, scrollRef]);

  const jumpToRow = useCallback(
    (id: number, selector: string, inset?: number) => {
      jumpTo((el) => {
        const { items: all } = windowRef.current;
        if (!all.some((item) => item.id === id)) return;
        stickToBottomRef.current = false;
        flushSync(() => {
          setFollowing(false);
          setSeenUpToId(all[all.length - 1]?.id ?? null);
          if (!el.querySelector(selector)) {
            setReveal(true);
            setWindowStartId(id);
          }
        });
        const row = el.querySelector(selector);
        if (!row) return;
        const bounds = el.getBoundingClientRect();
        el.scrollTop +=
          (row.getBoundingClientRect().top - bounds.top) / viewportScale(el, bounds) -
          (inset ?? readingInset(el) + 8);
        lastScrollTopRef.current = el.scrollTop;
        readerPlaceRef.current?.remember();
        if (el.clientHeight && el.scrollTop + el.clientHeight >= el.scrollHeight - 2) {
          stickToBottomRef.current = true;
          syncReaderPosition(el);
        }
      });
    },
    [jumpTo, syncReaderPosition],
  );
  const jumpToPrompt = useCallback(
    (id: number) => jumpToRow(id, `[data-prompt-id="${id}"]`),
    [jumpToRow],
  );

  // "You have a new question": dissolve to the open question (or the one asked
  // as `target`, by its prompt id), with a little room above it, mounting its
  // page of history first if it was unloaded.
  const jumpToAsk = useCallback(
    (target?: unknown) => {
      const wanted =
        typeof target === "string"
          ? windowRef.current.items.find((it) => it.kind === "ask" && it.prompt.id === target)
          : undefined;
      const askId = wanted ? wanted.id : openAskId;
      const promptId = typeof target === "string" && wanted ? target : openAskPromptId;
      if (askId === null || promptId === null) return;
      jumpToRow(askId, `.ask-band[data-ask-prompt="${CSS.escape(promptId)}"]`, 56);
    },
    [jumpToRow, openAskId, openAskPromptId],
  );
  return {
    readerPlaceRef,
    onHostChange,
    switchReading,
    preserveReading,
    places,
    restoring: !!pending || reveal,
    jumpToPrompt,
    stickToBottomRef,
    lastScrollTopRef,
    noteTranscriptViewport,
    scrollToBottom,
    maybeScrollToBottom,
    windowStartId,
    setWindowStartId,
    following,
    setFollowing,
    seenUpToId,
    setSeenUpToId,
    windowStart,
    visibleItems,
    firstNewId,
    windowRef,
    openAskId,
    openAskPromptId,
    askPlace,
    setAskPlace,
    pendingLoadRef,
    newMarkerRef,
    cancelTeleportRef,
    syncReaderPosition,
    onTranscriptScroll,
    onTranscriptWheel,
    jumpTo,
    jumpToLatest,
    jumpToNew,
    jumpToAsk,
  };
}
