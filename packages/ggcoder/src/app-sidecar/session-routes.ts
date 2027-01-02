import type http from "node:http";
import type { SessionPreviewProgress } from "@kenkaiiii/gg-protocol";
import { getSupportedThinkingLevels } from "@kenkaiiii/gg-core";
import {
  goalNeedsKickoff,
  goalPhase,
  goalWasInterrupted,
} from "@kenkaiiii/gg-engine/internal/core/goals-store.js";
import { goalRunningElsewhere } from "@kenkaiiii/gg-engine/internal/core/goal-run-marker.js";
import { goalCritterPick } from "../goals-agent/goals-agent.js";
import { json } from "./http.js";
import type { SseClient } from "./session-types.js";
import type { SessionRouteContext } from "./route-context.js";

/**
 * The app needs to know a code window is a goal (title, back navigation,
 * automatic first reply). Null for every ordinary session. Shared by GET
 * /state and the events stream's "ready" frame, which the app swaps its
 * whole state for on every (re)connect.
 */
function goalStatePayload(ctx: SessionRouteContext) {
  const goal = ctx.goal;
  if (!goal) return null;
  return {
    id: goal.record.id,
    name: goal.record.name,
    needsKickoff: goalNeedsKickoff(goal.record, ctx.session.getMessages()),
    phase: goalPhase(goal.record),
    paused: Boolean(goal.record.pausedAt),
    // Started, not paused, and cut off mid-work: the app asks it to carry on.
    // Not while another process is running it: resuming would start a
    // second coordinator on the same goal.
    needsResume:
      goalWasInterrupted(goal.record, ctx.session.getMessages(), ctx.session.listSubAgents()) &&
      !goalRunningElsewhere(goal.dir),
    instructions: goal.record.instructions ?? "",
    context: goal.record.context,
    // The workers' pinned model; null: they follow GG Goals' model.
    critterModel: goalCritterPick(goal.record)?.model ?? null,
  };
}

/**
 * What the app otherwise learns only from live events: a window that switches
 * back to a session (or reconnects) would show 0% context, no plan steps and
 * no queued messages until the next turn.
 */
export function resumeExtras(ctx: SessionRouteContext) {
  return {
    contextTokens: ctx.session.getContextUsage().used,
    planProgress: ctx.planProgressPayload(),
    runProgress: ctx.runProgress(),
    lastRunOutcome: ctx.running ? undefined : ctx.lastRunOutcome,
    ...ctx.liveRun(),
    kenRunning: ctx.kenRunning,
    ...(ctx.kenRunning && ctx.kenThread ? { kenThread: ctx.kenThread } : {}),
    queued: { count: ctx.session.getQueuedCount(), messages: ctx.session.listQueuedMessages(true) },
  };
}

export function previewProgress(ctx: SessionRouteContext): SessionPreviewProgress | undefined {
  if (ctx.mode !== "code" || ctx.goal || !ctx.running || ctx.runLifecycle.state === "cancelling")
    return undefined;
  if (ctx.pendingPlanPath || ctx.asks.openPrompts().some((ask) => !ask.deferred)) return undefined;
  const runProgress = ctx.runProgress();
  return runProgress ? { runProgress, planProgress: ctx.planProgressPayload() } : undefined;
}

