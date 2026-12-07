import { useEffect, useId, useRef, useState } from "react";
import { useAnimatedHeight } from "./animated-height";
import { prefersReducedMotion } from "./transcript-motion";
import {
  addPlayFolder,
  createPlayChannel,
  updatePlayChannel,
  type PlayChannel,
  type PlayWatch,
} from "./agent";
import { allWatch, projectWatchOf } from "./play-watch";
import { PlayWatchToggles } from "./PlayWatchToggles";
import { Modal } from "./Modal";
import { ModalDismissButton } from "./modal-embed";
import { SolarIcon } from "./SolarIcon";
import { CHANNEL_PROJECTS_MAX, folderName } from "./PlayDialogs";
import { FormActions, Pill, SetNote } from "./settings-ui";

/** play-channels.ts's rule: one word of letters and digits joined by single dashes. */
export const CHANNEL_NAME_MAX = 10;
const NAME_RULE = /^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/;

export function validChannelName(name: string): boolean {
  return name.length <= CHANNEL_NAME_MAX && NAME_RULE.test(name);
}

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));
// A new channel watches both, unless every project turns one off.
const BOTH: PlayWatch = { ci: true, pr: true };

/** The New channel dialog: a name and its projects, in one go. The channel gets its own captain. */
export function PlayChannelNew({
  onPickProjects,
  onCancel,
  onCreated,
}: {
  /** Opens the folder picker; resolves to the folders picked (none if cancelled). */
  readonly onPickProjects: () => Promise<string[]>;
  readonly onCancel: () => void;
  /** `skipped` lists projects the new channel couldn't take, with why. */
  readonly onCreated: (channel: PlayChannel, skipped: string[]) => void;
}): React.ReactElement {
  const id = useId();
  const [name, setName] = useState("");
  const [folders, setFolders] = useState<string[]>([]);
  // Each project's watchers, once one is turned off; the rest watch both.
  const [watches, setWatches] = useState<Readonly<Record<string, PlayWatch>>>({});
  // Rows sliding in (added to a list already showing) and sliding out (removed, until their exit ends).
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const itemsRef = useRef<HTMLUListElement>(null);
  const empty = folders.length === 0;
  // The box eases between the empty prompt and the list.
  const captureBox = useAnimatedHeight(boxRef, empty);
  const kept = folders.filter((p) => !leaving.has(p));
  const trimmed = name.trim();
  const valid = validChannelName(trimmed);
  const canCreate = valid && kept.length > 0 && !busy;
  const draft = { folders: kept, watch: BOTH, projectWatch: watches };
  const setWatch = (paths: readonly string[], watch: Partial<PlayWatch>): void =>
    setWatches((prev) => {
      const next = { ...prev };
      for (const p of paths) next[p] = { ...(prev[p] ?? BOTH), ...watch };
      return next;
    });
  const scrollTo = useRef(false);
  const live = useRef(folders);

  useEffect(() => {
    live.current = folders;
    if (!scrollTo.current) return;
    scrollTo.current = false;
    const list = itemsRef.current;
    if (typeof list?.scrollTo === "function")
      list.scrollTo({
        top: list.scrollHeight,
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
  }, [folders]);

  const pick = (): void => {
    setError(null);
    void onPickProjects()
      .then((picked) => {
        const added = picked.filter((p) => !folders.includes(p) || leaving.has(p));
        if (added.length === 0) return;
        if (empty) captureBox();
        else setFresh((prev) => new Set([...prev, ...added]));
        setLeaving((prev) => new Set([...prev].filter((p) => !added.includes(p))));
        scrollTo.current = true;
        setFolders((prev) =>
          [...prev, ...added.filter((p) => !prev.includes(p))].slice(0, CHANNEL_PROJECTS_MAX),
        );
      })
      .catch((e: unknown) => setError(reason(e)));
  };
  const drop = (path: string): void => {
    setLeaving((prev) => new Set(prev).add(path));
    if (prefersReducedMotion()) gone(path);
  };
  // A row's exit ended: it leaves the list (the last one hands the box back to the prompt).
  const gone = (path: string): void => {
    // Several exits can end in one frame, before a render: count down live, so the last one is known.
    live.current = live.current.filter((p) => p !== path);
    if (live.current.length === 0) captureBox();
    setFolders((prev) => prev.filter((p) => p !== path));
    setLeaving((prev) => new Set([...prev].filter((p) => p !== path)));
    setFresh((prev) => new Set([...prev].filter((p) => p !== path)));
  };
  const create = (): void => {
    if (!canCreate) return;
    setBusy(true);
    setError(null);
    const across = allWatch(draft);
    const base: PlayWatch = { ci: across.ci !== false, pr: across.pr !== false };
    void createPlayChannel({ name: trimmed })
      .then(async (channel) => {
        if (!base.ci || !base.pr) await updatePlayChannel(channel.id, { watch: base });
        const skipped: string[] = [];
        for (const path of kept) {
          const own = projectWatchOf(draft, path);
          const differs = own.ci !== base.ci || own.pr !== base.pr;
          await (
            differs ? addPlayFolder(channel.id, path, own) : addPlayFolder(channel.id, path)
          ).catch((e: unknown) => skipped.push(`${folderName(path)}: ${reason(e)}`));
        }
        onCreated(channel, skipped);
      })
      .catch((e: unknown) => {
        setError(reason(e));
        setBusy(false);
      });
  };
  return (
    <Modal title="New channel" onClose={onCancel} className="play-new-modal">
      <form
        className="play-new-body"
        aria-label="New channel"
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        {/* The name, after the # every channel shows with. */}
        <label className="play-new-name" data-invalid={(trimmed !== "" && !valid) || undefined}>
          <span className="play-new-hash" aria-hidden="true">
            #
          </span>
          <input
            className="play-new-input"
            value={name}
            maxLength={CHANNEL_NAME_MAX}
            autoFocus
            spellCheck={false}
            autoComplete="off"
            placeholder="Channel name"
            aria-label="Channel name"
            aria-invalid={trimmed !== "" && !valid}
            // Only what a name can hold gets typed: letters, digits and dashes.
            onChange={(e) => setName(e.target.value.replace(/[^A-Za-z0-9-]/g, ""))}
          />
        </label>
        <div className="play-new-head">
          <h3 id={`${id}-projects`} className="play-new-label">
            Projects
          </h3>
          {kept.length > 1 && (
            <>
              <span className="play-new-all" aria-hidden="true">
                All
              </span>
              <PlayWatchToggles
                name="all projects"
                watch={allWatch(draft)}
                disabled={busy}
                onChange={(w) => setWatch(kept, w)}
              />
            </>
          )}
        </div>
        {/* Empty: one box asking for a folder. Then an outlined list: a row per project
            (five in view, the rest scroll), then the row that adds more. */}
        <div
          ref={boxRef}
          className="play-new-projects"
          role="group"
          aria-labelledby={`${id}-projects`}
        >
          {empty ? (
            <div className="play-new-drop">
              <p>Add a project folder on this computer</p>
              <Pill disabled={busy} onClick={pick}>
                <SolarIcon name="add" />
                Add
              </Pill>
            </div>
          ) : (
            <div className="play-new-list">
              <ul ref={itemsRef} className="play-new-items" aria-label="Projects">
                {folders.map((path) => (
                  <li
                    key={path}
                    className="play-new-row"
                    data-enter={fresh.has(path) || undefined}
                    data-leaving={leaving.has(path) || undefined}
                    aria-hidden={leaving.has(path) || undefined}
                    onAnimationEnd={(e) => {
                      if (e.target === e.currentTarget && leaving.has(path)) gone(path);
                    }}
                  >
                    <SolarIcon name="folder" />
                    <span className="trunc" title={path}>
                      {folderName(path)}
                    </span>
                    <PlayWatchToggles
                      name={folderName(path)}
                      watch={projectWatchOf(draft, path)}
                      disabled={busy || leaving.has(path)}
                      onChange={(w) => setWatch([path], w)}
                    />
                    <button
                      type="button"
                      className="play-new-x"
                      data-dust=""
                      aria-label={`Remove ${folderName(path)}`}
                      disabled={busy || leaving.has(path)}
                      onClick={() => drop(path)}
                    >
                      <SolarIcon name="close" />
                    </button>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="play-new-row play-new-add"
                disabled={busy || kept.length >= CHANNEL_PROJECTS_MAX}
                onClick={pick}
              >
                <SolarIcon name="add" />
                <span>Add project</span>
              </button>
            </div>
          )}
        </div>
        {error && <SetNote tone="bad">{error}</SetNote>}
        <FormActions>
          <ModalDismissButton onClick={onCancel}>Cancel</ModalDismissButton>
          <Pill primary type="submit" disabled={!canCreate}>
            {busy ? "Creating…" : "Create channel"}
          </Pill>
        </FormActions>
      </form>
    </Modal>
  );
}
