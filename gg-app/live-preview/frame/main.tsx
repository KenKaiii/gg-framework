// The live preview chat: gg-app's real Deck, working line, Composer and
// transcript rows, in a cross-origin iframe on the previewed page. It talks to
// the preview's own session through the frame server (shims/invoke.ts), and to
// the page only through the postMessage protocol (../protocol.ts).
import "../../src/App.css";
import "../../src/Deck.css";
import "../../src/Studio.css";
import "../../src/Play.css";
import "./live.css";
import {
  StrictMode,
  type DragEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import { Deck, type DeckPanelId } from "../../src/Deck";
import { WorkingLineSlot } from "../../src/WorkingLine";
import { useThreadScroll } from "./useThreadScroll";
import { Composer } from "../../src/Composer";
import type { LiveToolEntry } from "../../src/transcript-item";
import { PromptSendProvider } from "../../src/Markdown";
import { TranscriptRow } from "../../src/TranscriptRow";
import type { Item } from "../../src/transcript-item";
import { useAgentEvents } from "../../src/useAgentEvents";
import type { PlanDecision } from "../../src/PlanDecisionNotice";
import { createLiveTextStore, LiveTextContext } from "../../src/live-text";
import { createEntranceLifetime } from "../../src/transcript-motion";
import { INITIAL_ACTIVITY, reduceTaskActivity, type TaskActivity } from "../../src/task-activity";
import { usePromptEnhance } from "../../src/usePromptEnhance";
import { DotCritter } from "../../src/DotCritter";
import { dotLookFor } from "../../src/CritterMark";
import { ChatOptions } from "./ChatOptions";
import { useFloatingChat } from "./useFloatingChat";
import { StatusGlyph } from "../../src/StatusGlyph";
import { Icon } from "../../src/Icon";
import { formatWorkspaceTitle } from "../../src/workspace-title";
import {
  cancel,
  getState,
  listModels,
  sendPrompt,
  switchModel,
  type AgentState,
  type ModelOption,
  type SidecarEvent,
} from "../../src/agent";
import { attachmentBytes, MAX_ATTACHMENT_BYTES, toWire } from "../../src/attachments";
import { useAttachments } from "../../src/useAttachments";
import type { DraftEnhancement } from "../../src/PromptEnhancement";
import { usePreviewNotes, noteMeta, noteText } from "../../src/preview-notes";
import { chatShortcut, previewUrl, chipName, toDevUrl, type PickedElement } from "../protocol";
import { createParentBridge } from "./bridge";
import { streamEvents } from "./events";
import { LIVE_HEADER } from "./shims/invoke";

interface FrameConfig {
  devUrl: string;
  proxyOrigins: string[];
}

const bridge = createParentBridge();
const UI_KEY = "gg-live-ui";
const DRAFT_KEY = "gg-live-draft";

const readJson = <T,>(storage: Storage, key: string, fallback: T): T => {
  try {
    return (JSON.parse(storage.getItem(key) || "null") as T | null) ?? fallback;
  } catch {
    return fallback;
  }
};

function LiveApp() {
  // ── Session state, as gg-app's App keeps it ──
  const [config, setConfig] = useState<FrameConfig | null>(null);
  const [state, setState] = useState<AgentState | null>(null);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [modelsFailed, setModelsFailed] = useState(false);
  const [panel, setPanel] = useState<DeckPanelId | null>(null);
  const [running, setRunning] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [, setTokens] = useState(0);
  const [, setDoneStatus] = useState<string | null>(null);
  const [, setIsThinking] = useState(false);
  const [, setThinkingStartTs] = useState<number | null>(null);
  const [, setThinkingAccumMs] = useState(0);
  const [, setLiveToolFeed] = useState<LiveToolEntry[]>([]);
  const [contextTokens, setContextTokens] = useState(0);
  const [activity, setActivity] = useState<TaskActivity>(INITIAL_ACTIVITY);
  const stateRef = useRef(state);
  useLayoutEffect(() => {
    stateRef.current = state;
  }, [state]);

  const refreshState = useCallback(() => {
    getState()
      .then(setState)
      .catch(() => {});
  }, []);
  useEffect(() => {
    refreshState();
    listModels()
      .then((m) => (m ? setModels(m) : setModelsFailed(true)))
      .catch(() => setModelsFailed(true));
  }, [refreshState]);

  // ── Session events through gg-app's own useAgentEvents ──
  const [items, setItems] = useState<Item[]>([]);
  const idRef = useRef(0);
  const nextId = useCallback(() => ++idRef.current, []);
  const [liveText] = useState(createLiveTextStore);
  const noopSet = useCallback(() => {}, []) as never;
  const { threadRef, stickToBottomRef, scrollToBottom, onScroll, onWheel } = useThreadScroll();
  const refs = {
    planDoneRef: useRef(new Set<number>()),
    planTotalRef: useRef(0),
    planReviewPathRef: useRef<string | null>(null),
    pendingPlanTotalRef: useRef<number | null>(null),
    pendingPlanDecisionRef: useRef<PlanDecision | null>(null),
    stickToBottomRef,
  };
  const { handleEvent } = useAgentEvents({
    setItems,
    nextId,
    liveText,
    stateRef,
    handleKenEvent: () => false,
    handleAutopilotEvent: () => false,
    handleActivityEvent: (e) => setActivity((a) => reduceTaskActivity(a, e, Date.now())),
    setState,
    setRunning,
    setLiveToolFeed,
    setTokens,
    setContextTokens,
    setDoneStatus,
    setIsThinking,
    setThinkingStartTs,
    setThinkingAccumMs,
    setModels,
    setTasks: noopSet,
    setProjectTasks: noopSet,
    setStatus: noopSet,
    setPlanTotal: noopSet,
    setPlanDone: noopSet,
    setPlanSteps: noopSet,
    setPlanReview: noopSet,
    setQueuedCount: noopSet,
    setQueuedMessages: noopSet,
    setAttachments: noopSet,
    refreshCommandList: noopSet,
    ...refs,
    onRunEnd: () => {
      setCancelling(false);
      refreshState();
    },
  });
  // A message sent mid-run waits in the queue; its bubble says so until the agent takes it.
  const awaitingDrain = useRef(false);
  const markQueued = (queued: boolean) =>
    setItems((prev) => {
      let i = prev.length - 1;
      while (i >= 0 && prev[i].kind !== "user") i--;
      return i < 0 ? prev : prev.map((it, j) => (j === i ? ({ ...it, queued } as Item) : it));
    });
  const onEvent = useRef<(e: SidecarEvent) => void>(() => {});
  useLayoutEffect(() => {
    onEvent.current = (e) => {
      const d = (e.data ?? {}) as Record<string, unknown>;
      handleEvent(e);
      if (e.type === "live_preview_prompt" && d.queued === true) {
        awaitingDrain.current = true;
        markQueued(true);
      } else if (e.type === "run_start") {
        if (awaitingDrain.current) {
          awaitingDrain.current = false;
          markQueued(false);
        }
      } else if (e.type === "queued" && d.count === 0 && awaitingDrain.current) {
        awaitingDrain.current = false;
        markQueued(false);
      }
    };
  });
  useEffect(
    () =>
      streamEvents(
        (e) => onEvent.current(e),
        // Every connection replays the session from the start: rebuild, don't append.
        () => {
          setItems([]);
          awaitingDrain.current = false;
        },
      ),
    [],
  );

  // ── Open/minimised, remembered across page loads ──
  // The page's memory (in the hash) wins: it survives where the frame's storage may not.
  const [open, setOpen] = useState<boolean>(() => {
    const fromPage = /^#open=([01])$/.exec(location.hash)?.[1];
    return fromPage ? fromPage === "1" : readJson(sessionStorage, UI_KEY, { open: true }).open;
  });

  // ── The page: its address, viewport and picked element ──
  const [pageUrl, setPageUrl] = useState("");
  const notes = usePreviewNotes(state?.conversationId ?? state?.sessionPath ?? null, !state);
  const notesRef = useRef(notes);
  useLayoutEffect(() => {
    notesRef.current = notes;
  });
  const { revisit, view } = notes;
  const viewed = useRef<typeof revisit>(null);
  useEffect(() => {
    if (!pageUrl) return;
    const reveal = !!revisit && viewed.current !== revisit;
    viewed.current = revisit;
    bridge.post({ type: "gg-live:marks", ...view(pageUrl, reveal) });
  }, [pageUrl, view, revisit]);
  const [picked, setPicked] = useState<PickedElement | null>(null);
  const [pickMissing, setPickMissing] = useState(false);
  const [picking, setPicking] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const focusInput = () =>
    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  useEffect(() => {
    let origins: readonly string[] = [];
    let current = "";
    const off = bridge.onMessage((msg) => {
      if ("url" in msg && !previewUrl(msg.url, origins)) return;
      if (msg.type === "gg-live:hello" || msg.type === "gg-live:url") current = msg.url;
      switch (msg.type) {
        case "gg-live:hello":
        case "gg-live:viewport": {
          const root = document.documentElement.style;
          root.setProperty("--host-vw", `${msg.viewport.width}px`);
          root.setProperty("--host-vh", `${msg.viewport.height}px`);
          if (msg.type === "gg-live:hello") setPageUrl(msg.url);
          break;
        }
        case "gg-live:url":
          setPageUrl(msg.url);
          break;
        case "gg-live:mark":
          if (msg.url === current) {
            notesRef.current.add(msg.url, msg.element, msg.placement);
            setPicked(null);
          }
          break;
        case "gg-live:checked":
          notesRef.current.check(msg.checks, current);
          break;
        case "gg-live:picked":
          setPicked(msg.element);
          setPickMissing(msg.missing);
          break;
        case "gg-live:picking":
          setPicking(msg.on);
          break;
        case "gg-live:focus":
          // Sent after a new pick: bring the chat up to ask about it.
          setOpen(true);
          focusInput();
          break;
      }
    });
    fetch("/api/config", { headers: { [LIVE_HEADER]: "1" }, credentials: "omit" })
      .then((r) => (r.ok ? (r.json() as Promise<FrameConfig>) : Promise.reject(r.status)))
      .then((c) => {
        setConfig(c);
        origins = c.proxyOrigins;
        bridge.setOrigins(c.proxyOrigins);
        bridge.post({ type: "gg-live:ready" });
      })
      .catch(() => {});
    return off;
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(UI_KEY, JSON.stringify({ open }));
    } catch {
      // The page also remembers whether chat is open.
    }
    bridge.post({ type: "gg-live:open", open });
  }, [open, config]);

  const { rootRef, place, handle, moved } = useFloatingChat(bridge, !!config);
  const fab = useRef<HTMLButtonElement>(null);
  const hide = useCallback(() => {
    setPanel(null);
    bridge.post({ type: "gg-live:hide" });
  }, []);

  // ── Composer state ──
  const [input, setInputRaw] = useState(() => readJson(sessionStorage, DRAFT_KEY, ""));
  const setInput: typeof setInputRaw = (v) =>
    setInputRaw((prev) => {
      const next = typeof v === "function" ? v(prev) : v;
      try {
        sessionStorage.setItem(DRAFT_KEY, JSON.stringify(next));
      } catch {
        /* the draft just won't survive a reload */
      }
      return next;
    });
  const [caret, setCaret] = useState(0);
  const [sendCount, setSendCount] = useState(0);
  const [enhancing, setEnhancing] = useState(false);
  const [enhanceHintVisible, setEnhanceHintVisible] = useState(false);
  const [enhanceAnim, setEnhanceAnim] = useState<{
    oldText: string;
    newText: string | null;
  } | null>(null);
  const [enhancement, setEnhancement] = useState<DraftEnhancement | null>(null);
  const pendingEnhanceRef = useRef(null);
  const composerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastKeystrokeAtRef = useRef(0);
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);
  const { runEnhance, onEnhanceAnimDone } = usePromptEnhance({
    input,
    setInput,
    inputRef,
    enhancing,
    setEnhancing,
    setEnhanceHintVisible,
    setEnhanceAnim,
    pendingEnhanceRef,
    enhancement,
    setEnhancement,
    hydrated: true,
    slashOpen: false,
    mentionOpen: false,
    scheduleDraft: false,
  } as Parameters<typeof usePromptEnhance>[0]);

  const pasted = useAttachments();

  const [sendError, setSendError] = useState<string | null>(null);
  const submit = () => {
    const text = input.trim();
    const files = pasted.attachments;
    if (
      (!text && files.length === 0 && !notes.hasText) ||
      notes.blocked ||
      !config ||
      pasted.attachmentsLoading
    )
      return;
    const wire = files.map(toWire);
    const totalBytes = attachmentBytes(wire);
    if (totalBytes > MAX_ATTACHMENT_BYTES) {
      const mb = (bytes: number): number => Math.ceil(bytes / (1024 * 1024));
      setSendError(
        `Attachments are too big to send (${mb(totalBytes)} MB). The limit is ${mb(MAX_ATTACHMENT_BYTES)} MB per message.`,
      );
      return;
    }
    const element =
      picked && !pickMissing
        ? { selector: picked.selector, html: picked.html, tag: picked.tag, text: picked.text }
        : null;
    const url = toDevUrl(pageUrl || config.devUrl, config.devUrl, config.proxyOrigins);
    setSendError(null);
    const livePreview = notes.draft.length
      ? noteMeta(notes.draft, (u) => toDevUrl(u, config.devUrl, config.proxyOrigins))
      : { url, element };
    notes.sent();
    void sendPrompt(noteText(text, notes.draft), wire, { livePreview }).catch((err: unknown) => {
      notes.restore();
      setSendError(typeof err === "string" ? err : String(err));
      setInput(text);
      pasted.setAttachments((now) => [...files, ...now]);
    });
    setInput("");
    pasted.clearAttachments();
    setEnhancement(null);
    setSendCount((n) => n + 1);
  };
  // A prompt suggested in a reply (Markdown's "send" links) goes out like a typed one.
  const sendFromReply = (text: string): Promise<boolean> => {
    if (!config) return Promise.resolve(false);
    const url = toDevUrl(pageUrl || config.devUrl, config.devUrl, config.proxyOrigins);
    return sendPrompt(text, [], { livePreview: { url, element: null } }).then(
      () => true,
      () => false,
    );
  };
  const requestCancel = () => {
    setCancelling(true);
    void cancel("live_preview").catch(() => setCancelling(false));
  };
  const onSelectModel = (modelId: string) => {
    void switchModel(modelId).then(() => {
      refreshState();
      setPanel(null);
    });
  };
  const togglePicking = () => {
    const next = !picking;
    setPicking(next);
    bridge.post({ type: "gg-live:picking", on: next });
  };
  // Escape leaves pick mode or replaces the old single-element selection.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (chatShortcut(e)) {
        e.preventDefault();
        hide();
        return;
      }
      if (
        e.key !== "Escape" ||
        (e.target instanceof Element && e.target.closest(".lp-options, .lp-options-panel"))
      )
        return;
      if (picking) {
        e.preventDefault();
        e.stopPropagation();
        setPicking(false);
        bridge.post({ type: "gg-live:picking", on: false });
      } else if (picked && panel === null) {
        e.preventDefault();
        e.stopPropagation();
        setPicked(null);
        bridge.post({ type: "gg-live:clear-pick" });
        setPicking(true);
        bridge.post({ type: "gg-live:picking", on: true });
      }
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, [picking, picked, panel, hide]);

  // The title keeps the done mark until the next run starts.
  const [hasFinishedRun, setHasFinishedRun] = useState(false);
  const wasRunning = useRef(false);
  useEffect(() => {
    if (running) {
      wasRunning.current = true;
      setHasFinishedRun(false);
    } else if (wasRunning.current) {
      wasRunning.current = false;
      setHasFinishedRun(true);
    }
  }, [running]);
  const contextWindow = state?.contextWindow ?? 0;
  const context = useMemo(
    () => (contextWindow > 0 ? { tokens: contextTokens, window: contextWindow } : null),
    [contextTokens, contextWindow],
  );

  useLayoutEffect(scrollToBottom, [items, scrollToBottom]);
  const chatView = useMemo(() => ({ visible: true }), []);
  const entrances = useMemo(() => createEntranceLifetime(0), []);
  const row = (it: Item) => (
    <TranscriptRow
      key={it.id}
      item={it}
      view={chatView}
      animateIn
      consumeEntrance={entrances.consume}
      onContentGrow={scrollToBottom}
    />
  );

  // Files dropped anywhere on the chat attach, as in the app; a stray drop must not open the file.
  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");
  const onDragOver = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    pasted.setIsFileDragOver(true);
  };
  const onDragLeave = (e: DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) pasted.setIsFileDragOver(false);
  };
  const onDrop = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    pasted.setIsFileDragOver(false);
    if (open && e.dataTransfer.files.length > 0) void pasted.addFiles(e.dataTransfer.files);
  };

  const noop = () => {};
  const project = state?.ggWorktreeOf ?? state?.cwd;
  const folderName = project?.split(/[\\/]/).filter(Boolean).pop() ?? null;
  const headStatus = running ? "run" : hasFinishedRun ? "ok" : "idle";
  return (
    <div
      className="lp-root"
      ref={rootRef}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {!open && (
        <button
          type="button"
          className="lp-fab"
          ref={fab}
          title="Open GG Coder chat. Drag to move. Alt+Shift+G to hide."
          aria-label={running ? "Open GG Coder chat (working)" : "Open GG Coder chat"}
          {...handle}
          onClick={(e) => {
            if (e.detail && moved.current) return;
            setOpen(true);
            focusInput();
          }}
        >
          {running ? <StatusGlyph status="run" /> : <Icon name="chat-dots" size={22} />}
        </button>
      )}
      <section className="app studio lp-window" aria-label="GG Coder" hidden={!open}>
        <div className="lp-head" {...handle}>
          <div className="head-title" title="Drag to move chat">
            {headStatus !== "idle" && <StatusGlyph status={headStatus} label />}
            {project && <DotCritter critter={dotLookFor(project)} seed={project} size={16} fill />}
            {folderName && (
              <span
                className="sub trunc"
                title={formatWorkspaceTitle(
                  project,
                  state?.gitBranch,
                  "GG Coder",
                  state?.gitDirtyFileCount ?? 0,
                  state?.gitHubIssues ?? null,
                  state?.gitHubPRs ?? null,
                )}
              >
                {folderName}
              </span>
            )}
            {folderName && <Icon name="chevr" size={10} />}
            <span className="trunc">GG Coder</span>
          </div>
          <ChatOptions place={place} hide={hide} />
          <button
            type="button"
            className="ghost"
            aria-label="Minimise GG Coder chat"
            title="Minimise"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (picking) togglePicking();
              setPanel(null);
              setOpen(false);
              requestAnimationFrame(() => fab.current?.focus({ preventScroll: true }));
            }}
          >
            <Icon name="minus" size={16} />
          </button>
        </div>
        {/* Always there, so the window keeps its size from the first message on. */}
        <div
          className="thread"
          ref={threadRef}
          onScroll={onScroll}
          onWheel={onWheel}
          aria-live="polite"
        >
          {open && items.length === 0 && !running && (
            <div className="lp-empty">
              <strong>{picking ? "Pick an element" : "Edit this page"}</strong>
              <span>
                {picking
                  ? "Click on the page or drag to mark a region."
                  : notes.draft.length || picked
                    ? "Add a note below or pick another element."
                    : "Pick an element or describe a change below."}
              </span>
            </div>
          )}
          <PromptSendProvider value={sendFromReply}>
            <LiveTextContext.Provider value={liveText}>{items.map(row)}</LiveTextContext.Provider>
          </PromptSendProvider>
          <WorkingLineSlot
            active={running}
            folded={items.length === 0}
            startedAt={activity.startedAt}
            activity={activity.label}
            updates={activity.updates}
            state={
              cancelling ? "stopping" : activity.label === "Retrying…" ? "retrying" : "working"
            }
            sending={activity.startedAt === null}
          />
        </div>
        <div className="lp-dock">
          {sendError && (
            <p className="lp-note" role="alert">
              {sendError}
            </p>
          )}
          <Deck
            state={state}
            hydrated={state !== null}
            showGit
            panel={panel}
            onPanelChange={setPanel}
            composer={
              <Composer
                workspaceMode="code"
                composerRef={composerRef}
                isFileDragOver={pasted.isFileDragOver}
                scheduleInvalid={false}
                scheduleDraft={false}
                running={running}
                kenRunning={false}
                autopilotReviewing={false}
                cancelling={cancelling}
                previewNotes={notes}
                sendDisabled={
                  notes.blocked ||
                  (!input.trim() && pasted.attachments.length === 0 && !notes.hasText) ||
                  !config ||
                  pasted.attachmentsLoading
                }
                input={input}
                setInput={setInput}
                caret={caret}
                setCaret={setCaret}
                fillScheduleInterval={noop}
                slashOpen={false}
                slashMatches={[]}
                clampedSlashIndex={0}
                pickSlashCommand={noop}
                setSlashIndex={noop}
                mentionOpen={false}
                fileMatches={[]}
                clampedFileIndex={0}
                mention={null}
                setMention={noop}
                pickMentionFile={noop}
                setFileIndex={noop}
                updateMention={noop}
                attachable
                attachments={pasted.attachments}
                attachmentsLoading={pasted.attachmentsLoading}
                removeAttachment={pasted.removeAttachment}
                picked={
                  picked
                    ? {
                        label: chipName(picked) + (pickMissing ? " (not on this page)" : ""),
                        title: picked.selector,
                      }
                    : null
                }
                onRemovePicked={() => {
                  setPicked(null);
                  bridge.post({ type: "gg-live:clear-pick" });
                  focusInput();
                }}
                addFiles={pasted.addFiles}
                fileInputRef={fileInputRef}
                mentionedPaths={[]}
                removeMentionChip={noop}
                sendCount={sendCount}
                enhanceAnim={enhanceAnim}
                onEnhanceAnimDone={onEnhanceAnimDone}
                enhancement={enhancement}
                setEnhancement={setEnhancement}
                enhancing={enhancing}
                enhanceHintVisible={enhanceHintVisible}
                runEnhance={runEnhance}
                kenActive={false}
                shellMode={false}
                shellMenu={null}
                kenInputParts={null}
                attachInput={(el) => {
                  inputRef.current = el;
                }}
                displayPlaceholder="What should I change?"
                lastKeystrokeAtRef={lastKeystrokeAtRef}
                historyIndex={historyIndex}
                setHistoryIndex={setHistoryIndex}
                navigateHistory={() => false}
                submit={submit}
                requestCancel={requestCancel}
                leadAction={
                  <button
                    type="button"
                    className="key pick-toggle"
                    data-primary={picking || undefined}
                    aria-pressed={picking}
                    aria-label={picking ? "Stop picking" : "Pick an element on the page"}
                    title={
                      picking
                        ? "Click or drag a region. Arrows move, Shift+arrows select, Enter marks. Esc stops."
                        : "Pick an element"
                    }
                    // Keep focus in the text box, so Esc never leaves a focus ring on this button.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={togglePicking}
                  >
                    <Icon name="cursor" size={15} />
                    <span>{picking ? "Stop picking" : "Pick element"}</span>
                  </button>
                }
              />
            }
            menu={null}
            running={running}
            context={context}
            models={models}
            modelsFailed={modelsFailed}
            onSelectModel={onSelectModel}
            second={null}
            tasks={[]}
            schedules={[]}
            onStopSchedule={noop}
            tools={{}}
          />
        </div>
      </section>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LiveApp />
  </StrictMode>,
);
