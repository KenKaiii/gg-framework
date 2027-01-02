import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * A Fix all run must end when the user presses the global Stop in its session, live on when a
 * window showing it closes, and its questions must get the unattended deadline. The per-session state lives in a closure with no
 * seam to inject a session (see app-sidecar-dispose.test.ts), so this pins the wiring in source;
 * the runner's own stop behaviour is covered in fix-all-runner.test.ts.
 */
const DIR = path.dirname(fileURLToPath(import.meta.url));
const read = (rel: string): Promise<string> => fs.readFile(path.join(DIR, rel), "utf8");

function body(source: string, head: string): string {
  const start = source.indexOf(head);
  expect(start, `${head} not found`).toBeGreaterThan(-1);
  let depth = 0;
  for (let i = source.indexOf("{", start); i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`unbalanced ${head}`);
}

describe("Fix all wiring in the sidecar", () => {
  it("stops the run from abortOwnedWork, which /cancel and dispose both reach", async () => {
    const sidecar = await read("app-sidecar.ts");
    expect(body(sidecar, "function abortOwnedWork(): void {")).toContain("fixAll?.stop(true)");
    expect(body(sidecar, "async function dispose(): Promise<void> {")).toContain(
      "abortOwnedWork()",
    );
    expect(sidecar).toContain("stopFixAll: () => void fixAll?.stop(true)");
  });

  it("stops the run on /cancel even between steps, when no provider run is live", async () => {
    const routes = await read("app-sidecar/run-control-routes.ts");
    const start = routes.indexOf('url === "/cancel"');
    const cancel = routes.slice(start, routes.indexOf("stopActiveRun(ctx, source)", start));
    expect(cancel.length).toBeGreaterThan(0);
    const at = routes.indexOf("async function stopActiveRun(");
    const stop = routes.slice(at, routes.indexOf("runLifecycle.cancel", at));
    expect(stop).toContain("ctx.stopFixAll()");
  });

  it("keeps a pause a pause: the run aborting its own agent doesn't stop the run", async () => {
    const sidecar = await read("app-sidecar.ts");
    expect(body(sidecar, "function abortOwnedWork(): void {")).toContain(
      "if (!fixAllAbortingOwnAgent) void fixAll?.stop(true)",
    );
    const at = sidecar.indexOf("abort: () => {", sidecar.indexOf("createFixAllRunner("));
    const own = sidecar.slice(at, sidecar.indexOf("settle:", at));
    const set = own.indexOf("fixAllAbortingOwnAgent = true");
    expect(set).toBeGreaterThan(-1);
    expect(own.indexOf("runLifecycle.cancel(")).toBeGreaterThan(set);
    expect(own.indexOf("fixAllAbortingOwnAgent = false")).toBeGreaterThan(
      own.indexOf("runLifecycle.cancel("),
    );
  });

  it("gives questions the unattended deadline while a run works", async () => {
    const sidecar = await read("app-sidecar.ts");
    const at = sidecar.indexOf("const asks = createAskUserBridge(");
    const deadline = sidecar.slice(at, sidecar.indexOf("onTimeout:", at));
    expect(deadline).toContain("fixAll?.active()");
  });

  // The decisions themselves are tested in app-sidecar/fix-all-checkout.test.ts and
  // session-broadcast.test.ts; these pin that the sidecar uses them.
  it("keeps a run's session alive with no window: listed, kept until the run ends, never closed", async () => {
    const sidecar = await read("app-sidecar.ts");
    // A plain DELETE (the window closed) detaches it instead of disposing it.
    const del = sidecar.slice(
      sidecar.indexOf('method === "DELETE" && url.startsWith("/session/")'),
    );
    expect(del.slice(0, del.indexOf("closeSession(id)"))).toContain(
      "keepOnRelease(query, sessions.get(id)?.fixAll?.())",
    );
    expect(body(sidecar, "holdsState: () =>")).toContain("fixAll?.owns()");
    expect(sidecar).toContain("fixAll: () => fixAll,");
  });

  it("removes an ended run's empty worktree, after its own session closes", async () => {
    const sidecar = await read("app-sidecar.ts");
    const dispose = body(sidecar, "async function dispose(): Promise<void> {");
    expect(dispose.indexOf("await fixAllCleanup.closed()")).toBeGreaterThan(
      dispose.indexOf("await session.dispose()"),
    );
    expect(sidecar).toContain("discardFolder: (run) => fixAllCleanup.discard(run),");
  });

  it("keys the run by repository: every session of it sees and controls it; Start is the session's own", async () => {
    const sidecar = await read("app-sidecar.ts");
    expect(sidecar).toContain(
      "const fixAllCheckout = createFixAllCheckout({ sessions: () => sessions.values() });",
    );
    expect(sidecar).toContain("fixAllRunnerFor(fixAllCheckout, gitCwd, fixAll, action)");
    expect(sidecar).toContain("handleFixAllRoutes(fixAll ? fixAllFor : null,");
    expect(sidecar).toContain("fixAllHoldsAt(fixAllCheckout, gitCwd)");
    expect(sidecar).toContain("launch: deps.fixAllLaunch,");
  });

  it("feeds the run-in-progress tracker only redacted events", async () => {
    const sidecar = await read("app-sidecar.ts");
    expect(sidecar).toContain("onEvent: (type, data) => runProgress.note(type, data),");
    expect(body(sidecar, "function broadcast(type: string, data: unknown): void {")).not.toContain(
      "runProgress.note",
    );
  });
});
