import type { QueuedNextEdit, StoppedDraft } from "@kenkaiiii/gg-protocol";
import type http from "node:http";
import { resolveFastModeModel, type Provider, type ThinkingLevel } from "@kenkaiiii/gg-ai";
import {
  fetchChatGPTPlanModels,
  findProbedModel,
  getAuthStorageKeys,
  localModelShortName,
  parseLocalModelId,
  requiredKeyLabel,
  getModel,
  getAllModels,
  getNextThinkingLevel,
  getSupportedThinkingLevels,
  isThinkingLevelSupported,
  log,
} from "@kenkaiiii/gg-core";
import { openCodeCatalogs } from "@kenkaiiii/gg-engine/internal/core/opencode-catalog-store.js";
import { setGoalStopped } from "@kenkaiiii/gg-engine/internal/core/goals-store.js";
import { draftAttachment } from "./attachments.js";
import { readBody, json } from "./http.js";
import {
  ALL_PROVIDERS,
  saveProjectModelPrefs,
  saveKenModelPref,
  persistModelSelection,
  persistThinkingLevel,
} from "./app-settings.js";
import type { SessionRouteContext } from "./route-context.js";

const STOP_SOURCES = new Set(["esc", "button", "goal_pause", "live_preview", "phone"]);

/** What the user stopped the run with, from the /cancel body; null when unsaid. */
export function stopSource(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const source = (JSON.parse(raw) as { source?: unknown }).source;
    return typeof source === "string" && STOP_SOURCES.has(source) ? source : null;
  } catch {
    return null;
  }
}

/**
 * Stop the run in flight. Unless `keepQueue`, the queue drains into the
 * draft once per run; a stopped run leaves a "stopped" row saying how.
 */
export async function stopActiveRun(
  ctx: SessionRouteContext,
  source: string | null,
  opts: { keepQueue?: boolean } = {},
): Promise<{
  result: Awaited<ReturnType<SessionRouteContext["runLifecycle"]["cancel"]>>;
  drained: string;
  draft?: StoppedDraft;
}> {
  log("INFO", "run-control", "stop requested", {
    source: source ?? "unknown",
    running: String(ctx.runLifecycle.running),
  });
  // Even between task runs, cancellation stops the sweep. Active provider
  // ownership invokes the full abort hook exactly once through lifecycle.
  ctx.taskRunAll = false;
  ctx.autopilotCancelled = true;
  ctx.stopFixAll();
  if (!ctx.runLifecycle.running) {
    ctx.kenAutoAbort.abort();
    ctx.kenAutoAbort = new AbortController();
    ctx.kenAutoSession?.setSignal(ctx.kenAutoAbort.signal);
  }
  if (!opts.keepQueue) {
    // An upload still being prepared must not start a turn after Stop settles.
    ctx.sendNextEpoch = (ctx.sendNextEpoch ?? 0) + 1;
    const generation = ctx.runLifecycle.generation;
    if (!ctx.pendingCancelDrain || ctx.pendingCancelDrain.generation !== generation) {
      const draft: StoppedDraft = { ids: [], attachments: [] };
      const text = ctx.session.drainQueue((id, attachments, turns) => {
        draft.ids.push(id);
        if (turns?.length) (draft.conversationTurns ??= []).push(...turns);
        for (const attachment of attachments) {
          const { kind, name, mediaType, data } = draftAttachment(attachment);
          // The redactor caps individual strings at 1M; only return bytes to the stopping client.
          const chunks: string[] = [];
          for (let i = 0; i < data.length; i += 524288) chunks.push(data.slice(i, i + 524288));
          draft.attachments.push({ kind, name, mediaType, chunks });
        }
      });
      ctx.pendingCancelDrain = { generation, text, ...(draft.ids.length ? { draft } : {}) };
      ctx.broadcast("queued", {
        count: 0,
        messages: [],
        ...(draft.ids.length ? { returnedIds: draft.ids } : {}),
      });
    }
  }
  const pending = opts.keepQueue ? null : ctx.pendingCancelDrain;
  const result = await ctx.runLifecycle.cancel(ctx.CANCEL_TIMEOUT_MS);
  if (result.status === "cancelled") {
    // The transcript says the run was stopped, and how, now and on reopen.
    void ctx.session.persistAppMarker("run_stopped", { source }).catch(() => {});
    ctx.broadcast("run_stopped", { source });
  }
  return {
    result,
    drained: pending?.text ?? "",
    ...(pending?.draft ? { draft: pending.draft } : {}),
  };
}

