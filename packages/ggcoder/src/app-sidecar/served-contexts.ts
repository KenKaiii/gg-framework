import {
  findProbedModel,
  log,
  ollamaServedContext,
  parseLocalModelId,
  registerRuntimeModels,
  toModelInfo,
  type LocalEndpoint,
  type LocalEndpointProbe,
} from "@kenkaiiii/gg-core";

// Daemon-wide: windows share one model registry, so one window's scan must not
// put back the guess another window already replaced.
const servedContexts = new Map<string, number>();

const loads = new Map<
  string,
  { result: Promise<number | undefined>; controller: AbortController; waiting: number }
>();

function untilStopped<T>(pending: Promise<T>, signal?: AbortSignal): Promise<T | undefined> {
  if (!signal) return pending;
  return new Promise<T | undefined>((resolve, reject) => {
    const stop = (): void => resolve(undefined);
    if (signal.aborted) return stop();
    signal.addEventListener("abort", stop, { once: true });
    void pending.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

// A selection and the runs that follow it share one load, but each can stop waiting independently.
async function loadOnce(
  endpoint: LocalEndpoint,
  rawId: string,
  signal?: AbortSignal,
): Promise<number | undefined> {
  const key = servedKey(endpoint, rawId);
  let load = loads.get(key);
  if (!load) {
    const controller = new AbortController();
    const result = ollamaServedContext(endpoint, rawId, { load: true, signal: controller.signal });
    load = { result, controller, waiting: 0 };
    loads.set(key, load);
  }
  load.waiting++;
  try {
    return await untilStopped(load.result, signal);
  } finally {
    if (--load.waiting === 0) {
      loads.delete(key);
      if (signal?.aborted) load.controller.abort();
    }
  }
}

function servedKey(endpoint: LocalEndpoint, rawId: string): string {
  return `${endpoint.baseUrl} ${rawId}`;
}

/** Fill in sizes Ollama served before, for models it has since unloaded. */
export function withServedContexts(probe: LocalEndpointProbe): LocalEndpointProbe {
  if (probe.endpoint.kind !== "ollama") return probe;
  return {
    ...probe,
    models: probe.models.map((m) => {
      const served = servedContexts.get(servedKey(probe.endpoint, m.rawId));
      return served === undefined || m.contextWindowKnown
        ? m
        : { ...m, contextWindow: served, contextWindowKnown: true };
    }),
  };
}

export interface ServedContextDeps {
  probes: () => LocalEndpointProbe[];
  setProbes: (probes: LocalEndpointProbe[]) => void;
  /** Settles once the startup scan is done. */
  scanned: () => Promise<unknown>;
  onLearned: () => void;
}

export function createServedContextLearner(deps: ServedContextDeps): {
  learn: (modelId: string, load: boolean, signal?: AbortSignal) => Promise<void>;
  ensure: (modelId: string, signal?: AbortSignal) => Promise<void>;
} {
  /**
   * Learn the context an Ollama model really runs with and use it everywhere.
   * `load` loads the model first; after a run `/api/ps` alone answers.
   */
  async function learn(modelId: string, load: boolean, signal?: AbortSignal): Promise<void> {
    const parsed = parseLocalModelId(modelId);
    const probe = deps.probes().find((p) => p.endpoint.id === parsed?.endpointId);
    if (signal?.aborted || !parsed || !probe || probe.endpoint.kind !== "ollama") return;
    const served = load
      ? await loadOnce(probe.endpoint, parsed.rawId, signal)
      : await ollamaServedContext(probe.endpoint, parsed.rawId, { signal });
    if (served === undefined || signal?.aborted) return;
    servedContexts.set(servedKey(probe.endpoint, parsed.rawId), served);
    const known = findProbedModel(deps.probes(), modelId);
    if (!known || known.endpoint.baseUrl !== probe.endpoint.baseUrl) return;
    if (known.model.contextWindowKnown && known.model.contextWindow === served) return;
    deps.setProbes(
      deps.probes().map((p) =>
        p.endpoint.id !== parsed.endpointId
          ? p
          : {
              ...p,
              models: p.models.map((m) =>
                m.rawId === parsed.rawId
                  ? { ...m, contextWindow: served, contextWindowKnown: true }
                  : m,
              ),
            },
      ),
    );
    const updated = findProbedModel(deps.probes(), modelId);
    if (updated) registerRuntimeModels([toModelInfo(updated.model, updated.endpoint)]);
    log("INFO", "app-sidecar", "learned served context", {
      model: modelId,
      contextWindow: String(served),
    });
    deps.onLearned();
  }

  /** Before a run: replace a guessed context, which would shrink its history and replies. */
  async function ensure(modelId: string, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted || !parseLocalModelId(modelId)) return;
    if (!findProbedModel(deps.probes(), modelId)) await untilStopped(deps.scanned(), signal);
    if (signal?.aborted) return;
    const model = findProbedModel(deps.probes(), modelId)?.model;
    if (model && !model.contextWindowKnown) await learn(modelId, true, signal);
  }

  return { learn, ensure };
}
