import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FIX_ALL_HOLDS_CHAT,
  fixAllHoldsAt,
  type FixAllCheckout,
  type FixAllRunner,
} from "./fix-all-runner.js";
import { handlePromptRoutes } from "./prompt-routes.js";
import type { SessionRouteContext } from "./route-context.js";
import { handleShellRoutes } from "./shell-routes.js";

// While Fix all works its own folder, a typed message or `!` command there would land in its
// fixes: both are refused with the reason before anything else happens (no queueing, no run
// claim). Sessions on the project's folder or any other worktree stay free.

let server: http.Server | null = null;
afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

async function serve(
  ctx: Partial<SessionRouteContext>,
  handle: typeof handlePromptRoutes,
): Promise<(url: string, body: unknown) => Promise<{ status: number; json: unknown }>> {
  server = http.createServer((req, res) => {
    if (!handle(ctx as SessionRouteContext, req, res, req.url ?? "", req.method ?? "GET")) {
      res.writeHead(418);
      res.end("{}");
    }
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return async (url, body) => {
    const res = await fetch(`http://127.0.0.1:${port}${url}`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  };
}

describe("Fix all holds the checkout's chat", () => {
  it("refuses a typed prompt with the reason, touching nothing else", async () => {
    const queueMessage = vi.fn();
    const claim = vi.fn(() => true);
    const call = await serve(
      {
        mode: "code",
        fixAllHolds: async () => FIX_ALL_HOLDS_CHAT,
        session: { queueMessage } as unknown as SessionRouteContext["session"],
        runClaim: { claim, active: false } as unknown as SessionRouteContext["runClaim"],
      },
      handlePromptRoutes,
    );
    expect(await call("/prompt", { text: "how's it going?" })).toEqual({
      status: 409,
      json: { error: "fix_all_running", message: FIX_ALL_HOLDS_CHAT },
    });
    expect(queueMessage).not.toHaveBeenCalled();
    expect(claim).not.toHaveBeenCalled();
  });

  it("refuses a `!` command with the reason", async () => {
    const call = await serve(
      { mode: "code", cwd: "/repo", fixAllHolds: async () => FIX_ALL_HOLDS_CHAT },
      handleShellRoutes,
    );
    expect(await call("/shell/run", { command: "ls", confirmed: true })).toEqual({
      status: 409,
      json: { error: FIX_ALL_HOLDS_CHAT },
    });
  });
});

describe("which sessions a run holds", () => {
  const MAIN = "/repo";
  const RUN = "/worktrees/repo-1/gg-fix-all-x";
  const OTHER = "/worktrees/repo-1/feature";
  function checkout(working: boolean): FixAllCheckout {
    const run = { working: () => working, folder: () => RUN } as unknown as FixAllRunner;
    return {
      live: (key) => (key === MAIN ? run : null),
      setLive: () => {},
      rootOf: async (dir) => (dir.startsWith(RUN) ? RUN : dir.startsWith(OTHER) ? OTHER : MAIN),
      keyOf: async (dir) => (dir.startsWith("/elsewhere") ? "/elsewhere" : MAIN),
      broadcast: () => {},
    };
  }

  it("holds only sessions on the run's own folder, and only while it works", async () => {
    const c = checkout(true);
    expect(await fixAllHoldsAt(c, RUN)).toBe(FIX_ALL_HOLDS_CHAT);
    expect(await fixAllHoldsAt(c, `${RUN}/src`)).toBe(FIX_ALL_HOLDS_CHAT);
    expect(await fixAllHoldsAt(c, MAIN)).toBeNull();
    expect(await fixAllHoldsAt(c, OTHER)).toBeNull();
    expect(await fixAllHoldsAt(c, "/elsewhere")).toBeNull();
    expect(await fixAllHoldsAt(checkout(false), RUN)).toBeNull();
  });
});
