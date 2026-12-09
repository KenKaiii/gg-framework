import { useCallback, useEffect, useRef, useState } from "react";
import {
  sendAgentStreamInput,
  subscribe,
  watchAgentStream,
  type AgentStreamFrame,
  type AgentStreamInput,
  type AgentStreamOwner,
} from "./agent";
import { PaneHead, type HeadTarget } from "./AppPreview";
import { SolarIcon } from "./SolarIcon";
import { toast } from "./toast";
import "./AppPreview.css";

type Frame = Extract<AgentStreamFrame, { type: "frame" }>;

// Pointer moves are many; the page needs only a few a second to follow a drag.
const MOVE_EVERY_MS = 40;

/** Live frames of the agent's browser or device while mounted, and Take over / Give back. */
export function useAgentStream(enabled: boolean): {
  frame: Frame | null;
  idle: boolean;
  owner: AgentStreamOwner;
  send: (input: AgentStreamInput) => Promise<void>;
} {
  const [frame, setFrame] = useState<Frame | null>(null);
  const [idle, setIdle] = useState(false);
  const [owner, setOwner] = useState<AgentStreamOwner>("agent");
  const ownerRef = useRef<AgentStreamOwner>("agent");
  useEffect(() => {
    ownerRef.current = owner;
  }, [owner]);

  useEffect(() => {
    if (!enabled) return;
    const off = subscribe((e) => {
      if (e.type !== "agent_stream") return;
      const f = e.data as AgentStreamFrame;
      if (f.type === "frame") {
        setFrame(f);
        setIdle(false);
        setOwner(f.owner);
      } else if (f.type === "owner") setOwner(f.owner);
      else setIdle(true);
    });
    void watchAgentStream(true).catch(() => {});
    return () => {
      off();
      // Nobody can drive what nobody sees: closing the pane hands control back.
      if (ownerRef.current === "human") void sendAgentStreamInput({ type: "give" }).catch(() => {});
      void watchAgentStream(false).catch(() => {});
    };
  }, [enabled]);

  const send = useCallback(async (input: AgentStreamInput) => {
    try {
      const r = await sendAgentStreamInput(input);
      setOwner(r.owner);
    } catch (e) {
      if (input.type === "take" || input.type === "give") toast(String(e), "error");
    }
  }, []);
  return { frame, idle, owner, send };
}

/** Frame pixels under a pointer event on the shown picture. */
export function framePoint(
  rect: { left: number; top: number; width: number; height: number },
  frame: { width: number; height: number },
  clientX: number,
  clientY: number,
): { x: number; y: number } | null {
  if (!rect.width || !rect.height || !frame.width || !frame.height) return null;
  // The picture is contained: work out where it sits inside its box.
  const scale = Math.min(rect.width / frame.width, rect.height / frame.height);
  const w = frame.width * scale;
  const h = frame.height * scale;
  const left = rect.left + (rect.width - w) / 2;
  const top = rect.top + (rect.height - h) / 2;
  const x = (clientX - left) / scale;
  const y = (clientY - top) / scale;
  if (x < 0 || y < 0 || x > frame.width || y > frame.height) return null;
  return { x: Math.round(x), y: Math.round(y) };
}

const BUTTON: Record<number, "left" | "middle" | "right"> = { 0: "left", 1: "middle", 2: "right" };

/** Switches the preview slot between the user's app and the agent's browser. */
export function PaneSwitch({
  agent,
  onChange,
}: {
  agent: boolean;
  onChange: (agent: boolean) => void;
}): React.ReactElement {
  return (
    <span className="seg pane-switch" role="group" aria-label="Show">
      <button
        type="button"
        className="key key-sm"
        aria-pressed={!agent}
        title="Your app"
        onClick={() => onChange(false)}
      >
        App
      </button>
      <button
        type="button"
        className="key key-sm"
        aria-pressed={agent}
        title="What GG's browser or device shows"
        onClick={() => onChange(true)}
      >
        GG's view
      </button>
    </span>
  );
}