function readQueuedId(raw: string, res: http.ServerResponse): Record<string, unknown> | null {
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    json(res, 400, { error: "invalid JSON body" });
    return null;
  }
  if (typeof body?.id !== "string" || !body.id.trim()) {
    json(res, 400, { error: "missing queued message id" });
    return null;
  }
  return body;
}

export function parseQueuedNext(value: unknown, res: http.ServerResponse): QueuedNextEdit | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    json(res, 400, { error: "Invalid Send next options" });
    return null;
  }
  const { model, confirmPaid, text } = value as Record<string, unknown>;
  if (
    Object.keys(value).some((key) => !["model", "confirmPaid", "text"].includes(key)) ||
    (text !== undefined && typeof text !== "string") ||
    (model != null && (typeof model !== "string" || !model.trim())) ||
    (confirmPaid !== undefined && (typeof confirmPaid !== "boolean" || !model))
  ) {
    json(res, 400, { error: "Invalid Send next options" });
    return null;
  }
  const edit: QueuedNextEdit = typeof text === "string" ? { text } : {};
  if (model === null) edit.model = null;
  if (typeof model === "string") {
    const target = getModel(model);
    if (!target || (!ALL_PROVIDERS.includes(target.provider) && target.provider !== "local")) {
      json(res, 404, { error: "Unknown queued model" });
      return null;
    }
    if (target.billing?.paid && confirmPaid !== true) {
      json(res, 409, {
        error: `${target.name} spends real money: ${target.billing.detail} Confirm before queuing.`,
        requiresPaidConfirmation: true,
        billing: target.billing,
      });
      return null;
    }
    edit.model = model;
    if (target.billing?.paid) edit.confirmPaid = true;
  }
  return edit;
}

export function drainIfIdle(ctx: SessionRouteContext): void {
  if (!ctx.running && !ctx.autopilotActive && !ctx.runClaim.active) void ctx.runStrandedQueue();
}

function broadcastQueued(
  ctx: SessionRouteContext,
): ReturnType<typeof ctx.session.listQueuedMessages> {
  const queued = ctx.session.listQueuedMessages();
  ctx.broadcast("queued", { count: queued.length, messages: queued });
  return queued;
}

/** How long the ChatGPT plan's model list is trusted before it is read again. */
const PLAN_MODELS_TTL_MS = 10 * 60_000;
const planModelCache = new Map<string, { at: number; models: Promise<string[] | undefined> }>();

/** The models the signed-in ChatGPT plan serves, or undefined when unknown (offline, error). */
function chatgptPlanModels(accountId: string, accessToken: string): Promise<string[] | undefined> {
  const cached = planModelCache.get(accountId);
  if (cached && Date.now() - cached.at < PLAN_MODELS_TTL_MS) return cached.models;
  const models = fetchChatGPTPlanModels(accessToken).catch((err: unknown) => {
    log("WARN", "app-sidecar", "ChatGPT plan model list unavailable", {
      message: err instanceof Error ? err.message : String(err),
    });
    return undefined;
  });
  planModelCache.set(accountId, { at: Date.now(), models });
  return models;
}

/**
 * Why each model can't run on what the user connected, so the picker can say
 * so instead of letting the request fail: a model the ChatGPT plan doesn't
 * serve, or one that needs a particular key (Kimi Code plan, MiMo API Credits).
 */
