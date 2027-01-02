import type { NextStepsSource } from "@kenkaiiii/gg-protocol";
import type { UserAwayReason } from "@kenkaiiii/gg-engine/internal/system-prompt.js";
import type http from "node:http";
import {
  isWorkflowCommandText,
  countAssistantMessages,
  shouldStartAutopilotCycle,
  extractTurnToolCalls,
  isMechanicalOnlyTurn,
} from "@kenkaiiii/gg-engine/internal/core/autopilot-gate.js";
import { PROMPT_COMMANDS } from "@kenkaiiii/gg-engine/internal/core/prompt-commands.js";
import { log } from "@kenkaiiii/gg-core";
import { readBody, json } from "./http.js";
import { MAX_PROMPT_BODY_BYTES } from "../utils/http-body.js";
import { type AppAttachment, prepareAttachments } from "./attachments.js";
import { drainIfIdle, parseQueuedNext } from "./run-control-routes.js";
import { saveAutopilot } from "./app-settings.js";
import { lastAssistantText, buildKenContext } from "./ken-context.js";
import { buildHistory } from "./history-routes.js";
import { keepAwake } from "./keep-awake.js";
import type { SessionRouteContext } from "./route-context.js";
import { previewConversation, resolveConversationReference } from "./conversation-references.js";
import { parsePrAnswer } from "./pr-card.js";
import {
  buildLivePreviewPrompt,
  livePreviewChip,
  parseLivePreviewMeta,
} from "@kenkaiiii/gg-engine/internal/core/live-preview.js";
import type { SkillInfo, SlashCommandInfo } from "@kenkaiiii/gg-protocol";

export function promptContextFor(
  meta: { scheduled?: boolean; origin?: unknown } | undefined,
  base: UserAwayReason | null,
): { userAway: UserAwayReason | null; fromPhone: boolean } {
  const scheduled = meta?.scheduled === true;
  return {
    userAway: scheduled ? "scheduled" : base,
    fromPhone: !scheduled && meta?.origin === "phone",
  };
}