/**
 * The agent's browser or device, live, in the preview slot. Watching starts
 * the stream; Take over hands the page to the user (GG waits), Give back
 * returns it.
 */
export function AgentBrowserPane({
  toolsHost = null,
  lead,
  open,
}: {
  /** The window's title row when it runs across the window: the head goes there. */
  toolsHost?: HTMLElement | null;
  lead: React.ReactNode;
  open: boolean;
}): React.ReactElement {
  const { frame, idle, owner, send } = useAgentStream(open);
  const stageRef = useRef<HTMLImageElement>(null);
  const lastMove = useRef(0);
  const human = owner === "human";
  const headTarget: HeadTarget = toolsHost ? (open ? toolsHost : null) : "inline";

  const point = (e: React.MouseEvent): { x: number; y: number } | null => {
    const el = stageRef.current;
    if (!el || !frame) return null;
    return framePoint(el.getBoundingClientRect(), frame, e.clientX, e.clientY);
  };
  const mouse = (action: "move" | "down" | "up", e: React.MouseEvent): void => {
    if (!human) return;
    if (action === "move") {
      const now = performance.now();
      if (now - lastMove.current < MOVE_EVERY_MS) return;
      lastMove.current = now;
    }
    const p = point(e);
    if (!p) return;
    if (action === "down") stageRef.current?.focus();
    void send({
      type: "mouse",
      action,
      ...p,
      ...(action === "move"
        ? {}
        : { button: BUTTON[e.button] ?? "left", clickCount: e.detail || 1 }),
    });
  };

  const where = frame
    ? frame.source === "browser"
      ? frame.title || frame.url || "GG's browser"
      : "GG's device"
    : null;
  return (
    <section className="pv agent-pane" id="app-preview" aria-label="GG's view">
      <PaneHead target={headTarget} lead={lead} label="GG's view">
        {frame && (
          <button
            type="button"
            className={`key key-sm${human ? " agent-pane-give" : ""}`}
            aria-pressed={human}
            onClick={() => void send({ type: human ? "give" : "take" })}
          >
            <SolarIcon name="cursor" />
            {human ? "Give back" : "Take over"}
          </button>
        )}
      </PaneHead>
      {frame ? (
        <div className="pv-stage agent-pane-stage" data-human={human || undefined}>
          <img
            ref={stageRef}
            className="agent-pane-frame"
            src={`data:image/jpeg;base64,${frame.data}`}
            alt={where ?? "GG's view"}
            draggable={false}
            tabIndex={human ? 0 : -1}
            aria-describedby="agent-pane-status"
            onMouseDown={(e) => mouse("down", e)}
            onMouseUp={(e) => mouse("up", e)}
            onMouseMove={(e) => mouse("move", e)}
            onContextMenu={(e) => human && e.preventDefault()}
            onWheel={(e) => {
              const p = human ? point(e) : null;
              if (p)
                void send({
                  type: "mouse",
                  action: "wheel",
                  ...p,
                  deltaX: e.deltaX,
                  deltaY: e.deltaY,
                });
            }}
            onKeyDown={(e) => {
              if (!human || e.metaKey) return;
              e.preventDefault();
              void send({
                type: "key",
                action: "down",
                key: e.key,
                code: e.code,
                ...(e.key.length === 1 ? { text: e.key } : {}),
              });
            }}
            onKeyUp={(e) => {
              if (!human || e.metaKey) return;
              e.preventDefault();
              void send({ type: "key", action: "up", key: e.key, code: e.code });
            }}
          />
        </div>
      ) : (
        <div className="pv-stage pv-blank" role="region" aria-label="GG's view">
          <div className="pv-empty">
            <p className="pv-note">
              {idle
                ? "GG's browser isn't open. It shows here while GG tests a page or a phone app."
                : "Connecting to GG's browser…"}
            </p>
          </div>
        </div>
      )}
      <p id="agent-pane-status" className="agent-pane-status" role="status">
        {frame
          ? human
            ? "You're in control. GG waits until you give it back."
            : `GG is using ${where}.`
          : ""}
      </p>
    </section>
  );
}