async function unavailableReasons(
  ctx: SessionRouteContext,
  loggedIn: Provider[],
): Promise<(modelId: string, provider: Provider) => string | undefined> {
  let planModels: string[] | undefined;
  if (loggedIn.includes("openai")) {
    const creds = await ctx.auth.resolveCredentials("openai").catch(() => undefined);
    if (creds?.accountId) planModels = await chatgptPlanModels(creds.accountId, creds.accessToken);
  }
  const keyed = new Map<string, boolean>();
  const hasAnyKey = async (keys: string[]): Promise<boolean> => {
    const id = keys.join(",");
    if (!keyed.has(id)) keyed.set(id, (await ctx.auth.pickStorageKey(keys)) !== undefined);
    return keyed.get(id)!;
  };
  const reasons = new Map<string, string>();
  for (const m of getAllModels()) {
    if (!loggedIn.includes(m.provider)) continue;
    if (m.provider === "openai" && planModels) {
      const base = resolveFastModeModel("openai", m.id).model;
      if (!planModels.includes(base)) reasons.set(m.id, "Not in your ChatGPT plan");
      continue;
    }
    const keys = getAuthStorageKeys(m.provider, m.id);
    const needs = requiredKeyLabel(m.provider, keys);
    if (needs && !(await hasAnyKey(keys))) reasons.set(m.id, needs);
  }
  return (modelId) => reasons.get(modelId);
}

/**
 * What a POST /thinking asks for. An empty body cycles to the next level (the
 * footer's original click-to-cycle); `{"level": "<level>"}` sets that level and
 * `{"level": null}` turns thinking off, so a picker can jump straight to one.
 * A level the current model doesn't support is refused, not clamped.
 */
export function resolveThinkingRequest(
  provider: Provider,
  model: string,
  current: ThinkingLevel | undefined,
  raw: string,
): { ok: true; level: ThinkingLevel | undefined } | { ok: false; error: string } {
  if (raw.trim() === "") {
    return { ok: true, level: getNextThinkingLevel(provider, model, current) };
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return { ok: false, error: "invalid JSON body" };
  }
  if (typeof body !== "object" || body === null || !("level" in body)) {
    return { ok: true, level: getNextThinkingLevel(provider, model, current) };
  }
  const level = (body as { level: unknown }).level;
  if (level === null) {
    return getModel(model)?.requiresThinking
      ? { ok: false, error: `${model} requires adaptive thinking` }
      : { ok: true, level: undefined };
  }
  if (typeof level !== "string") return { ok: false, error: "level must be a string or null" };
  const match = getSupportedThinkingLevels(provider, model).find((l) => l === level);
  if (!match) return { ok: false, error: `${model} doesn't support thinking level "${level}"` };
  return { ok: true, level: match };
}

// Keep model changes, reasoning saves and their broadcasts in request order per session.
function queueSelection(
  ctx: SessionRouteContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  apply: (raw: string) => Promise<void>,
): void {
  const body = readBody(req, res);
  ctx.selectionQueue = ctx.selectionQueue
    .then(async () => {
      const raw = await body;
      if (raw !== null) await apply(raw);
    })
    .catch((err: unknown) => {
      log("WARN", "app-sidecar", "failed to apply model selection", { err: String(err) });
      if (!res.headersSent) json(res, 500, { error: "Could not apply the model settings" });
    });
}

async function saveSelection(
  ctx: SessionRouteContext,
  change: "model" | "thinking",
): Promise<void> {
  const { provider, model } = ctx.session.getState();
  const thinkingLevel = ctx.session.getThinkingLevel();
  // This is only the starting pick for new sessions. Existing ones restore their own records.
  try {
    await saveProjectModelPrefs(
      ctx.cwd,
      { provider, model, thinkingEnabled: !!thinkingLevel, thinkingLevel },
      change === "thinking",
    );
  } catch (err) {
    log("WARN", "app-sidecar", "failed to persist project defaults", { err: String(err) });
  }
  if (change === "model") await persistModelSelection(ctx.paths.settingsFile, provider, model);
  await persistThinkingLevel(ctx.paths.settingsFile, thinkingLevel);
}

