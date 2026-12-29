import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import {
  clearRuntimeModels,
  getModel,
  probeEndpoint,
  type LocalEndpoint,
  type LocalEndpointProbe,
} from "@kenkaiiii/gg-core";
import { createServedContextLearner, withServedContexts } from "./served-contexts.js";

const MODEL = "local/ollama/qwen4:latest";
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  clearRuntimeModels((m) => m.provider === "local");
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

/** An Ollama that only knows a model's context once it has been loaded. */
async function coldOllama(): Promise<{
  endpoint: LocalEndpoint;
  loads: () => number;
  unload: () => void;
  resize: (size: number) => void;
}> {
  let context = 131_072;
  let loads = 0;
  let loaded = false;
  const server = http.createServer((req, res) => {
    if (req.url === "/api/generate") {
      loads++;
      loaded = true;
    }
    const replies: Record<string, unknown> = {
      "/v1/models": { data: [{ id: "qwen4:latest" }] },
      "/api/show": { capabilities: ["completion", "tools", "thinking"] },
      "/api/ps": { models: loaded ? [{ name: "qwen4:latest", context_length: context }] : [] },
    };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(replies[req.url ?? ""] ?? {}));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  return {
    endpoint: {
      id: "ollama",
      label: "Ollama",
      baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
      kind: "ollama",
    },
    loads: () => loads,
    resize: (size) => {
      context = size;
    },
    unload: () => {
      loaded = false;
    },
  };
}

function windowFor(probe: LocalEndpointProbe) {
  let probes = [probe];
  return createServedContextLearner({
    probes: () => probes,
    setProbes: (next) => {
      probes = next;
    },
    scanned: async () => {},
    onLearned: () => {},
  });
}

describe("a cold Ollama model's context (#206)", () => {
  it("stops during the startup scan without loading the model", async () => {
    const ollama = await coldOllama();
    const cold = await probeEndpoint(ollama.endpoint);
    const controller = new AbortController();
    let probes: LocalEndpointProbe[] = [];
    const { ensure } = createServedContextLearner({
      probes: () => probes,
      setProbes: (next) => {
        probes = next;
      },
      scanned: async () => {
        probes = [cold];
        controller.abort();
      },
      onLearned: () => {},
    });
    await ensure(MODEL, controller.signal);
    expect(ollama.loads()).toBe(0);
  });

  it("shares the selection load with immediate runs, even if one run stops", async () => {
    const ollama = await coldOllama();
    const cold = await probeEndpoint(ollama.endpoint);
    const first = windowFor(cold);
    const second = windowFor(cold);
    const controller = new AbortController();
    const selection = first.learn(MODEL, true);
    const stopped = first.ensure(MODEL, controller.signal);
    const running = second.ensure(MODEL);
    controller.abort();
    await stopped;
    expect(getModel(MODEL)).toBeUndefined();
    await Promise.all([selection, running]);
    await second.ensure(MODEL);
    expect(ollama.loads()).toBe(1);
    expect(getModel(MODEL)?.contextWindow).toBe(131_072);
  });

  it("remembers a new allocation confirmed in a window that already knew its size", async () => {
    const ollama = await coldOllama();
    const cold = await probeEndpoint(ollama.endpoint);
    await windowFor(cold).ensure(MODEL);
    ollama.resize(65_536);
    const other = windowFor(await probeEndpoint(ollama.endpoint));
    await other.learn(MODEL, false);
    ollama.unload();
    expect(withServedContexts(await probeEndpoint(ollama.endpoint)).models[0]?.contextWindow).toBe(
      65_536,
    );
  });

  it("is loaded and learned once before a run, after the startup scan", async () => {
    const ollama = await coldOllama();
    let probes: LocalEndpointProbe[] = [];
    let learned = 0;
    const { ensure } = createServedContextLearner({
      probes: () => probes,
      setProbes: (next) => {
        probes = next;
      },
      scanned: async () => {
        probes = [await probeEndpoint(ollama.endpoint)];
      },
      onLearned: () => {
        learned++;
      },
    });

    await ensure(MODEL);
    expect(getModel(MODEL)).toMatchObject({ contextWindow: 131_072, maxOutputTokens: 16_384 });
    await ensure(MODEL);
    await ensure("claude-opus-5-6");
    expect([ollama.loads(), learned]).toEqual([1, 1]);

    // Another window's fresh scan, after Ollama unloaded the model, keeps the size.
    ollama.unload();
    const rescanned = await probeEndpoint(ollama.endpoint);
    expect(rescanned.models[0]).toMatchObject({ contextWindow: 4096, contextWindowKnown: false });
    expect(withServedContexts(rescanned).models[0]).toMatchObject({
      contextWindow: 131_072,
      contextWindowKnown: true,
    });
  });
});
