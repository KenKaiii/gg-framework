import type http from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { json } from "./http.js";

function capture(): { res: http.ServerResponse; body: () => string } {
  let sent = "";
  const res = {
    writeHead: () => res,
    end: (chunk: string) => {
      sent = chunk;
    },
  } as unknown as http.ServerResponse;
  return { res, body: () => sent };
}

describe("json", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("sends a long session's history whole, secrets still blanked", () => {
    const secret = "http-test-env-secret-value";
    vi.stubEnv("GITHUB_TOKEN", secret);
    const calls = Array.from({ length: 4_000 }, (_, i) => ({
      id: `t${i}`,
      name: "browser",
      args: { code: `open(${i})` },
      isError: false,
    }));
    calls[3_999]!.args.code = `token ${secret}`;
    const { res, body } = capture();
    json(res, 200, { history: [{ role: "assistant", text: "", tools: { calls } }] });
    const sent = JSON.parse(body()) as {
      history: [{ tools: { calls: Array<{ id: string; args: { code: string } }> } }];
    };
    expect(body()).not.toContain("[TRUNCATED]");
    expect(sent.history[0].tools.calls).toHaveLength(4_000);
    expect(sent.history[0].tools.calls[3_999]!.id).toBe("t3999");
    expect(body()).not.toContain(secret);
  });
});
