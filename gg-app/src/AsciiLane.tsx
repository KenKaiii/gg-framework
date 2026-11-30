import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { asciiStyle } from "./ascii-metrics";
import { BEAM_FRAMES, beamFrame, groundText, risingGround } from "./ascii-ground";
import { CritterMark } from "./CritterMark";
import { pickCritter, hashKey } from "./critter-sprites";
import { collectFloorAgents, isOut, type CritterGroup, type FloorAgent } from "./floor-agents";
import { prefersReducedMotion } from "./transcript-motion";

/** One frame of the lane's ASCII animations (the beam, the ground rising). */
export const LANE_FRAME_MS = 45;
/** How long the ground takes to rise before the first critter beams in. */
const RISE_FRAMES = 16;
/** Critters arriving together beam in one after another. */
const STAGGER_FRAMES = 13;
/** The beam frame at which the critter appears inside it. */
const APPEAR_AT = 6;
/** Character width of the ground, in px. */
const GROUND_CW = 4;
/** Critter size: grows with the lane, from a narrow tile to a wide window. */
const MIN_SIZE = 18;
const MAX_SIZE = 28;
/** Cells in the hidden probe the ground's real cell width is measured from. */
const PROBE = 20;

/** Pure: the critters' size for a lane this many px wide. */
export function laneSize(width: number): number {
  return Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(width / 48)));
}

type Phase = "in" | "on" | "out";

export interface LaneWalker {
  readonly key: string;
  readonly critter: string;
  readonly agent: FloorAgent;
  readonly phase: Phase;
  /** Frames into its beam (in or out). */
  readonly frame: number;
  /** Its track: start and end as fractions of the lane, lap seconds, offset. */
  readonly track: readonly [number, number, number, number];
}

/** Pure: a stable track for a walker, picked from its key. */
export function trackFor(key: string): readonly [number, number, number, number] {
  const h = hashKey(key);
  const x0 = ((h % 1000) / 1000) * 0.5;
  const x1 = Math.min(1, x0 + 0.35 + (((h >>> 10) % 1000) / 1000) * 0.3);
  const lap = 9 + ((h >>> 20) % 7);
  const offset = -((h >>> 4) % 9);
  return [x0, x1, lap, offset];
}

/**
 * Pure: the lane's walkers after the agents changed. Newcomers that are out
 * beam in (staggered), finished ones beam out, and anyone already leaving
 * keeps going. Critters stay distinct while there are enough of them.
 */
export function syncWalkers(
  walkers: readonly LaneWalker[],
  agents: readonly FloorAgent[],
  instant: boolean,
): LaneWalker[] {
  const byKey = new Map(agents.map((a) => [a.key, a]));
  const next: LaneWalker[] = [];
  const taken = new Set<string>();
  for (const w of walkers) {
    const agent = byKey.get(w.key);
    if (!agent && w.phase !== "out") continue;
    const out = agent ? isOut(agent) : false;
    const phase: Phase = !out ? "out" : w.phase === "out" ? "in" : w.phase;
    if (phase === "out" && instant) continue;
    next.push({
      ...w,
      agent: agent ?? w.agent,
      phase,
      frame: phase !== w.phase ? 0 : w.frame,
    });
    taken.add(w.critter);
  }
  let arriving = 0;
  for (const agent of agents) {
    if (!isOut(agent) || next.some((w) => w.key === agent.key)) continue;
    const critter = agent.critterId ?? pickCritter(agent.agentName, agent.key, taken).id;
    taken.add(critter);
    next.push({
      key: agent.key,
      critter,
      agent,
      phase: instant ? "on" : "in",
      frame: instant ? 0 : 0 - arriving * STAGGER_FRAMES,
      track: trackFor(agent.key),
    });
    arriving++;
  }
  return next;
}

/** Pure: one animation frame on. Walkers that have beamed out are dropped. */
export function stepWalkers(walkers: readonly LaneWalker[]): LaneWalker[] {
  return walkers.flatMap((w): LaneWalker[] => {
    if (w.phase === "on") return [w];
    const frame = w.frame + 1;
    if (frame > BEAM_FRAMES) return w.phase === "in" ? [{ ...w, phase: "on", frame: 0 }] : [];
    return [{ ...w, frame }];
  });
}

function Tag({ agent, side }: { readonly agent: FloorAgent; readonly side: "l" | "r" }) {
  return (
    <span className="tag" data-side={side}>
      <b>{agent.label}</b>
      {agent.tokens && <span className="tok">{agent.tokens}</span>}
      {agent.activity && <span className="doing">{agent.activity}</span>}
    </span>
  );
}

