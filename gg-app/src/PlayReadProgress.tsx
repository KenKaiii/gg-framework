import { useEffect, useRef, useState } from "react";
import type { PlayChannelState } from "./agent";
import { folderName } from "./PlaySidebar";
import { doneBar, projectBar, readBar, type BarRun } from "./read-bar";
import { SolarIcon } from "./SolarIcon";
import { studioMotionAllowed, subscribeTick } from "./studio-ticker";

/** Cells across the 420px column at the bar's 11.6px mono (0.6em a cell). */
const BAR_CELLS = 60;
const ROW_CELLS = 12;

function Runs({ runs }: { readonly runs: readonly BarRun[] }): React.ReactElement {
  return (
    <>
      {runs.map((r, i) => (
        <span key={i} data-kind={r.kind}>
          {r.text}
        </span>
      ))}
    </>
  );
}

/**
 * A channel reading its projects: one ASCII bar filling in the captain's tint
 * as each is read (eased, with a ▓▒░ wake and a glint combing the rest), then
 * a row per project with its own bar, solid once read.
 */
export function PlayReadProgress({
  channel,
  done: finished = false,
}: {
  readonly channel: Pick<PlayChannelState, "folders" | "reading" | "lead">;
  /** Every project is read: the bar flashes once end to end and the heading says so. */
  readonly done?: boolean;
}): React.ReactElement {
  const total = channel.folders.length;
  const done = channel.folders.filter((p) => !channel.reading.includes(p)).length;
  const target = total > 0 ? done / total : 0;
  const moving = studioMotionAllowed();
  const targetRef = useRef(target);
  const finishedRef = useRef(finished);
  const [frame, setFrame] = useState({ t: 0, p: 0, doneAt: -1 });

  useEffect(() => {
    targetRef.current = target;
    finishedRef.current = finished;
  }, [target, finished]);

  useEffect(() => {
    let start = -1;
    return subscribeTick((now) => {
      if (start < 0) start = now;
      const t = now - start;
      // The fill eases toward what's been read, never jumping a whole project at once.
      setFrame((f) => {
        const p = f.p + (targetRef.current - f.p) * 0.22;
        // The flash waits for the fill to land.
        const doneAt = f.doneAt < 0 && finishedRef.current && p > 0.985 ? t : f.doneAt;
        return { t, p, doneAt };
      });
    });
  }, []);

  const p = moving ? frame.p : target;
  const t = moving ? frame.t : 0;
  const bar =
    finished && (!moving || frame.doneAt >= 0)
      ? doneBar(BAR_CELLS, moving ? t - frame.doneAt : 9)
      : readBar(p, BAR_CELLS, t, moving);
  const reading = channel.reading.length;
  return (
    <div
      className="play-read"
      data-done={finished || undefined}
      style={{ "--read-ink": `var(--play-${channel.lead.critter.tint})` } as React.CSSProperties}
    >
      <div className="play-read-head">
        <p role="status">
          {finished ? (
            <>
              <SolarIcon name="check" />
              {`All ${total} ${total === 1 ? "project" : "projects"} read`}
            </>
          ) : (
            `Reading ${reading} ${reading === 1 ? "project" : "projects"}…`
          )}
        </p>
        <span className="play-read-n" aria-hidden="true">
          {done}/{total}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Projects read"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-valuetext={`${done} of ${total} read`}
      >
        <pre className="play-read-bar" aria-hidden="true">
          <Runs runs={bar} />
        </pre>
      </div>
      <ul className="play-read-list" aria-label="Projects being read">
        {channel.folders.map((path, i) => {
          const read = !channel.reading.includes(path);
          return (
            <li key={path} data-read={read || undefined}>
              <span className="trunc" title={path}>
                {folderName(path)}
              </span>
              <pre className="play-read-mini" aria-hidden="true">
                <Runs runs={projectBar(read, ROW_CELLS, t, i * 0.37, moving)} />
              </pre>
              <span className="play-read-state">{read ? "read" : "reading"}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
