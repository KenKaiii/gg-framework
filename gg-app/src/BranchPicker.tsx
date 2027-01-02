import { useEffect, useState, type ButtonHTMLAttributes } from "react";
import { getGitBranches, switchGitBranch, type BranchPlacement, type GitBranches } from "./agent";
import { Icon } from "./Icon";
import type { IconName } from "./icons";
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
  ["worktree", "Own worktree"],
  ["here", "This folder"],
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
  const from = list.current ?? "this commit";
  const returnDetail =
    returning === "existing"
      ? `This folder stays on ${from}`
      : returning === "separate"
        ? `This folder stays on ${from}${dirty > 0 ? " with its uncommitted changes" : ""}`
        : dirty > 0
          ? `Can carry uncommitted changes from ${from}`
          : null;
  const makesWorktree = list.sharedWith
    ? placement === "worktree"
    : target !== undefined && returning === "separate";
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
        <p className="sp-empty">{locked}</p>
      ) : list.sharedWith ? (
        <div className="branch-placement">
          <span className="sp-meta">
            {placement === "here" ? "Also switches" : "Shared with"} {list.sharedWith}
          </span>
          <Choice
            label="Open the branch you pick in"
            value={placement}
            options={PLACEMENT_OPTIONS}
            onChange={setPlacement}
          />
        </div>
      ) : null}
      <ul
        className="sp-list"
        aria-label="Branches"
        aria-busy={pending !== null || undefined}
        hidden={shown.length === 0 && !canCreate}
      >
        {canCreate && (
          <li>
            <BranchRow
              icon="add"
              name={`Create branch “${needle}”`}
              end={pending === needle ? "Creating…" : `from ${from}`}
              disabled={busy}
              onClick={() => void pick(needle, true)}
            />
          </li>
        )}
        {shown.map((b) => (
          <li key={b.name}>
            <BranchRow
              icon={b.current ? "check" : "branch"}
              name={b.name}
              detail={b === target && !locked ? returnDetail : null}
              end={
                pending === b.name
                  ? "Switching…"
                  : b === target
                    ? returnLabel
                    : b.current
                      ? "Current"
                      : b.worktree
                        ? "Open worktree"
                        : lastCommitLabel(b.updatedAt, now)
              }
              aria-current={b.current || undefined}
              disabled={b.current || busy}
              title={b.worktree ? `Checked out in ${b.worktree}` : b.name}
              onClick={() => void pick(b.name, false)}
            />
          </li>
        ))}
      </ul>
      {shown.length === 0 && !canCreate && <p className="sp-empty">No branches match.</p>}
      {/* Under the list: above it, a failure would push another branch under the pointer. */}
      {error && (
        <p className="sp-empty" role="alert">
          {error}
        </p>
      )}
      {makesWorktree && !locked && list.setup && (
        <p className="sp-empty branch-setup">
          A new worktree runs <code>{list.setup}</code> first.
        </p>
      )}
    </div>
  );
}

/** The Git panel's row (`sp-row`), as a branch: what picking it does sits beside the name. */
function BranchRow({
  icon,
  name,
  detail = null,
  end,
  ...button
}: {
  icon: IconName;
  name: string;
  detail?: string | null;
  end: string;
} & ButtonHTMLAttributes<HTMLButtonElement>): React.ReactElement {
  return (
    <button type="button" className="sp-row" data-dust="" {...button}>
      <span className="sp-row-icon">
        <Icon name={icon} size={14} />
      </span>
      <span className="sp-row-text">
        <span className="sp-row-name">{name}</span>
        {detail && <span className="sp-row-detail">{detail}</span>}
      </span>
      <span className="sp-row-end">{end}</span>
    </button>
  );
}
