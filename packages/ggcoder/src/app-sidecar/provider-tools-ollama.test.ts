import { expect, it, vi } from "vitest";
import { latestOllama, ollamaUpdate, probeOllama } from "./provider-tools-ollama.js";

it.each([
  ["ollama version is 0.8.2", "0.8.2"],
  [
    "Warning: could not connect to a running Ollama instance\nWarning: client version is 0.8.3",
    "0.8.3",
  ],
  ["ollama version is 0.9.9\r\nWarning: client version is v0.8.1\r\n", "0.8.1"],
  ["ollama version is 0.9.9\nWarning: client version is unknown", null],
  ["unexpected output 1.2.3", null],
])("reads the client, not the server: %s", async (text, installed) => {
  expect(await probeOllama(async () => text)).toEqual({ installed, probeFailed: !installed });
});

it("distinguishes missing CLI from timeouts and never leaks errors", async () => {
  for (const code of ["ENOENT", "ETIMEDOUT"]) {
    expect(
      await probeOllama(async () => {
        throw { code, message: "private" };
      }),
    ).toEqual({ installed: null, probeFailed: code !== "ENOENT" });
  }
});

it("compares stable releases numerically and rejects malformed releases and offline responses", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ tag_name: "v0.10.1" }))
    .mockResolvedValueOnce(Response.json({ tag_name: "v1.0.0", prerelease: true }))
    .mockResolvedValueOnce(Response.json({ tag_name: "v0.11.1-rc1" }))
    .mockRejectedValueOnce(new Error("offline"));
  const version = await latestOllama(request);
  expect(request).toHaveBeenCalledWith(
    "https://api.github.com/repos/ollama/ollama/releases/latest",
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
  expect(ollamaUpdate("0.9.9", version)).toBe("0.10.1");
  expect(ollamaUpdate("0.10.1", version)).toBeNull();
  expect(ollamaUpdate("0.11.1", version)).toBeNull();
  for (let i = 0; i < 3; i++) expect(await latestOllama(request)).toBeNull();
});
