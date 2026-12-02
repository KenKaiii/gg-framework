import path from "node:path";
import { checkoutRoot } from "@kenkaiiii/gg-engine/internal/core/shared-checkout-guard.js";
import { repoKey } from "./fix-all-git.js";
import type { FixAllCheckout, FixAllRunner } from "./fix-all-runner.js";

// Fix all's daemon-wide pieces that don't need a session: the registry of each repository's run
// (keyed by its main folder, so every session on any of its worktrees reaches it), which runner a
// route goes to, and whether a closing window must keep its session working.

export interface FixAllSessionView {
  /** The folder the session reads git state from. */
  readonly gitDir?: () => string;
  readonly broadcast: (type: string, data: unknown) => void;
}

const cachedBy = (resolve: (dir: string) => Promise<string | null>) => {
  const cache = new Map<string, Promise<string | null>>();
  return (dir: string): Promise<string | null> => {
    let r = cache.get(dir);
    if (!r) {
      r = resolve(dir).catch(() => null);
      cache.set(dir, r);
    }
    return r;
  };
};

export function createFixAllCheckout(deps: {
  /** The live sessions, read at each broadcast. */
  sessions: () => Iterable<FixAllSessionView>;
  rootOf?: (dir: string) => Promise<string | null>;
  keyOf?: (dir: string) => Promise<string | null>;
}): FixAllCheckout {
  const live = new Map<string, FixAllRunner>();
  const rootOf = cachedBy(deps.rootOf ?? ((dir) => checkoutRoot(dir)));
  const keyOf = cachedBy(deps.keyOf ?? repoKey);
  let sends = Promise.resolve();
  return {
    live: (key) => live.get(key) ?? null,
    setLive: (key, runner, on) => {
      if (on) live.set(key, runner);
      else if (live.get(key) === runner) live.delete(key);
    },
    rootOf,
    keyOf,
    // One after another, so every session sees the states in the order they happened.
    broadcast: (key, type, data) => {
      sends = sends
        .then(async () => {
          const list = [...deps.sessions()];
          const keys = await Promise.all(
            list.map((s) => {
              const dir = s.gitDir?.();
              return dir ? keyOf(dir) : Promise.resolve(null);
            }),
          );
          list.forEach((s, i) => {
            if (keys[i] === key) s.broadcast(type, data);
          });
        })
        .catch(() => {});
    },
  };
}

/**
 * The run a session's Fix all route controls: the repository's, whichever session drives it.
 * Start is always the session's own: it launches from that session's folder.
 */
export async function fixAllRunnerFor(
  checkout: FixAllCheckout,
  dir: string,
  own: FixAllRunner | null,
  action: string,
): Promise<FixAllRunner | null> {
  if (!own) return null;
  if (action === "start") return own;
  const key = await checkout.keyOf(dir);
  return (key && checkout.live(key)) || own;
}

/** A window letting go of a session keeps it working: asked to, or it drives a Fix all run. */
export function keepOnRelease(query: string, runner: FixAllRunner | null | undefined): boolean {
  return new URLSearchParams(query).get("detach") === "1" || runner?.owns() === true;
}

export interface FixAllCleanup {
  /** An ended run with nothing committed handed its folder back. */
  discard(run: { root: string; branch: string; head: string }): void;
  /** The session closed: remove its own folder if it was handed back. */
  closed(): Promise<void>;
}

/**
 * Removes an ended run's empty worktree: at once when it's another folder, after this session
 * closes when it's the session's own, and never while another session is open on it.
 */
export function createFixAllCleanup(deps: {
  /** The session's folder, read when a run hands one back. */
  cwd: () => string;
  /** Other live sessions on the checkout at `root`. */
  othersOn: (root: string) => Promise<number>;
  remove: (run: { root: string; branch: string; head: string }) => Promise<boolean>;
  log: (level: "INFO" | "WARN", message: string, data: Record<string, string>) => void;
}): FixAllCleanup {
  let own: { root: string; branch: string; head: string } | null = null;
  const removeNow = async (run: { root: string; branch: string; head: string }): Promise<void> => {
    try {
      if ((await deps.othersOn(run.root)) > 0) return;
      if (await deps.remove(run)) {
        deps.log("INFO", "removed an empty run's worktree", { path: run.root, branch: run.branch });
      }
    } catch (error) {
      deps.log("WARN", "couldn't remove an empty run's worktree", {
        path: run.root,
        error: String(error),
      });
    }
  };
  return {
    discard(run) {
      const rel = path.relative(run.root, path.resolve(deps.cwd()));
      if (!rel.startsWith("..") && !path.isAbsolute(rel)) own = run;
      else void removeNow(run);
    },
    async closed() {
      if (own) await removeNow(own);
      own = null;
    },
  };
}