export function handleSessionRoutes(
  ctx: SessionRouteContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: string,
  method: string,
): boolean {
  if (method === "GET" && url === "/state") {
    const st = ctx.session.getState();
    json(res, 200, {
      ...st,
      mode: ctx.mode,
      chatAgent: ctx.chatAgent,
      // A chat window is titled by its first prompt; compaction can drop it from history.
      sessionTitle: ctx.session.getSessionPreview() || undefined,
      goal: goalStatePayload(ctx),
      // Skills the safety scan kept out; the app shows each once (toast).
      blockedSkills: ctx.session.getBlockedSkills(),
      installedThreats: ctx.session
        .getInstalledThreats()
        .map(({ key, message }) => ({ key, message })),
      // Questions still waiting on the user, for a window rebuilding its
      // transcript (history has the tool call, not the open card).
      openAskPrompts: ctx.asks.openPrompts(),
      // The user's own commands still waiting to reach the agent with their
      // next message (a reopened window shows them as pending).
      pendingShellRuns: ctx.session.getPendingUserShellRunIds(),
      ...resumeExtras(ctx),
      running: ctx.running,
      runState: ctx.runLifecycle.state,
      // As on `ready`: a window opening this session puts these back too.
      reviewPending: ctx.autopilotActive,
      pendingPlan: ctx.pendingPlanForHuman(-1),
      ready: true,
      thinkingLevel: ctx.session.getThinkingLevel() ?? null,
      supportedThinkingLevels: getSupportedThinkingLevels(st.provider, st.model),
      autopilot: ctx.autopilot,
      tldr: ctx.tldr,
      ...ctx.kenStatePayload(),
      ...ctx.footerExtras(),
    });
    return true;
  }

  if (method === "GET" && url === "/memories") {
    void ctx.memoryStore
      .snapshot()
      .then((snapshot) => json(res, 200, snapshot))
      .catch((error) => {
        json(res, 500, { error: error instanceof Error ? error.message : String(error) });
      });
    return true;
  }

  if (method === "DELETE" && url.startsWith("/memories/")) {
    const id = decodeURIComponent(url.slice("/memories/".length));
    if (!id) {
      json(res, 400, { error: "memory id is required" });
      return true;
    }
    void ctx.memoryStore
      .forget(id)
      .then(() => ctx.memoryStore.snapshot())
      .then((snapshot) => json(res, 200, snapshot))
      .catch((error) => {
        json(res, 500, { error: error instanceof Error ? error.message : String(error) });
      });
    return true;
  }

  if (method === "GET" && url === "/jiwa") {
    void ctx.jiwaStore
      .snapshot()
      .then((snapshot) => json(res, 200, snapshot))
      .catch((error) => {
        json(res, 500, { error: error instanceof Error ? error.message : String(error) });
      });
    return true;
  }

  if (method === "DELETE" && url.startsWith("/jiwa/")) {
    const id = decodeURIComponent(url.slice("/jiwa/".length));
    if (!id) {
      json(res, 400, { error: "Jiwa entry id is required" });
      return true;
    }
    void ctx.jiwaStore
      .forget(id)
      .then(() => ctx.jiwaStore.snapshot())
      .then((snapshot) => json(res, 200, snapshot))
      .catch((error) => {
        json(res, 500, { error: error instanceof Error ? error.message : String(error) });
      });
    return true;
  }
  if (method === "GET" && (url === "/events" || url.startsWith("/events?"))) {
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    res.write(`retry: 1000\n\n`);
    const client: SseClient = { id: ++ctx.clientSeq, res };
    ctx.clients.add(client);
    const st = ctx.session.getState();
    res.write(
      `data: ${JSON.stringify({
        type: "ready",
        data: {
          ...st,
          mode: ctx.mode,
          chatAgent: ctx.chatAgent,
          sessionTitle: ctx.session.getSessionPreview() || undefined,
          // The app replaces its state with this on every (re)connect: a goal
          // window must stay a goal (live bug: after a daemon restart it fell
          // back to a plain project screen).
          goal: goalStatePayload(ctx),
          // Skills the safety scan kept out; the app shows each once (toast).
          blockedSkills: ctx.session.getBlockedSkills(),
          installedThreats: ctx.session
            .getInstalledThreats()
            .map(({ key, message }) => ({ key, message })),
          // The questions this daemon can still take an answer to. After a
          // daemon restart the app's open cards belong to a run that died;
          // it closes any not listed here instead of leaving a dead button.
          openAsks: ctx.asks.openIds(),
          // And the questions themselves: a reloaded window lost its cards
          // while the agent still waits on one.
          openAskPrompts: ctx.asks.openPrompts(),
          // The user's own commands still waiting to reach the agent with their
          // next message (a reopened window shows them as pending).
          pendingShellRuns: ctx.session.getPendingUserShellRunIds(),
          ...resumeExtras(ctx),
          running: ctx.running,
          reviewPending: ctx.autopilotActive,
          // A reconnecting window (reload/reopen) re-opens the review box for
          // a plan still waiting on the user, regardless of earlier offers.
          pendingPlan: ctx.pendingPlanForHuman(-1),
          runState: ctx.runLifecycle.state,
          thinkingLevel: ctx.session.getThinkingLevel() ?? null,
          supportedThinkingLevels: getSupportedThinkingLevels(st.provider, st.model),
          autopilot: ctx.autopilot,
          tldr: ctx.tldr,
          ...ctx.kenStatePayload(),
          ...ctx.footerExtras(),
        },
      })}\n\n`,
    );
    const keepAlive = setInterval(() => res.write(`: ping\n\n`), 15000);
    req.on("close", () => {
      clearInterval(keepAlive);
      ctx.clients.delete(client);
    });
    return true;
  }

  return false;
}
