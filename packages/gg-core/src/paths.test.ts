import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { configureAppDataDir, getAppPaths } from "./paths.js";

afterEach(() => configureAppDataDir(undefined));

describe("getAppPaths", () => {
  it("defaults to ~/.gg", () => {
    const paths = getAppPaths();
    expect(paths.agentDir).toBe(path.join(os.homedir(), ".gg"));
    expect(paths.authFile).toBe(path.join(os.homedir(), ".gg", "auth.json"));
  });

  it("uses a configured data dir for every path", () => {
    const dir = path.join(os.tmpdir(), "acme-data");
    configureAppDataDir(dir);
    const paths = getAppPaths();
    expect(paths.agentDir).toBe(dir);
    for (const value of Object.values(paths)) expect(value.startsWith(dir)).toBe(true);
    configureAppDataDir(undefined);
    expect(getAppPaths().agentDir).toBe(path.join(os.homedir(), ".gg"));
  });
});
