import type { FixAllState } from "@kenkaiiii/gg-protocol";
import { FixAllGuardError, type RunWorktree } from "./fix-all-git.js";
import type { FixAllLaunchRequest, FixAllRunner } from "./fix-all-runner.js";

// A Fix all run gets a worktree and a background session of its own: Start (or Resume, when no
// session drives the run) in any session of the repository comes here. The session is detached at
// once, so every sidebar lists it and a window can open it to watch.

export interface FixAllLaunchDeps {
  /** `~/.gg/worktrees`. */
  readonly worktreesRoot: string;
  readonly createWorktree: (from: string, worktreesRoot: string, now: Date) => Promise<RunWorktree>;
  /** Undo a worktree made for a launch that then failed. */
  readonly discardWorktree: (from: string, made: RunWorktree) => Promise<void>;
  /** A code session in `cwd`, and its Fix all runner (null when it has none). */
  readonly openSession: (cwd: string) => Promise<{ id: string; runner: FixAllRunner | null }>;
  /** Keep it working with no window; false when it wasn't kept. */
  readonly detach: (id: string) => boolean;
  readonly close: (id: string) => Promise<void>;
  /** The runner that owns the repository's run now, if any. */
  readonly live: (key: string) => FixAllRunner | null;
  readonly exists: (dir: string) => boolean;
  readonly log: (level: "INFO" | "WARN", message: string, data?: Record<string, string>) => void;
  readonly now?: () => Date;
}

const IN_PROGRESS = "A Fix all run is already in progress.";
const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const FINISHED: ReadonlySet<FixAllState["status"]> = new Set(["done", "stopped"]);

export function createFixAllLauncher(
  deps: FixAllLaunchDeps,
): (request: FixAllLaunchRequest) => Promise<FixAllRunner> {
  const now = deps.now ?? (() => new Date());
  /** Repositories a launch is under way for: two Starts at once get one run. */
  const launching = new Set<string>();

  /** Open the run's session, hand it the run, then let it work with no window. */
  async function handOff(
    cwd: string,
    take: (runner: FixAllRunner) => Promise<unknown>,
  ): Promise<FixAllRunner> {
    const { id, runner } = await deps.openSession(cwd);
    try {
      if (!runner) throw new FixAllGuardError("The run's folder couldn't open a code session.");
      await take(runner);
    } catch (error) {
      await deps.close(id).catch(() => {});
      throw error;
    }
    if (!deps.detach(id)) deps.log("WARN", "fix-all: the run's session wasn't kept", { id });
    deps.log("INFO", "fix-all: launched", { id, cwd });
    return runner;
  }

  return async function launch(request) {
    if (launching.has(request.key)) throw new FixAllGuardError(IN_PROGRESS);
    launching.add(request.key);
    try {
      const owner = deps.live(request.key);
      if (request.kind === "resume") {
        if (owner) {
          await owner.resume(request.confirmRestructure ? { confirmRestructure: true } : {});
          return owner;
        }
        if (!deps.exists(request.root)) {
          throw new FixAllGuardError(
            "The run's folder is gone, so it can't be resumed. Stop the run instead.",
          );
        }
        return await handOff(request.root, (runner) =>
          runner.resume(request.confirmRestructure ? { confirmRestructure: true } : {}),
        );
      }
      // A finished run's summary makes way for the new one; anything else is still a run.
      if (owner) {
        if (owner.working() || !FINISHED.has((await owner.state()).status)) {
          throw new FixAllGuardError(IN_PROGRESS);
        }
        await owner.stop();
      }
      let made: RunWorktree;
      try {
        made = await deps.createWorktree(request.from, deps.worktreesRoot, now());
      } catch (error) {
        if (error instanceof FixAllGuardError) throw error;
        throw new FixAllGuardError(`Couldn't make the run's folder: ${errText(error)}`);
      }
      deps.log("INFO", "fix-all: made the run's worktree", {
        branch: made.branch,
        path: made.path,
        copied: made.copied.join(", "),
        map: made.mapCommitted ? "committed" : "unchanged",
      });
      try {
        return await handOff(made.path, (runner) =>
          runner.beginInWorktree({ branch: made.branch, startCount: request.startCount }),
        );
      } catch (error) {
        await deps.discardWorktree(request.from, made).catch(() => {});
        throw error;
      }
    } finally {
      launching.delete(request.key);
    }
  };
}
