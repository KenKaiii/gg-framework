import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentSession } from "@kenkaiiii/gg-engine/internal/core/agent-session.js";
import { addServer } from "@kenkaiiii/gg-engine/internal/core/mcp/index.js";
import { useFakeHome } from "@kenkaiiii/gg-engine/internal/test-support/fake-home.js";
import { effectiveMcpServer, syncMcpServerAcross } from "./mcp-sync.js";

let restoreHome: (() => void) | undefined;
let home: string;
let project: string;
let settingsFile: string;

beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-sync-home-"));
  project = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-sync-project-"));
  restoreHome = useFakeHome(home);
  settingsFile = path.join(home, "settings.json");
});

afterEach(async () => {
  restoreHome?.();
  await fs.rm(home, { recursive: true, force: true });
  await fs.rm(project, { recursive: true, force: true });
});

describe("effectiveMcpServer", () => {
  it("prefers the project entry, but only in a trusted project", async () => {
    await addServer({ name: "s", url: "https://global.dev/mcp" }, "global", project);
    await addServer({ name: "s", command: "npx", args: ["proj"] }, "project", project);

    // Untrusted: the project file is ignored entirely, including its override.
    expect(await effectiveMcpServer("s", project, settingsFile)).toBeUndefined();

    await fs.writeFile(settingsFile, JSON.stringify({ trustedProjects: [path.resolve(project)] }));
    expect(await effectiveMcpServer("s", project, settingsFile)).toMatchObject({
      command: "npx",
    });
    expect(await effectiveMcpServer("missing", project, settingsFile)).toBeUndefined();
  });
});

describe("syncMcpServerAcross", () => {
  it("only retries probes in the matching trusted scope, without applying config edits", async () => {
    const config = { name: "s", url: "http://localhost:1234/mcp" };
    await addServer(config, "project", project);
    const session = {
      needsMcpRetry: () => true,
      retryMcpServer: vi.fn(async () => null),
      applyMcpServerChange: vi.fn(),
    };
    const targets = [{ id: "a", cwd: project, session: session as unknown as AgentSession }];
    const probe = { scope: "project", cwd: project } as const;
    await syncMcpServerAcross(targets, "s", settingsFile, probe);
    await fs.writeFile(settingsFile, JSON.stringify({ trustedProjects: [path.resolve(project)] }));
    await syncMcpServerAcross(targets, "s", settingsFile, { ...probe, cwd: home });
    await syncMcpServerAcross(targets, "s", settingsFile, { ...probe, scope: "global" });
    expect(session.retryMcpServer).not.toHaveBeenCalled();
    await syncMcpServerAcross(targets, "s", settingsFile, probe);
    expect(session.retryMcpServer).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(config));
    expect(session.applyMcpServerChange).not.toHaveBeenCalled();
  });

  it("applies the change to each session and survives one failing", async () => {
    await addServer({ name: "g", url: "https://g.dev/mcp" }, "global", project);
    const ok = { applyMcpServerChange: vi.fn(async () => null) };
    const bad = {
      applyMcpServerChange: vi.fn(async () => {
        throw new Error("nope");
      }),
    };
    const results = await syncMcpServerAcross(
      [
        { id: "a", cwd: project, session: ok as unknown as AgentSession },
        { id: "b", cwd: project, session: bad as unknown as AgentSession },
      ],
      "g",
      settingsFile,
    );
    expect(ok.applyMcpServerChange).toHaveBeenCalledWith(
      "g",
      expect.objectContaining({ url: "https://g.dev/mcp" }),
    );
    expect([...results]).toEqual([
      ["a", null],
      ["b", null],
    ]);
  });
});
