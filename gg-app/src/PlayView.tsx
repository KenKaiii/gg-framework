import { useCallback, useEffect, useState } from "react";
import { Pill } from "./settings-ui";
import { Icon } from "./Icon";
import { getPlayState, type PlayChannelState, type PlayCoderState, type PlayState } from "./agent";
import { DotCritter, moodFor } from "./DotCritter";
import { coderCritter } from "./play-faces";
import { folderName, type PlayPlace } from "./PlaySidebar";
import { HomeView } from "./HomeView";
import { PlayReadProgress } from "./PlayReadProgress";

/** Which Play thread a window's session is: a channel's captain, one of its coders, or neither. */
export type PlayThread =
  | { kind: "channel"; channel: PlayChannelState }
  | {
      kind: "coder";
      channel: PlayChannelState;
      project: string;
      sessionPath: string | null;
      /** Its live job, or null once the job has ended. */
      coder: PlayCoderState | null;
    }
  | null;

/** What a session says about itself: its channel, and its coder's project (null: the captain). */
export type PlayAt = { channelId: string; project: string | null } | null | undefined;

function samePath(a: string, b: string): boolean {
  const norm = (p: string): string => p.replace(/[\\/]+$/, "").replace(/\\/g, "/");
  return norm(a) === norm(b);
}

export function playThreadOf(
  state: PlayState | null,
  cwd: string | null | undefined,
  sessionPath: string | null | undefined,
  playAt?: PlayAt,
): PlayThread {
  if (!state || !cwd) return null;
  const channel = state.channels.find((c) => samePath(cwd, c.dir));
  if (channel) return { kind: "channel", channel };
  const liveIn = (c: PlayChannelState): PlayCoderState | null =>
    (sessionPath && c.coders.find((k) => k.sessionPath && samePath(k.sessionPath, sessionPath))) ||
    null;
  // A coder session says which channel and project it belongs to, live job or not.
  if (playAt?.project) {
    const c = state.channels.find((x) => x.id === playAt.channelId);
    if (!c) return null;
    return {
      kind: "coder",
      channel: c,
      project: playAt.project,
      sessionPath: sessionPath ?? null,
      coder: liveIn(c),
    };
  }
  if (!sessionPath) return null;
  for (const c of state.channels) {
    const coder = liveIn(c);
    if (coder) return { kind: "coder", channel: c, project: coder.project, sessionPath, coder };
  }
  return null;
}

/**
 * The window's Play thread. While a switch has cleared the session state (`session` null),
 * it's the thread being opened, so its cached rows keep their layout instead of flashing.
 */
export function currentPlayThread(
  state: PlayState | null,
  session: { cwd: string; sessionPath?: string | null; playAt?: PlayAt } | null,
  opening: { cwd: string; sessionPath: string | null; playAt?: PlayAt } | null,
): PlayThread {
  const at = session ?? opening;
  return playThreadOf(state, at?.cwd, at?.sessionPath, at?.playAt);
}

export function playPlaceOf(thread: PlayThread): PlayPlace {
  if (!thread) return null;
  if (thread.kind === "channel") return { kind: "channel", id: thread.channel.id };
  return {
    kind: "coder",
    channelId: thread.channel.id,
    project: thread.project,
    sessionPath: thread.sessionPath,
  };
}

