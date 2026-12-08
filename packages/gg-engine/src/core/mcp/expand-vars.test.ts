import { describe, expect, it } from "vitest";
import { expandServerVars } from "./expand-vars.js";

describe("expandServerVars", () => {
  const env = { TOKEN: "t0k", HOME_DIR: "/home/k", EMPTY: "" };

  it("expands set variables in command, args, env, url and headers", () => {
    const r = expandServerVars(
      {
        name: "s",
        command: "${HOME_DIR}/bin/server",
        args: ["--token", "${TOKEN}"],
        env: { API_KEY: "${env:TOKEN}" },
        url: "https://x.dev/${TOKEN}",
        headers: { Authorization: "Bearer ${TOKEN}" },
      },
      env,
    );
    expect(r).toEqual({
      config: {
        name: "s",
        command: "/home/k/bin/server",
        args: ["--token", "t0k"],
        env: { API_KEY: "t0k" },
        url: "https://x.dev/t0k",
        headers: { Authorization: "Bearer t0k" },
      },
      missing: [],
    });
  });

  it("uses a default for unset or empty variables", () => {
    const r = expandServerVars({ name: "s", url: "${HOST:-https://d.dev}/${EMPTY:-mcp}" }, env);
    expect(r.config.url).toBe("https://d.dev/mcp");
  });

  it("leaves an unset variable literal and reports it, without touching the input", () => {
    const stored = { name: "s", command: "npx", args: ["${NOPE}", "${input:key}"] };
    const r = expandServerVars(stored, env);
    expect(r.config.args).toEqual(["${NOPE}", "${input:key}"]);
    expect(r.missing).toEqual(["NOPE"]);
    expect(stored.args).toEqual(["${NOPE}", "${input:key}"]);
  });
});