/**
 * Sub-agents as critters on a lane of ASCII ground above the message box. The
 * lane opens and its ground rises, each critter beams in and paces its track
 * (point at one for its tag), and finished ones crumble out; the lane closes
 * after the last one. Decorative: the chat's critter line and the activity
 * bar carry the same news for assistive tech.
 */
export function AsciiLane({
  groups,
}: {
  readonly groups: readonly CritterGroup[];
}): React.ReactElement {
  const agents = useMemo(() => collectFloorAgents(groups), [groups]);
  const instant = prefersReducedMotion();
  const [walkers, setWalkers] = useState<LaneWalker[]>(() => syncWalkers([], agents, true));
  const [rise, setRise] = useState(RISE_FRAMES + 8);
  const [cols, setCols] = useState(0);
  const [size, setSize] = useState(MIN_SIZE);
  const trackRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLPreElement>(null);
  const open = walkers.length > 0;
  const wasOpen = useRef(open);

  useEffect(() => {
    setWalkers((current) => syncWalkers(current, agents, instant));
  }, [agents, instant]);

  // The ground rises out of nothing each time the lane opens.
  useEffect(() => {
    if (open && !wasOpen.current && !instant) setRise(0);
    wasOpen.current = open;
  }, [open, instant]);

  // One clock for the beams and the rising ground, only while something moves.
  const moving = rise < RISE_FRAMES + 8 || walkers.some((w) => w.phase !== "on");
  useEffect(() => {
    if (!moving) return;
    const id = window.setInterval(() => {
      setRise((r) => Math.min(RISE_FRAMES + 8, r + 1));
      setWalkers((current) => stepWalkers(current));
    }, LANE_FRAME_MS);
    return () => window.clearInterval(id);
  }, [moving]);

  // The ground spans the lane, so it's drawn once the lane has a width. The
  // cell is measured off a probe in the same box, so the window's zoom (or a
  // late font) can't leave the ground covering only part of the lane.
  useLayoutEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    let alive = true;
    const measure = (): void => {
      if (!alive) return;
      const lane = el.getBoundingClientRect().width;
      const probe = probeRef.current?.getBoundingClientRect().width ?? 0;
      const cell = probe > 0 ? probe / PROBE : GROUND_CW;
      setCols(Math.max(0, Math.floor(lane / cell)));
      setSize(laneSize(el.clientWidth));
    };
    measure();
    void document.fonts?.ready.then(measure);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      alive = false;
      ro.disconnect();
    };
  }, []);

  const ground = groundText(cols);
  return (
    <div
      className={`lane${open ? "" : " closed"}`}
      aria-hidden="true"
      style={{ "--lane-size": `${size}px` } as React.CSSProperties}
    >
      <div className="lane-inner">
        <pre ref={probeRef} className="ascii cw-probe" style={asciiStyle(GROUND_CW)}>
          {"█".repeat(PROBE)}
        </pre>
        <div className="track" ref={trackRef}>
          {walkers.map((w) => {
            const [x0, x1, lap, offset] = w.track;
            const shown =
              w.phase === "on" || (w.phase === "in" ? w.frame >= APPEAR_AT : w.frame < APPEAR_AT);
            const beaming = w.phase !== "on" && w.frame >= 0;
            return (
              <span
                key={w.key}
                className={`walker${shown ? "" : " away"}`}
                data-phase={w.phase}
                style={
                  {
                    "--x0": x0,
                    "--x1": x1,
                    "--d": `${lap}s`,
                    "--o": `${offset}s`,
                    "--w": `${size}px`,
                  } as React.CSSProperties
                }
              >
                <Tag agent={w.agent} side={(x0 + x1) / 2 > 0.5 ? "r" : "l"} />
                <CritterMark
                  critter={w.critter}
                  size={size}
                  walking={w.phase === "on"}
                  align="bottom"
                />
                {beaming && (
                  <pre className="ascii beam" style={asciiStyle(3)}>
                    {beamFrame(w.phase === "in" ? w.frame : BEAM_FRAMES - w.frame)}
                  </pre>
                )}
              </span>
            );
          })}
        </div>
        <pre className="ascii ground" style={asciiStyle(GROUND_CW)}>
          {rise >= RISE_FRAMES + 8 ? ground : risingGround(ground, rise)}
        </pre>
      </div>
    </div>
  );
}