export function handleRunControlRoutes(
  ctx: SessionRouteContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: string,
  method: string,
): boolean {
  if (method === "GET" && url === "/models") {
    void (async () => {
      const loggedIn: Provider[] = [];
      for (const p of ALL_PROVIDERS) {
        if (await ctx.auth.hasProviderAuth(p)) loggedIn.push(p);
      }
      // A connected OpenCode plan's list is read again in the background once
      // stale; the pickers reload when it changed.
      void openCodeCatalogs.refreshStale(loggedIn).then((changed) => {
        if (changed) ctx.broadcastAll("models_change", {});
      });
      // Just the names, grouped by provider in registry order — the UI shows
      // a clean multi-column list of model ids. Local models come from the
      // runtime registry (populated by the background scan) and are always
      // listed: their "login" is the endpoint answering a probe.
      const unavailable = await unavailableReasons(ctx, loggedIn);
      const models = getAllModels()
        .filter((m) => m.provider === "local" || loggedIn.includes(m.provider))
        .map((m) => {
          if (m.provider !== "local") {
            const reason = unavailable(m.id, m.provider);
            // `billing` flags models that change what the user pays (fast modes).
            return {
              id: m.id,
              name: m.name,
              provider: m.provider,
              ...(m.billing ? { billing: m.billing } : {}),
              ...(m.requiresThinking ? { requiresThinking: true } : {}),
              // Listed, but can't run on what's connected; the picker says why.
              ...(reason ? { unavailable: reason } : {}),
            };
          }
          const probed = findProbedModel(ctx.localProbes, m.id);
          const rawId = parseLocalModelId(m.id)?.rawId;
          return {
            id: m.id,
            // The app groups local models by endpoint, so the name drops the
            // registry's "(Endpoint)" suffix, like every other model's name.
            name: rawId ? localModelShortName(rawId) : m.name,
            provider: m.provider,
            local: true,
            endpoint: probed?.endpoint.label ?? parseLocalModelId(m.id)?.endpointId,
            // A local model that can't call tools can't run the agent — the UI
            // renders it disabled rather than hiding it, so the user learns why.
            supportsTools: probed?.model.supportsTools ?? true,
            contextWindow: m.contextWindow,
            contextWindowKnown: probed?.model.contextWindowKnown ?? false,
            supportsThinking: m.supportsThinking,
          };
        });
      json(res, 200, { models });
    })();
    return true;
  }

  if (method === "POST" && url === "/model") {
    queueSelection(ctx, req, res, async (raw) => {
      let modelId: string;
      let confirmPaid: boolean;
      try {
        const body = JSON.parse(raw) as { model?: string; confirmPaid?: unknown };
        modelId = body.model ?? "";
        confirmPaid = body.confirmPaid === true;
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      const target = getModel(modelId);
      if (!target) {
        json(res, 404, { error: `unknown model: ${modelId}` });
        return;
      }
      // A model that spends real money (Claude fast mode bills usage credits)
      // is never switched to implicitly: the caller must pass the user's
      // explicit confirmation. Fails closed for every client of this route.
      if (target.billing?.paid && !confirmPaid) {
        json(res, 409, {
          error: `${target.name} spends real money: ${target.billing.detail} Confirm before switching.`,
          requiresPaidConfirmation: true,
          billing: target.billing,
        });
        return;
      }
      if (ctx.running || ctx.drainingStrandedQueue) {
        json(res, 409, { error: "cannot switch model while running" });
        return;
      }
      if (target.provider === "local") {
        const problem = await ctx.localModelBlocker(target.id);
        if (problem) {
          json(res, 409, { error: problem });
          return;
        }
      }
      await ctx.session.switchModel(target.provider, target.id, { confirmPaid });
      // Picking an Ollama model loads it, so the footer shows the context Ollama
      // really serves instead of the 4K guess. Never delays the switch.
      if (target.provider === "local") void ctx.learnServedContext(target.id, true).catch(() => {});
      // Ken follows GG Coder's model only while un-pinned; a user-set Ken
      // override survives GG model switches untouched.
      if (!ctx.kenModelOverride) {
        await ctx.syncKenModel(target.provider, target.id);
        await ctx.syncKenAutoModel(target.provider, target.id);
      }
      // Clamp the reasoning level to what the new model supports (mirrors the
      // CLI): keep thinking on at the first supported tier if it was on but
      // the prior level is unsupported here. Required thinking is set by switchModel.
      const prevLevel = ctx.session.getThinkingLevel();
      if (prevLevel && !isThinkingLevelSupported(target.provider, target.id, prevLevel)) {
        ctx.session.setThinkingLevel(getNextThinkingLevel(target.provider, target.id, undefined));
        await ctx.session.recordThinkingLevel();
      }
      await saveSelection(ctx, "model");
      const payload = {
        thinkingLevel: ctx.session.getThinkingLevel() ?? null,
        supportedThinkingLevels: getSupportedThinkingLevels(target.provider, target.id),
      };
      // model_change is emitted by switchModel; follow with thinking_change so
      // the footer toggle reflects the new model's supported levels.
      ctx.broadcast("thinking_change", payload);
      // Un-pinned Ken just followed the switch — update his footer chip too.
      // When Ken is pinned, his effective model did not change, so skip the
      // no-op event (keeps footer/event tests from treating a GG switch as a
      // Ken switch).
      if (!ctx.kenModelOverride) ctx.broadcast("ken_model_change", ctx.kenStatePayload());
      // The new model usually has a different context window — push extras so
      // the footer's context meter rescales immediately.
      ctx.broadcast("extras", ctx.footerExtras());
      json(res, 200, { provider: target.provider, model: target.id, ...payload });
    });
    return true;
  }

  // Set or clear Ken's model pin. Body: { model: "<id>" } to pin, or
  // { model: null } / "" to clear (Ken resumes following GG Coder). Applies
  // to BOTH Ken sessions (chat + autopilot reviewer); a switch landing while
  // either is mid-run defers via the pending-model mechanics.
  if (method === "POST" && url === "/ken/model") {
    void readBody(req, res).then(async (raw) => {
      if (raw === null) return;
      let modelId: string | null;
      try {
        const parsed = (JSON.parse(raw) as { model?: string | null }).model;
        modelId = typeof parsed === "string" && parsed.trim() ? parsed.trim() : null;
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      // Same lock as POST /model, for the same reason: this retargets Ken's
      // chat session AND the autopilot reviewer, and `switchModel` on a
      // session mid-turn races the stream it is already consuming. The
      // footer picker is disabled to match; this is the enforcement.
      if (ctx.running || ctx.kenRunning || ctx.autopilotReviewing) {
        json(res, 409, { error: "cannot switch Ken's model while running" });
        return;
      }
      if (modelId === null) {
        // Clear the pin → follow GG Coder again, syncing both sessions back.
        ctx.kenModelOverride = null;
        await saveKenModelPref(ctx.cwd, null);
        const st = ctx.session.getState();
        await ctx.syncKenModel(st.provider, st.model);
        await ctx.syncKenAutoModel(st.provider, st.model);
        log("INFO", "app-sidecar", "ken model pin cleared — following GG", {
          provider: st.provider,
          model: st.model,
        });
      } else {
        const target = getModel(modelId);
        if (!target) {
          json(res, 404, { error: `unknown model: ${modelId}` });
          return;
        }
        // Ken and the autopilot reviewer run unwatched in the background, so
        // they never run on a model that spends real money.
        if (target.billing?.paid) {
          json(res, 400, {
            error: `${target.name} spends real money, so it's only for your main chat. Pick another model for Ken.`,
          });
          return;
        }
        ctx.kenModelOverride = { provider: target.provider, model: target.id };
        await saveKenModelPref(ctx.cwd, ctx.kenModelOverride);
        await ctx.syncKenModel(target.provider, target.id);
        await ctx.syncKenAutoModel(target.provider, target.id);
        log("INFO", "app-sidecar", "ken model pinned", {
          provider: target.provider,
          model: target.id,
        });
      }
      const payload = ctx.kenStatePayload();
      ctx.broadcast("ken_model_change", payload);
      json(res, 200, payload);
    });
    return true;
  }

  // Pending queued steering, for the composer's cancel affordance.
  if (method === "GET" && url === "/queued") {
    json(res, 200, { queued: ctx.session.listQueuedMessages() });
    return true;
  }

  // Cancel one pending queued message by id.
  if (method === "POST" && url === "/queued/cancel") {
    void readBody(req, res).then((raw) => {
      if (raw === null) return;
      const body = readQueuedId(raw, res);
      if (!body) return;
      const id = body.id as string;
      // `false` means it already drained into the run between render and
      // click. That is a race, not an error, so report it as a normal result
      // and let the client reconcile through the ordered event stream.
      const cancelled = ctx.session.cancelQueuedMessage(id);
      const queued = ctx.session.listQueuedMessages();
      ctx.broadcast("queued", {
        count: queued.length,
        messages: queued,
        ...(cancelled ? { cancelledId: id } : {}),
      });
      json(res, 200, { cancelled, queued });
      if (cancelled && queued.length) drainIfIdle(ctx);
    });
    return true;
  }

  // Switch a queued message between steering this turn and waiting for the next.
  if (method === "POST" && url === "/queued/mode") {
    void readBody(req, res).then((raw) => {
      if (raw === null) return;
      const body = readQueuedId(raw, res);
      if (!body) return;
      if (body.mode !== "steer" && body.mode !== "next") {
        json(res, 400, { error: "mode must be steer or next" });
        return;
      }
      if (
        body.model !== undefined ||
        body.confirmPaid !== undefined ||
        (body.edit !== undefined && body.mode !== "next")
      ) {
        json(res, 400, { error: "Model edits require Send next" });
        return;
      }
      const edit = body.edit === undefined ? undefined : parseQueuedNext(body.edit, res);
      if (edit === null) return;
      const id = body.id as string;
      const changed = edit
        ? ctx.session.setQueuedMessageMode(id, "next", { edit })
        : ctx.session.setQueuedMessageMode(id, body.mode);
      json(res, 200, { changed, queued: broadcastQueued(ctx) });
      if (edit && changed) drainIfIdle(ctx);
    });
    return true;
  }

  // Stop the run and start a fresh turn with this queued message first. The
  // run's own end (prompt route or autopilot) drains the queue as new turns.
  if (method === "POST" && url === "/queued/send-now") {
    void (async () => {
      const raw = await readBody(req, res);
      if (raw === null) return;
      const body = readQueuedId(raw, res);
      if (!body) return;
      const id = body.id as string;
      if (!ctx.session.setQueuedMessageMode(id, "next", { front: true })) {
        json(res, 200, { sent: false, queued: broadcastQueued(ctx) });
        return;
      }
      broadcastQueued(ctx);
      if (ctx.running || ctx.autopilotActive) {
        const { result } = await stopActiveRun(ctx, "send_now", { keepQueue: true });
        if (result.status === "failed") {
          json(res, 504, { error: "cancel_failed", reason: result.reason });
          return;
        }
      }
      // The run may have ended on its own just before the stop landed.
      if (!ctx.running && !ctx.autopilotActive) void ctx.runStrandedQueue();
      json(res, 200, { sent: true });
    })().catch((error) => {
      json(res, 500, { error: error instanceof Error ? error.message : String(error) });
    });
    return true;
  }

  if (method === "POST" && url === "/kill") {
    void readBody(req, res).then(async (raw) => {
      if (raw === null) return;
      let id: string;
      try {
        id = (JSON.parse(raw) as { id?: string }).id ?? "";
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      if (!id.trim()) {
        json(res, 400, { error: "missing task id" });
        return;
      }
      const message = await ctx.session.killBackgroundProcess(id);
      // Push the updated task list right away rather than waiting for the poll.
      ctx.broadcast("tasks", { tasks: ctx.session.listBackgroundProcesses() });
      json(res, 200, { message });
    });
    return true;
  }

  // Import a Claude Code / Codex / Cursor transcript into a resumable GG
  // Coder session. The importer never throws — it returns a typed failure so
  // the app can show the reason verbatim.
  if (method === "POST" && url === "/import-transcript") {
    void readBody(req, res).then(async (raw) => {
      if (raw === null) return;
      let body: { path?: string; cwd?: string };
      try {
        body = JSON.parse(raw) as { path?: string; cwd?: string };
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      const filePath = body.path?.trim();
      if (!filePath) {
        json(res, 400, { error: "missing transcript path" });
        return;
      }
      const result = await ctx.session.importForeignTranscript(filePath, {
        ...(body.cwd ? { cwd: body.cwd } : {}),
      });
      json(res, result.ok ? 200 : 400, result);
    });
    return true;
  }

  if (method === "POST" && url === "/thinking") {
    // The in-flight request already carries its reasoning config, so a
    // mid-run change cannot affect the turn the user is watching — it just
    // persists a level the footer then reports for a run that never used it.
    // Locked like POST /model; the footer button is disabled to match.
    queueSelection(ctx, req, res, async (raw) => {
      if (ctx.running || ctx.drainingStrandedQueue) {
        json(res, 409, { error: "cannot change reasoning level while running" });
        return;
      }
      const st = ctx.session.getState();
      const resolved = resolveThinkingRequest(
        st.provider,
        st.model,
        ctx.session.getThinkingLevel(),
        raw,
      );
      if (!resolved.ok) {
        json(res, 400, { error: resolved.error });
        return;
      }
      const next = resolved.level;
      ctx.session.setThinkingLevel(next);
      await ctx.session.recordThinkingLevel();
      await saveSelection(ctx, "thinking");
      const payload = {
        thinkingLevel: next ?? null,
        supportedThinkingLevels: getSupportedThinkingLevels(st.provider, st.model),
      };
      ctx.broadcast("thinking_change", payload);
      json(res, 200, payload);
    });
    return true;
  }

  if (method === "POST" && url === "/prewarm") {
    // Best-effort Anthropic cache prewarm on the composer's first keystroke.
    // Fire-and-forget: AgentSession.prewarm() applies its own gating (provider,
    // setting, history size, TTL, in-flight) and swallows request errors.
    if (!ctx.running) {
      void ctx.session.prewarm().catch((err: unknown) => {
        log("WARN", "app-sidecar", "prewarm failed", { err: String(err) });
      });
    }
    json(res, 202, { accepted: !ctx.running });
    return true;
  }

  if (method === "POST" && url === "/cancel") {
    void (async () => {
      const raw = await readBody(req, res);
      if (raw === null) return;
      const source = stopSource(raw);
      const { result, drained, draft } = await stopActiveRun(ctx, source);
      if (result.status === "failed") {
        ctx.broadcast("cancel_failed", {
          error: "cancel_failed",
          reason: result.reason,
          runState: ctx.runLifecycle.state,
        });
        json(res, 504, {
          error: "cancel_failed",
          reason: result.reason,
          runState: ctx.runLifecycle.state,
          drained,
          draft,
        });
        return;
      }
      json(res, 200, {
        cancelled: result.status === "cancelled",
        runState: ctx.runLifecycle.state,
        drained,
        draft,
      });
      // A goal the user stopped stays stopped: reopening it mustn't rerun
      // the turn they cancelled as if the app had crashed mid-work.
      const goal = ctx.goal;
      if (result.status === "cancelled" && goal) {
        void setGoalStopped(goal.dir, true, new Date())
          .then((updated) => {
            if (updated && ctx.goal?.dir === goal.dir)
              ctx.goal = { dir: goal.dir, record: updated };
          })
          .catch((err: unknown) =>
            log("WARN", "app-sidecar", "marking the goal stopped failed", {
              message: err instanceof Error ? err.message : String(err),
            }),
          );
      }
    })().catch((error) => {
      ctx.broadcast("cancel_failed", { error: "cancel_failed", runState: ctx.runLifecycle.state });
      json(res, 500, {
        error: "cancel_failed",
        message: error instanceof Error ? error.message : String(error),
        runState: ctx.runLifecycle.state,
      });
    });
    return true;
  }

  if (method === "POST" && url === "/new-session") {
    if (ctx.running || ctx.runClaim.active || ctx.autopilotActive) {
      json(res, 409, { error: "cannot start a new session while running" });
      return true;
    }
    void ctx.session
      .newSession()
      .then(async () => {
        if (ctx.mode === "chat") {
          await ctx.session.persistAppMarker("agent_handoff", { chatAgent: ctx.chatAgent });
        }
        ctx.deactivateApprovedPlan();
        ctx.injectedAutopilotPrompts = [];
        ctx.clearPendingPlan();
        // The new file comes along, so the sidebar matches this window to it at once.
        ctx.broadcast("session_reset", {
          sessionPath: ctx.session.getState().sessionPath || undefined,
        });
        // The new conversation's file, so a daemon restart reopens it.
        json(res, 200, { ok: true, sessionPath: ctx.session.getState().sessionPath ?? null });
      })
      .catch((err) => {
        json(res, 500, { error: err instanceof Error ? err.message : String(err) });
      });
    return true;
  }

  // Leave planning research out of the build context but keep it in the displayed conversation.
  if (method === "POST" && url === "/plan/accept") {
    void readBody(req, res).then(async (raw) => {
      if (raw === null) return;
      let planPath: string | undefined;
      try {
        planPath = (JSON.parse(raw) as { planPath?: string }).planPath || undefined;
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      if (ctx.running || ctx.runClaim.active) {
        json(res, 409, { error: "cannot accept a plan while the agent is running" });
        return;
      }
      // Manual accept, possibly racing Ken's autopilot plan review: the user
      // always wins. Bump the plan generation (invalidates any in-flight
      // review's verdict), stop the cycle, abort a mid-prompt review on the
      // kenAuto session, and clear the spinner — autopilot_ignored renders
      // nothing, so no stale "approve or reject" bubble ever lands. The
      // webview's follow-up "implement" /prompt arrives as a fresh turn
      // (resetting autopilotCancelled), so the implementation still gets its
      // normal post-run review; if it lands while the cycle is winding down
      // it queues and runStrandedQueue drains it as a fresh turn.
      ctx.clearPendingPlan();
      ctx.autopilotCancelled = true;
      ctx.kenAutoAbort.abort();
      ctx.kenAutoAbort = new AbortController();
      ctx.kenAutoSession?.setSignal(ctx.kenAutoAbort.signal);
      if (ctx.autopilotReviewing) {
        ctx.autopilotReviewing = false;
        ctx.broadcast("autopilot_ignored", {});
      }
      try {
        await ctx.session.newSession(true);
        ctx.injectedAutopilotPrompts = [];
        const planTotal = await ctx.activateApprovedPlan(planPath);
        // The build continues the planning conversation, so it keeps its title.
        // Its new file comes along too: without it the sidebar listed the
        // conversation twice until the run's end brought the file.
        ctx.broadcast("session_reset", {
          planTotal,
          sessionTitle: ctx.session.getSessionPreview() || undefined,
          sessionPath: ctx.session.getState().sessionPath || undefined,
        });
        ctx.broadcast("plan_progress", ctx.planProgressPayload());
        json(res, 200, { ok: true, planTotal });
      } catch (err) {
        json(res, 500, { error: err instanceof Error ? err.message : String(err) });
      }
    });
    return true;
  }

  return false;
}
