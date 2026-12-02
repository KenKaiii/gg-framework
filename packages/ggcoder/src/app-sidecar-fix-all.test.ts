import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * A Fix all run must end when the user presses the global Stop or closes the window, and its
 * questions must get the unattended deadline. The per-session state lives in a closure with no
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
    const cancel = routes.slice(start, routes.indexOf("runLifecycle.cancel", start));
    expect(cancel).toContain("ctx.stopFixAll()");
  });

  it("gives questions the unattended deadline while a run works", async () => {
    const sidecar = await read("app-sidecar.ts");
    const at = sidecar.indexOf("const asks = createAskUserBridge(");
    const deadline = sidecar.slice(at, sidecar.indexOf("onTimeout:", at));
    expect(deadline).toContain("fixAll?.active()");
  });
});