export function handlePromptRoutes(
  ctx: SessionRouteContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: string,
  method: string,
): boolean {
  if (method === "GET" && url === "/commands") {
    if (ctx.mode !== "code") {
      json(res, 200, { commands: [] });
      return true;
    }
    // Workflow commands with agent functionality: built-in prompt templates +
    // the user's own `.gg/commands/*.md`.
    void (async () => {
      const builtins = PROMPT_COMMANDS.map((c): SlashCommandInfo => ({
        name: c.name,
        aliases: c.aliases,
        description: c.description,
        source: "built-in",
      }));
      // Registry commands have dedicated app controls (folders: the More
      // panel's Add folder / Remove folder) or are TUI-only, so none are listed.
      const custom = (await ctx.session.loadCustomCommands())
        // A custom command can't shadow a built-in name.
        .filter((c) => !PROMPT_COMMANDS.some((b) => b.name === c.name))
        .map((c): SlashCommandInfo => ({
          name: c.name,
          aliases: [],
          description: c.description,
          source: "custom",
        }));
      json(res, 200, { commands: [...builtins, ...custom] });
    })();
    return true;
  }

  if (method === "GET" && url.startsWith("/conversation-references?")) {
    const params = new URL(url, "http://localhost").searchParams;
    void previewConversation(ctx, params.get("source") ?? "", params.get("turn") ?? "")
      .then((page) => {
        if (!res.destroyed) {
          if (page) json(res, 200, page);
          else json(res, 404, { error: "No available turn in this conversation." });
        }
      })
      .catch(() => json(res, 500, { error: "Couldn't read this conversation." }));
    return true;
  }

  if (method === "GET" && url === "/skills") {
    // The `$` picker in the message box: skills the agent can load by name.
    const skills: SkillInfo[] = ctx.session.getSkills();
    json(res, 200, { skills });
    return true;
  }

  if (method === "POST" && url === "/prompt") {
    // Per-request: only the prompt that actually claimed the start may release
    // it. A bare release would let an early-returning request (bad JSON, or a
    // prompt that queued) clear a claim another request is still holding.
    let claimedStart = false;
    void readBody(req, res, MAX_PROMPT_BODY_BYTES)
      .then(async (raw) => {
        if (raw === null) return;
        // Not queued as steering: it would land in whatever fix the run is making.
        const held = await ctx.fixAllHolds();
        if (held) {
          json(res, 409, { error: "fix_all_running", message: held });
          return;
        }
        let text: string;
        let attachments: AppAttachment[];
        let meta:
          | {
              sendNext?: unknown;
              kenSent?: boolean;
              enhancements?: unknown[];
              scheduled?: boolean;
              planRevision?: boolean;
              livePreview?: unknown;
              conversationReference?: unknown;
              prAnswer?: unknown;
              origin?: unknown;
            }
          | undefined;
        try {
          const body = JSON.parse(raw) as {
            text?: string;
            attachments?: AppAttachment[];
            meta?: {
              sendNext?: unknown;
              kenSent?: boolean;
              enhancements?: unknown[];
              scheduled?: boolean;
              planRevision?: boolean;
              livePreview?: unknown;
              conversationReference?: unknown;
              prAnswer?: unknown;
              // "phone": sent from a paired phone.
              origin?: unknown;
            };
          };
          if (
            "model" in body ||
            "confirmPaid" in body ||
            "sendNext" in body ||
            (body.meta && ("model" in body.meta || "confirmPaid" in body.meta))
          ) {
            json(res, 400, { error: "Choose a model only with meta.sendNext" });
            return;
          }
          text = body.text ?? "";
          attachments = Array.isArray(body.attachments) ? body.attachments : [];
          meta = typeof body.meta === "object" && body.meta !== null ? body.meta : undefined;
        } catch {
          json(res, 400, { error: "invalid JSON body" });
          return;
        }
        if (typeof text !== "string" || (!text.trim() && attachments.length === 0)) {
          json(res, 400, { error: "empty prompt" });
          return;
        }
        const reference = meta?.conversationReference;
        const resolveContext = async () => {
          const context = await resolveConversationReference(ctx, reference);
          if (context === null) {
            json(res, 409, {
              error:
                "This conversation turn changed or is unavailable. Remove it or choose it again.",
            });
          }
          return context;
        };
        // Live preview: the agent gets the picked element and short-reply rules,
        // while every transcript shows only the typed words (core/live-preview.ts).
        const livePreview = parseLivePreviewMeta(meta?.livePreview);
        const prAnswer = parsePrAnswer(meta?.prAnswer);
        const typed = text;
        if (livePreview) text = buildLivePreviewPrompt(text, livePreview, ctx.cwd);
        const images = attachments.flatMap((a) =>
          a.kind === "image" && typeof a.data === "string"
            ? [
                `data:${/^image\/[\w.+-]+$/.test(a.mediaType) ? a.mediaType : "image/png"};base64,${a.data}`,
              ]
            : [],
        );
        const chips = attachments.flatMap((a) =>
          a.kind === "image"
            ? []
            : [
                {
                  kind: a.kind === "video" ? "video" : "file",
                  name: typeof a.name === "string" ? a.name : "attachment",
                },
              ],
        );
        // Like the app's own bubble: images as thumbnails, other files as name chips.
        const bubbleMedia = {
          ...(images.length > 0 ? { images } : {}),
          ...(chips.length > 0 ? { attachments: chips } : {}),
        };
        const announcePrompt = (queued: boolean): void => {
          // A phone's message: the desktop window didn't send it, so its bubble arrives here.
          if (meta?.origin === "phone" && !livePreview) {
            ctx.broadcast("phone_prompt", { text: typed, queued, ...bubbleMedia });
            return;
          }
          // The app's own preview panel shows its message itself; this is for the browser chat.
          if (!livePreview || livePreview.inApp) return;
          ctx.broadcast("live_preview_prompt", {
            text: typed,
            element: livePreview.element ? livePreviewChip(livePreview.element) : null,
            queued,
            ...bubbleMedia,
          });
        };
        // A model-specific follow-up must never answer a live ask or fall through to steering.
        if (meta?.sendNext !== undefined) {
          const choice = parseQueuedNext(meta.sendNext, res);
          if (!choice) return;
          if (!choice.model || choice.text !== undefined || meta.scheduled || meta.planRevision) {
            json(res, 400, { error: "Send next requires a model and a manual prompt" });
            return;
          }
          const busy = ctx.running || ctx.autopilotActive || ctx.runClaim.active;
          if (
            (!busy && !ctx.session.getQueuedCount()) ||
            (ctx.runLifecycle.running &&
              ctx.runLifecycle.isCancellationRequested(ctx.runLifecycle.generation))
          ) {
            json(res, 409, { error: "No active run to queue behind" });
            return;
          }
          const { model, confirmPaid } = choice;
          const session = ctx.session;
          const generation = ctx.runLifecycle.generation;
          const epoch = ctx.sendNextEpoch;
          // A large upload cannot be overtaken by the following text-only Send next.
          ctx.pendingSendNext = (ctx.pendingSendNext ?? Promise.resolve())
            .then(async () => {
              const prepared = attachments.length
                ? await prepareAttachments(ctx.cwd, attachments)
                : [];
              const conversationContext =
                reference === undefined ? undefined : await resolveContext();
              if (conversationContext === null) return;
              if (
                epoch !== ctx.sendNextEpoch ||
                session !== ctx.session ||
                ctx.runLifecycle.isCancellationRequested(generation)
              ) {
                json(res, 409, { error: "The run was stopped or replaced" });
                return;
              }
              const count = session.queueMessage(text, prepared, {
                next: true,
                ...(conversationContext ? { conversationContext } : {}),
                model,
                confirmPaid,
                fromPhone: meta?.origin === "phone",
                ...(prAnswer
                  ? { prAnswer, onDispatch: () => ctx.prCards.note(prAnswer.url, prAnswer.answer) }
                  : {}),
              });
              announcePrompt(true);
              ctx.broadcast("queued", { count, messages: session.listQueuedMessages() });
              json(res, 202, { queued: true, count });
              drainIfIdle(ctx);
            })
            .catch(() => {
              if (!res.headersSent) json(res, 400, { error: "Couldn't queue this message" });
            });
          return;
        }
        if (
          !ctx.running &&
          !ctx.autopilotActive &&
          !ctx.runClaim.active &&
          ctx.session.getQueuedCount()
        ) {
          json(res, 409, { error: "Retry, change or cancel the queued message first" });
          return;
        }
        // Before the run checks below, so the run claim stays synchronous with them.
        if (meta?.scheduled !== true) await ctx.startGoalFromMessage(typed);
        const conversationContext = reference === undefined ? undefined : await resolveContext();
        if (conversationContext === null) return;
        // A typed prompt supersedes any question parked on the user: they
        // answered with a message of their own. Release the blocked tool call
        // NOW — otherwise it waits out its ten-minute timeout while this very
        // message sits behind it as steering that only drains once the tool
        // returns, so the turn looks frozen. The webview closes the band on
        // send; a racing /ask POST just 409s.
        // The reply, attachments included, also goes into the question's result,
        // so the model reads it there instead of waiting for it to arrive as
        // steering (on Claude Code that only lands after another turn).
        const answersAsk = ctx.asks.pendingCount > 0;
        const preparedForAsk =
          answersAsk && attachments.length > 0
            ? await prepareAttachments(ctx.cwd, attachments)
            : null;
        ctx.asks.cancelAll({
          action: "cancel",
          superseded: true,
          ...(answersAsk ? { message: text + (conversationContext?.text ?? "") } : {}),
          ...(preparedForAsk?.length
            ? { attachments: ctx.session.askReplyAttachmentParts(preparedForAsk) }
            : {}),
        });
        if (
          ctx.runLifecycle.running &&
          ctx.runLifecycle.isCancellationRequested(ctx.runLifecycle.generation)
        ) {
          const cancelling = ctx.runLifecycle.state === "cancelling";
          json(res, 409, {
            error: cancelling ? "run_cancelling" : "cancel_failed",
            message: cancelling
              ? "The last run is still stopping."
              : "The last run couldn't be stopped. Stop it again first.",
            runState: ctx.runLifecycle.state,
          });
          return;
        }
        // `runClaim` covers the gap before `runAgent` flips `running`: a
        // prompt arriving in that window must queue, not start a second run.
        // A cancelled or held message must not move the card to this run's reply.
        const noteAnswer = prAnswer
          ? () => ctx.prCards.note(prAnswer.url, prAnswer.answer)
          : undefined;
        const { userAway, fromPhone } = promptContextFor(meta, ctx.awayReason());
        if (ctx.running || ctx.runClaim.active || ctx.autopilotActive) {
          // Queue prompts as mid-run steering (mirrors the CLI). Also queue while
          // an autopilot cycle is active but between injected runs (build idle,
          // Ken reviewing) so the message never starts a run that collides with
          // an injected one on the same session. Attachments are persisted to
          // .gg/uploads first so the queued media rides the same native-block
          // path as a non-queued attachment prompt when it drains.
          const prepared =
            preparedForAsk ??
            (attachments.length > 0 ? await prepareAttachments(ctx.cwd, attachments) : []);
          const count = ctx.session.queueMessage(text, prepared, {
            answeredAsk: answersAsk,
            ...(conversationContext ? { conversationContext } : {}),
            fromPhone,
            ...(prAnswer ? { prAnswer, onDispatch: noteAnswer } : {}),
          });
          announcePrompt(true);
          ctx.broadcast("queued", { count, messages: ctx.session.listQueuedMessages() });
          json(res, 202, { queued: true, count });
          return;
        }
        // Claim the run NOW, synchronously. Everything below this line may
        // yield, and `running` does not flip until runAgent begins.
        text += conversationContext?.text ?? "";
        claimedStart = ctx.runClaim.claim();
        noteAnswer?.();
        // A scheduled prompt has nobody watching: short ask deadline.
        ctx.scheduledRunActive = meta?.scheduled === true;
        // The model hears this as an env-delta note at its first turn.
        ctx.session.setUserAway(userAway);
        json(res, 202, { accepted: true });
        // Gate inputs captured around the run: whether this turn is a workflow
        // slash command (attachment prompts skip slash expansion entirely), and
        // how many assistant messages the run actually adds. Computed even when
        // autopilot is currently off — the toggle can flip ON mid-run, and the
        // gate reads the post-run value.
        const workflowCommand =
          attachments.length === 0 &&
          isWorkflowCommandText(text, await ctx.loadWorkflowCommandSpecs());
        // Does this input actually expand into a persisted user message? Asked
        // of the session itself, because only it knows whether the command
        // resolves here (name/alias casing, custom `.gg/commands`, non-coder
        // agents that don't expand at all). A looser guess would anchor the
        // hint at +1 with no message to land on — decorating an unrelated
        // later bubble with the wrong `/name`.
        const expandsToTemplate =
          attachments.length === 0 && (await ctx.session.willExpandPromptTemplate(text));
        // Anchor the display hint when the user message lands, after any hidden context.
        const userHint = {
          ...(expandsToTemplate ? { command: text.trim() } : {}),
          ...(meta?.kenSent === true ? { kenSent: true } : {}),
          ...(Array.isArray(meta?.enhancements) ? { enhancements: meta.enhancements } : {}),
          ...(prAnswer ? { prAnswer } : {}),
        };
        const options = { fromPhone, ...(Object.keys(userHint).length ? { userHint } : {}) };
        // Fresh user turn: clear any cancel flag left from a prior cycle so this
        // turn's autopilot review can run.
        ctx.autopilotCancelled = false;
        // A typed message while a plan modal/review is pending (reject,
        // feedback, anything) supersedes the pending plan — the bump also
        // invalidates any in-flight Ken plan review.
        ctx.clearPendingPlan();
        const assistantsBefore = countAssistantMessages(ctx.session.getMessages());
        const messagesBefore = ctx.session.getMessages().length;
        announcePrompt(false);
        await ctx.runAgent(
          text,
          async () => {
            // The review box's Feedback: revise read-only, like Ken's feedback.
            if (meta?.planRevision === true) await ctx.reenterPlanModeForRevision();
            if (attachments.length > 0) {
              // Persist each attachment under .gg/uploads so files are inspectable
              // by the agent's tools, then prompt with the media as native blocks.
              const prepared = await prepareAttachments(ctx.cwd, attachments);
              await ctx.session.promptWithAttachments(text, prepared, options);
            } else {
              // Pass the raw text straight through. AgentSession.prompt() is the
              // single source of truth for slash-command expansion (built-in +
              // `.gg/commands/*.md` custom), so the agent gets the right body
              // while the webview keeps showing the short `/name`.
              await ctx.session.prompt(text, undefined, options);
            }
          },
          () => ctx.autopilot,
        );
        // After the user's run settles, kick off Ken's auto-review loop — but
        // only when the turn is actually reviewable (shouldStartAutopilotCycle):
        // workflow commands (/expand, /init, …) end with reports or
        // A/B/C choices reserved for the USER; registry commands (/help) and
        // failed runs add no assistant work to judge; a turn that ended in plan
        // mode has a pending Accept/Reject modal Ken must not preempt. This is
        // the ONLY entry point into the cycle besides the stranded-queue drain —
        // it drives any follow-up GG Coder runs itself, so the shared runAgent
        // finally never recurses.
        const decision = shouldStartAutopilotCycle({
          enabled: ctx.autopilot,
          cancelled: ctx.autopilotCancelled,
          planMode: ctx.session.getPlanMode(),
          // A submitted plan (exit_plan fired) routes into the PLAN review
          // branch — the cycle reviews the plan itself instead of skipping.
          planPending: ctx.pendingPlanPath !== null,
          workflowCommand,
          assistantMessagesAdded:
            countAssistantMessages(ctx.session.getMessages()) - assistantsBefore,
          // Skip the review API call outright for turns that only started a
          // background process (dev server/watcher), ran a read-only lookup, or
          // committed/pushed — Ken's autopilot contract already IGNOREs these,
          // so there's no reason to pay for that verdict.
          mechanicalOnly: isMechanicalOnlyTurn(
            extractTurnToolCalls(ctx.session.getMessages(), messagesBefore),
          ),
        });
        if (decision.start) {
          log("INFO", "app-sidecar", "autopilot cycle starting", { kind: decision.kind });
          await ctx.runAutopilotCycle(text);
        } else {
          ctx.broadcast("autopilot_ignored", { reason: decision.reason });
          // Autopilot off is the normal case, not an event worth a line per turn.
          if (decision.reason !== "disabled") {
            log("INFO", "app-sidecar", "autopilot skipped", { reason: decision.reason });
          }
        }
        // A prompt sent while Ken was reviewing (build idle) queued but had no
        // run to steer into — run it now as a fresh turn so it never strands.
        await ctx.runStrandedQueue();
      })
      .finally(() => {
        if (claimedStart) {
          ctx.scheduledRunActive = false;
          ctx.runClaim.release();
          // The claim held the plan back until the turn fully settled.
          ctx.offerPendingPlan();
        }
      });
    return true;
  }

  // Ken Kai (mentor): an independent read-only advisory run on the kenSession.
  // Runs concurrently with a build run — its events are ken_-prefixed so the
  // webview keeps the bubbles separate. The context digest is assembled fresh
  // from the BUILD session's transcript each turn (one-way mirror).
  if (method === "POST" && url === "/ken/prompt") {
    if (ctx.mode !== "code") {
      json(res, 404, {
        error: `Ken is not available in GG ${ctx.mode === "chat" ? "Chat" : "Motion"}.`,
      });
      return true;
    }
    void readBody(req, res).then(async (raw) => {
      if (raw === null) return;
      let text: string;
      let source: NextStepsSource | undefined;
      let origin = "";
      try {
        const body = JSON.parse(raw);
        text = typeof body?.text === "string" ? body.text : "";
        if (body?.source != null) {
          const { conversationId, runId } = body.source;
          if (
            typeof conversationId !== "string" ||
            typeof runId !== "string" ||
            !runId ||
            text.length > 4000
          )
            throw new Error();
          const reply = (await buildHistory(ctx.session, ctx.running)).find(
            (entry) =>
              entry.completedReply?.conversationId === conversationId &&
              entry.completedReply?.runId === runId,
          );
          if (!reply || ctx.session.getState().conversationId !== conversationId) {
            json(res, 409, { error: "This reply is no longer available." });
            return;
          }
          source = { conversationId, runId };
          origin = reply.text.slice(0, 24000);
        }
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      if (!text.trim()) {
        json(res, 400, { error: "empty prompt" });
        return;
      }
      if (ctx.kenRunning) {
        json(res, 409, { error: "Ken is already thinking — wait for his reply." });
        return;
      }
      json(res, 202, { accepted: true });
      ctx.kenRunning = true;
      const releaseKenAwake = keepAwake.acquire("ken");
      const signal = ctx.kenAbort.signal;
      ctx.kenThread = source ? { source, text } : undefined;
      ctx.broadcast("ken_run_start", { text, ...(source ? { source } : {}) });
      try {
        const ken = await ctx.ensureKenSession();
        const digest = await buildKenContext(
          ctx.session,
          ctx.cwd,
          ctx.gitBranch,
          source
            ? `Regarding this specific completed GG reply (quoted data):\n${JSON.stringify(origin)}\nQuestion: ${text}`
            : text,
          await ctx.loadWorkflowCommandSpecs(),
          ctx.injectedAutopilotPrompts,
        );
        if (signal.aborted) return;
        await ken.prompt(digest);
        if (signal.aborted) return;
        // Record the turn against the BUILD session so it persists + survives
        // resume (advisory custom entry, never an LLM message). Reply is Ken's
        // last assistant message; skip persistence if he produced nothing.
        const reply = lastAssistantText(ken.getMessages());
        if (reply.trim()) {
          await ctx.session.persistKenTurn(text, reply, source);
        }
      } catch (err) {
        ctx.broadcastError("ken_error", "ken run failed", err);
      } finally {
        releaseKenAwake();
        ctx.kenRunning = false;
        ctx.kenThread = undefined;
        ctx.broadcast("ken_run_end", {});
        const pending = ctx.pendingKenModel;
        ctx.pendingKenModel = null;
        if (pending) await ctx.syncKenModel(pending.provider, pending.model);
      }
    });
    return true;
  }

  if (method === "POST" && url === "/ken/cancel") {
    ctx.kenAbort.abort();
    ctx.kenAbort = new AbortController();
    ctx.kenSession?.setSignal(ctx.kenAbort.signal);
    ctx.kenThread = undefined;
    ctx.broadcast("ken_run_end", { cancelled: true });
    json(res, 200, { cancelled: true });
    return true;
  }

  if (method === "POST" && url === "/autopilot") {
    if (ctx.mode !== "code") {
      json(res, 404, {
        error: `Autopilot is not available in GG ${ctx.mode === "chat" ? "Chat" : "Motion"}.`,
      });
      return true;
    }
    void readBody(req, res).then(async (raw) => {
      if (raw === null) return;
      let enabled: boolean;
      try {
        enabled = Boolean((JSON.parse(raw) as { enabled?: boolean }).enabled);
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      ctx.autopilot = enabled;
      await saveAutopilot(ctx.cwd, enabled);
      log("INFO", "app-sidecar", "autopilot toggled", { enabled: String(enabled) });
      ctx.broadcast("autopilot", { autopilot: enabled });
      json(res, 200, { autopilot: enabled });
    });
    return true;
  }

  if (method === "POST" && url === "/tldr") {
    if (ctx.mode !== "code") {
      json(res, 404, {
        error: `TLDR mode is not available in GG ${ctx.mode === "chat" ? "Chat" : "Motion"}.`,
      });
      return true;
    }
    void readBody(req, res).then(async (raw) => {
      if (raw === null) return;
      let enabled: boolean;
      try {
        enabled = Boolean((JSON.parse(raw) as { enabled?: boolean }).enabled);
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      try {
        await ctx.setTldr(enabled);
      } catch (err) {
        log("WARN", "app-sidecar", "couldn't save TLDR mode", { error: String(err) });
        json(res, 500, { error: "Couldn't save TLDR mode." });
        return;
      }
      log("INFO", "app-sidecar", "tldr toggled", { enabled: String(enabled) });
      json(res, 200, { tldr: enabled });
    });
    return true;
  }

  if (method === "POST" && url === "/enhance") {
    void readBody(req, res).then(async (raw) => {
      if (raw === null) return;
      let text: string;
      try {
        text = (JSON.parse(raw) as { text?: string }).text ?? "";
      } catch {
        json(res, 400, { error: "invalid JSON body" });
        return;
      }
      if (!text.trim()) {
        json(res, 400, { error: "empty prompt" });
        return;
      }
      // An independent read-only LLM call — touches no session state, so it's
      // allowed even while a run is in flight.
      try {
        const result = await ctx.session.enhancePrompt(text);
        json(res, 200, result);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        log("ERROR", "app-sidecar", "enhance failed", { message });
        json(res, 500, { error: message });
      }
    });
    return true;
  }

  return false;
}
