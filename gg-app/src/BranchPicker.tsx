import { useEffect, useState } from "react";
import { getGitBranches, switchGitBranch, type BranchPlacement, type GitBranches } from "./agent";
import { Choice, Field } from "./settings-ui";
import { RowsSkeleton } from "./Skeleton";

/** "today", "3 days ago", "5 months ago": how long since a branch's last commit. */
export function lastCommitLabel(seconds: number, now: number): string {
  const days = Math.floor((now / 1000 - seconds) / 86_400);
  if (days < 1) return "today";
  if (days < 30) return days === 1 ? "yesterday" : `${days} days ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return months === 1 ? "a month ago" : `${months} months ago`;
  const years = Math.floor(days / 365);
  return years <= 1 ? "a year ago" : `${years} years ago`;
}

const PLACEMENT_OPTIONS: readonly (readonly [BranchPlacement, string])[] = [
  ["worktree", "In its own worktree, for this window only"],
  ["here", "Here, switching the other windows too"],
];

/**
 * Pick, filter or create a branch. Picking one switches this checkout, unless
 * other windows share it: then this window opens the branch in its own
 * worktree, so theirs stays where it is.
 */
export function BranchPicker({
  checkout,
  running,
  onMoveToWorktree,
  returnBranch,
  dirty = 0,
}: {
  checkout?: string | null;
  running: boolean;
  returnBranch?: string;
  dirty?: number;
  onMoveToWorktree?: (path: string, sessionPath: string | null) => Promise<void>;
}): React.ReactElement {
  // The clock is read when the list arrives, so ages don't shift per render.
  const [data, setData] = useState<{ list: GitBranches; at: number; checkout?: string } | null>(
    null,
  );
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  // Only asked when other windows share this folder; their branch is theirs.
  const [placement, setPlacement] = useState<BranchPlacement>("worktree");

  useEffect(() => {
    if (checkout === null) return;
    let cancelled = false;
    getGitBranches()
      .then((branches) => {
        if (!cancelled) {
          setData({ list: branches, at: Date.now(), checkout });
          setFailed(false);
          setPending(null);
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [checkout, reload]);

  if (failed) return <p className="deck-note">Couldn&apos;t read this project&apos;s branches.</p>;
  if (!data) return <RowsSkeleton label="Reading branches…" />;
  const list = data.list;
  const now = data.at;

  const needle = query.trim();
  const lower = needle.toLowerCase();
  const matches = list.branches.filter((b) => b.name.toLowerCase().includes(lower));
  const target = matches.find((b) => b.name === returnBranch && !b.current);
  const shown = target ? [target, ...matches.filter((b) => b !== target)] : matches;
  const normal = list.sharedWith ? placement : "worktree";
  const returning = target?.worktree
    ? "existing"
    : normal === "here"
      ? "here"
      : list.sharedWith || dirty > 0
        ? "separate"
        : "clean";
  const returnLabel =
    returning === "existing"
      ? "Open worktree"
      : returning === "separate"
        ? "New worktree"
        : "Switch here";
  const canCreate = needle.length > 0 && !list.branches.some((b) => b.name === needle);
  const locked = running ? "Switching branches waits until the agent finishes." : list.locked;
  const busy = pending !== null || locked !== null || checkout !== data.checkout;

  async function pick(branch: string, create: boolean): Promise<void> {
    setPending(branch);
    setError(null);
    try {
      const result = await switchGitBranch(
        branch,
        create,
        branch === target?.name ? returning : normal,
      );
      if (result.kind === "moved") {
        if (!onMoveToWorktree) throw new Error(`“${branch}” is open in ${result.path}.`);
        await onMoveToWorktree(result.path, result.sessionPath);
      }
      setQuery("");
      if (result.kind !== "moved" || checkout === undefined) setReload((n) => n + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setPending(null);
    }
  }

  return (
    <div className="branch-picker">
      <Field
        className="branch-filter"
        wide
        type="text"
        value={query}
        placeholder="Filter or name a new branch"
        aria-label="Filter branches, or name a new one"
        autoCapitalize="off"
        autoCorrect="off"
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || busy) return;
          const exact = list.branches.find((b) => b.name === needle);
          if (exact && !exact.current) void pick(exact.name, false);
          else if (canCreate) void pick(needle, true);
        }}
      />
      {locked ? (
        <p className="deck-note">{locked}</p>
      ) : list.sharedWith ? (
        <div className="branch-placement">
          <p className="deck-note">
            {list.sharedWith} also use this folder.{" "}
            {target?.worktree ? "For branches without a worktree:" : "Open the branch you pick:"}
          </p>
          <Choice
            label="Open the branch you pick"
            value={placement}
            options={PLACEMENT_OPTIONS}
            onChange={setPlacement}
          />
          {placement === "worktree" && list.setup && (
            <p className="deck-note branch-setup">
              A new worktree runs <code>{list.setup}</code> first.
            </p>
          )}
        </div>
      ) : null}
      {target && !locked && (
        <p className="deck-note">
          {returning === "existing"
            ? `Open ${target.name} in its existing worktree. This folder stays on ${list.current}.`
            : returning === "separate"
              ? `A new worktree leaves this folder on ${list.current}.`
              : dirty > 0
                ? `Switching here can carry uncommitted changes from ${list.current} to ${target.name}.`
                : `Switch this folder from ${list.current} to ${target.name}.`}
          {returning === "separate" && dirty > 0 && " Uncommitted changes stay here."}
          {returning === "separate" && !list.sharedWith && list.setup && (
            <>
              {" "}
              Setup runs <code>{list.setup}</code>.
            </>
          )}
        </p>
      )}
      {error && (
        <p className="deck-note" role="alert">
          {error}
        </p>
      )}
      <ul
        className="git-list"
        aria-label="Branches"
        aria-busy={pending !== null || undefined}
        hidden={shown.length === 0 && !canCreate}
      >
        {canCreate && (
          <li>
            <button
              type="button"
              className="git-row git-link branch-row"
              disabled={busy}
              onClick={() => void pick(needle, true)}
            >
              <span className="git-title trunc">Create branch “{needle}”</span>
              <span className="git-meta">
                {pending === needle ? "Creating…" : `from ${list.current ?? "this commit"}`}
              </span>
            </button>
          </li>
        )}
        {shown.map((b) => (
          <li key={b.name}>
            <button
              type="button"
              className="git-row git-link branch-row"
              aria-current={b.current || undefined}
              disabled={b.current || busy}
              title={b.worktree ? `Checked out in ${b.worktree}` : b.name}
              onClick={() => void pick(b.name, false)}
            >
              <span className="git-title trunc">{b.name}</span>
              <span className="git-meta">
                {pending === b.name
                  ? "Switching…"
                  : b === target
                    ? returnLabel
                    : b.current
                      ? "Current"
                      : b.worktree
                        ? "Open in another folder"
                        : lastCommitLabel(b.updatedAt, now)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {shown.length === 0 && !canCreate && <p className="deck-note">No branches match.</p>}
    </div>
  );
}