/** Play's channels and requests: loaded once, then kept current by `play_state` events. */
export function usePlayState(enabled: boolean): {
  state: PlayState | null;
  /** Why the last load failed, so the sidebar can say so instead of loading forever. */
  error: string | null;
  setState: (state: PlayState) => void;
  refresh: () => void;
} {
  const [state, setLoaded] = useState<PlayState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const setState = useCallback((next: PlayState) => {
    setLoaded(next);
    setError(null);
  }, []);
  const refresh = useCallback(() => {
    setError(null);
    void getPlayState()
      .then(setState)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [setState]);
  useEffect(() => {
    if (enabled) refresh();
  }, [enabled, refresh]);
  return { state, error, setState, refresh };
}

/** The tab title: a channel's name with its captain's face; a coder's project. */
export function PlayTabTitle({
  thread,
  channels,
}: {
  readonly thread: PlayThread;
  /** Every channel, so a coder wears the face it has in the sidebar. */
  readonly channels?: readonly PlayChannelState[];
}): React.ReactElement {
  if (!thread) return <span className="trunc">Play</span>;
  if (thread.kind === "channel") {
    return (
      <span className="play-tab">
        <DotCritter critter={thread.channel.lead.critter} size={20} mood="idle" />
        <span className="trunc">#{thread.channel.name}</span>
      </span>
    );
  }
  return (
    <span className="play-tab">
      <DotCritter
        critter={coderCritter(channels, thread.channel, thread.project)}
        seed={thread.project}
        size={20}
        mood={moodFor(thread.coder?.status ?? "idle")}
      />
      <span className="trunc">{folderName(thread.project)}</span>
      <span className="play-tab-role trunc">Coder in #{thread.channel.name}</span>
    </span>
  );
}

/** Play before a thread is open: opening one, why it couldn't, or no channels yet. */
export function PlayView({
  error,
  onRetry,
  onNewChannel,
}: {
  readonly error: string | null;
  readonly onRetry: () => void;
  /** Set when there are no channels: the page offers to start one. */
  readonly onNewChannel?: () => void;
}): React.ReactElement {
  return (
    <HomeView heading="Play" greeting={!error && onNewChannel ? "play" : undefined}>
      {error ? (
        <>
          <p role="alert">Couldn't open Play: {error}</p>
          <Pill onClick={onRetry}>Try again</Pill>
        </>
      ) : onNewChannel ? (
        <>
          <p>
            No channels yet. Each channel gets a captain that sends work to a coder per project.
          </p>
          <Pill primary onClick={onNewChannel}>
            <Icon name="plus" size={18} />
            New channel
          </Pill>
        </>
      ) : (
        <p role="status">Opening Play…</p>
      )}
    </HomeView>
  );
}

/** Sparks thrown off the captain when its channel is ready: ASCII grains flying out and fading. */
const SPARKS = "+*·✦×•+*✦·";
function SparkBurst(): React.ReactElement {
  const [sparks] = useState(() =>
    Array.from({ length: 22 }, (_, i) => {
      const ring = i % 2;
      const angle = (i / 22) * Math.PI * 2 + Math.random() * 0.5;
      const dist = (ring ? 92 : 64) + Math.random() * 26;
      return {
        ch: SPARKS[i % SPARKS.length] ?? "+",
        x: Math.round(Math.cos(angle) * dist),
        y: Math.round(Math.sin(angle) * dist * 0.8),
        delay: ring * 120 + Math.round(Math.random() * 90),
      };
    }),
  );
  return (
    <span className="play-burst" aria-hidden="true">
      {sparks.map((k, i) => (
        <i
          key={i}
          style={
            { "--x": `${k.x}px`, "--y": `${k.y}px`, "--d": `${k.delay}ms` } as React.CSSProperties
          }
        >
          {k.ch}
        </i>
      ))}
    </span>
  );
}

export function PlayChannelEmpty({
  channel,
  onAddProjects,
  done = false,
  onOpen,
}: {
  readonly channel: PlayChannelState;
  readonly onAddProjects: () => void;
  /** Every project is read: the finished moment, before the channel opens. */
  readonly done?: boolean;
  readonly onOpen?: () => void;
}): React.ReactElement {
  if (!channel.folders.length) {
    return (
      <div className="play-page">
        <HomeView heading={`#${channel.name}`} greeting="play">
          <p>
            <b>{channel.lead.name}</b>, captain of #{channel.name}
          </p>
          <p>Add the projects this channel works in. Each one gets a coder.</p>
          <Pill primary onClick={onAddProjects}>
            <Icon name="add" />
            Add projects
          </Pill>
        </HomeView>
      </div>
    );
  }
  const tint = { "--spark-ink": `var(--play-${channel.lead.critter.tint})` } as React.CSSProperties;
  return (
    <div className="play-page">
      <div className="play-view" data-done={done || undefined} style={tint}>
        <span className="play-view-face">
          <DotCritter critter={channel.lead.critter} size={40} mood={done ? "idle" : "working"} />
          {done && <SparkBurst />}
        </span>
        <div className="play-view-msg">
          <p>
            {done ? (
              <>
                <b>{channel.lead.name}</b> is ready for #{channel.name}
              </>
            ) : (
              <>
                <b>{channel.lead.name}</b>, captain of #{channel.name}
              </>
            )}
          </p>
          <PlayReadProgress channel={channel} done={done} />
          {done && onOpen && (
            <button type="button" className="key primary play-view-open" onClick={onOpen}>
              Open #{channel.name}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
