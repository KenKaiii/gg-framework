import type { Proof } from "@kenkaiiii/gg-protocol";
import { sendProofToTelegram } from "@kenkaiiii/gg-engine/internal/core/proof-telegram.js";
import fs from "node:fs/promises";
import path from "node:path";
import type { Provider, ThinkingLevel } from "@kenkaiiii/gg-ai";
import {
  AgentSession,
  paidModelRefusal,
} from "@kenkaiiii/gg-engine/internal/core/agent-session.js";
import { isAbortError } from "@kenkaiiii/gg-agent";
import {
  TelegramBot,
  type TelegramMessage,
  type TelegramVoiceMessage,
} from "@kenkaiiii/gg-engine/internal/core/telegram.js";
import {
  transcribeVoice,
  isModelLoaded,
  setProgressCallback,
} from "@kenkaiiii/gg-engine/internal/core/voice-transcriber.js";
import chalk from "chalk";
import { formatUserError } from "../utils/error-handler.js";
import { log, closeLogger, MODELS, getContextWindow, getListedModels } from "@kenkaiiii/gg-core";
import { installTerminationHandlers } from "@kenkaiiii/gg-engine/internal/core/shutdown.js";
import { getAppPaths } from "@kenkaiiii/gg-engine/internal/config.js";
import { estimateConversationTokens } from "@kenkaiiii/gg-engine/internal/core/compaction/token-estimator.js";
import { PROMPT_COMMANDS } from "@kenkaiiii/gg-engine/internal/core/prompt-commands.js";
import { loadCustomCommands } from "@kenkaiiii/gg-engine/internal/core/custom-commands.js";
import { renderLogoBlock } from "../cli/shared.js";
import { verifyBotToken } from "@kenkaiiii/gg-engine/internal/core/telegram-config.js";

export interface ServeModeOptions {
  provider: Provider;
  model: string;
  cwd: string;
  version: string;
  thinkingLevel?: ThinkingLevel;
  telegram: {
    botToken: string;
    userId: number;
  };
  /**
   * Embedded mode (desktop app): skip the terminal banner/console output and
   * don't register process signal handlers — the host process owns those. The
   * bot polls in the background and the caller stops it via the returned
   * controller. Defaults to false (the CLI's blocking, banner-printing flow).
   */
  embedded?: boolean;
}

/** Handle for an embedded serve session: stop polling + dispose all sessions. */
export interface ServeController {
  stop: () => Promise<void>;
}

// ── Serve Config ───────────────────────────────────────────
// Maps Telegram chatId → project path. Stored at ~/.gg/serve.json.
// DMs use chatId of the private chat. Groups use the group chatId.

interface ServeConfig {
  chats: Record<string, string>; // chatId (as string) → absolute path
}

function getConfigPath(): string {
  return path.join(getAppPaths().agentDir, "serve.json");
}

async function loadConfig(): Promise<ServeConfig> {
  try {
    const content = await fs.readFile(getConfigPath(), "utf-8");
    const raw = JSON.parse(content) as ServeConfig;
    return { chats: raw.chats ?? {} };
  } catch {
    return { chats: {} };
  }
}

async function saveConfig(config: ServeConfig): Promise<void> {
  const configPath = getConfigPath();
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  await fs.writeFile(configPath, JSON.stringify(config, null, 2), "utf-8");
}

// ── Project Discovery ──────────────────────────────────────

/**
 * Scan ~/.gg/sessions/ to find all project directories that have sessions.
 * Returns decoded absolute paths sorted alphabetically.
 */
async function discoverProjects(): Promise<string[]> {
  const sessionsDir = getAppPaths().sessionsDir;
  try {
    const entries = await fs.readdir(sessionsDir);
    const projects: string[] = [];
    for (const entry of entries) {
      // Decode: reverse of encodeCwd (replace _ back to /)
      // encodeCwd: replace /\\ with _, remove :, strip leading _
      // Decoding is imperfect but works for display — we reconstruct the path
      const decoded = "/" + entry.replace(/_/g, "/");
      // Verify the decoded path has session files
      const dir = path.join(sessionsDir, entry);
      const stat = await fs.stat(dir);
      if (stat.isDirectory()) {
        const files = await fs.readdir(dir);
        if (files.some((f) => f.endsWith(".jsonl"))) {
          projects.push(decoded);
        }
      }
    }
    return projects.sort();
  } catch {
    return [];
  }
}

// ── Per-Chat State ─────────────────────────────────────────

interface ChatState {
  chatId: number;
  cwd: string;
  session: AgentSession;
  ac: AbortController;
  textBuffer: string;
  activeTools: Map<string, { name: string; startTime: number; args: Record<string, unknown> }>;
  isProcessing: boolean;
  typingInterval: ReturnType<typeof setInterval> | null;
  /** The latest Proof verdict this run recorded; sent when the run ends. */
  proof?: Proof;
}

/**
 * Serve mode: run ggcoder controlled via Telegram.
 *
 * - DMs to bot → default project (CWD where serve was started)
 * - Groups → linked projects via /link <path>
 * - Each chat gets its own AgentSession, tools, context
 */
/**
 * Build a serve session: wire the Telegram bot to per-chat AgentSessions and
 * start long-polling in the background. Returns a controller to stop it.
 *
 * Shared by the CLI (`ggcoder serve`, via {@link runServeMode}) and the desktop
 * app sidecar. In `embedded` mode it stays silent and leaves process-signal
 * handling to the host.
 */
export async function startServeMode(options: ServeModeOptions): Promise<ServeController> {
  const embedded = options.embedded ?? false;
  const bot = new TelegramBot({
    botToken: options.telegram.botToken,
    allowedUserId: options.telegram.userId,
  });

  const config = await loadConfig();
  const chatStates = new Map<number, ChatState>();
  /** Guards against concurrent session creation for the same chat. */
  const chatCreationLocks = new Map<number, Promise<ChatState>>();
  /** Chats waiting for a number selection after /link showed the project list. */
  const pendingLinkSelections = new Map<number, string[]>();

  // ── Session lifecycle ──────────────────────────────────

  async function getOrCreateChat(chatId: number, cwd: string): Promise<ChatState> {
    const existing = chatStates.get(chatId);
    if (existing) return existing;

    // If another call is already creating this chat, share its promise
    const pending = chatCreationLocks.get(chatId);
    if (pending) return pending;

    const promise = (async (): Promise<ChatState> => {
      const ac = new AbortController();
      const session = new AgentSession({
        provider: options.provider,
        model: options.model,
        cwd,
        thinkingLevel: options.thinkingLevel,
        signal: ac.signal,
      });

      await session.initialize();
      // Telegram runs have nobody at the screen: the model learns it from an env-delta note.
      session.setUserAway("telegram");
      log("INFO", "serve", `Session initialized for chat ${chatId}`, { cwd });

      const state: ChatState = {
        chatId,
        cwd,
        session,
        ac,
        textBuffer: "",
        activeTools: new Map(),
        isProcessing: false,
        typingInterval: null,
      };

      chatStates.set(chatId, state);
      wireSessionEvents(state);
      return state;
    })();

    chatCreationLocks.set(chatId, promise);
    try {
      return await promise;
    } finally {
      chatCreationLocks.delete(chatId);
    }
  }

  function resolveProjectPath(chatId: number): string {
    return config.chats[String(chatId)] ?? options.cwd;
  }

  // ── Per-chat typing ────────────────────────────────────

  function startTyping(state: ChatState): void {
    if (state.typingInterval) return;
    bot.sendTyping(state.chatId).catch(() => {});
    state.typingInterval = setInterval(() => {
      bot.sendTyping(state.chatId).catch(() => {});
    }, 4000);
  }

  function stopTyping(state: ChatState): void {
    if (state.typingInterval) {
      clearInterval(state.typingInterval);
      state.typingInterval = null;
    }
  }

  function flushText(state: ChatState): Promise<void> {
    const text = state.textBuffer.trim();
    state.textBuffer = "";
    if (text) {
      return bot.send(state.chatId, text);
    }
    return Promise.resolve();
  }

  // ── Agent → Telegram bridge (per chat) ─────────────────

  function wireSessionEvents(state: ChatState): void {
    const { session, chatId } = state;

    session.eventBus.on("text_delta", ({ text }) => {
      state.textBuffer += text;
    });

    session.eventBus.on("thinking_delta", () => {
      // Thinking not displayed in Telegram
    });

    session.eventBus.on("tool_call_start", ({ toolCallId, name, args }) => {
      state.activeTools.set(toolCallId, { name, startTime: Date.now(), args });
    });

    session.eventBus.on("tool_call_end", ({ toolCallId, isError, durationMs, details }) => {
      const proof = (details as { proof?: Proof } | undefined)?.proof;
      if (proof && (proof.stage === "pass" || proof.stage === "fail" || proof.stage === "partial"))
        state.proof = proof;
      const tool = state.activeTools.get(toolCallId);
      state.activeTools.delete(toolCallId);
      if (tool) {
        const icon = isError ? "✗" : "✓";
        const argsStr = formatArgs(tool.args);
        const msg = `${icon} \`${tool.name}\` ${argsStr}  _${formatDuration(durationMs)}_`;
        bot.send(chatId, msg).catch((err) => {
          log(
            "WARN",
            "telegram",
            `Failed to send tool message for ${tool.name}: ${err instanceof Error ? err.message : String(err)}`,
          );
          // Retry without markdown formatting
          bot
            .sendPlain(chatId, `${icon} ${tool.name} ${argsStr} ${formatDuration(durationMs)}`)
            .catch(() => {});
        });
      }
    });

    session.eventBus.on("turn_end", () => {
      // Flush text after each turn so each response is a separate Telegram message
      flushText(state).catch(() => {});
    });

    session.eventBus.on("agent_done", ({ totalTurns, totalUsage }) => {
      stopTyping(state);
      state.isProcessing = false;
      const total = totalUsage.inputTokens + totalUsage.outputTokens;
      const tokens = total >= 1000 ? `${(total / 1000).toFixed(1)}k` : `${total}`;
      const turns = totalTurns === 1 ? "1 turn" : `${totalTurns} turns`;

      // Context usage percentage
      const sessionState = session.getState();
      const modelId = sessionState.model;
      const contextWindow = getContextWindow(modelId, {
        provider: sessionState.provider,
        accountId: sessionState.accountId,
      });
      const contextTokens = estimateConversationTokens(session.getMessages());
      const contextPctRaw = (contextTokens / contextWindow) * 100;
      const contextStr =
        contextPctRaw > 0 && contextPctRaw < 1 ? "<1" : String(Math.round(contextPctRaw));

      state.textBuffer += `\n\n_${tokens} tokens · ${turns} · ${contextStr}% context_`;
      const proof = state.proof;
      state.proof = undefined;
      // The reply first, then what proves it: verdict, shots and the clip.
      void flushText(state)
        .catch(() => {})
        .then(() =>
          proof
            ? sendProofToTelegram(bot, chatId, proof).catch((err: unknown) =>
                log(
                  "WARN",
                  "telegram",
                  `Failed to send the Proof: ${err instanceof Error ? err.message : String(err)}`,
                ),
              )
            : undefined,
        );
    });

    session.eventBus.on("error", ({ error }) => {
      stopTyping(state);
      state.isProcessing = false;
      bot.send(chatId, `✗ *Error*\n${error.message}`).catch(() => {});
    });

    session.eventBus.on("compaction_end", ({ originalCount, newCount }) => {
      bot.send(chatId, `✓ *Compacted* — ${originalCount} → ${newCount} messages`).catch((err) => {
        log(
          "WARN",
          "telegram",
          `Failed to send compaction message: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    });
  }

  // ── Telegram command handlers ──────────────────────────

  const TELEGRAM_COMMANDS = new Set([
    "help",
    "status",
    "cancel",
    "link",
    "unlink",
    "start",
    "new",
    "n",
    "m",
    "model",
  ]);
  /** Chats waiting for a model number selection. */
  const pendingModelSelections = new Map<number, typeof MODELS>();

  async function buildHelpText(chatId: number): Promise<string> {
    const projectPath = resolveProjectPath(chatId);
    const linked = config.chats[String(chatId)];
    const state = chatStates.get(chatId);
    const currentModel = state?.session.getState().model ?? options.model;
    const modelInfo = MODELS.find((m) => m.id === currentModel);

    let text = `*ggcoder* — remote coding agent\n\n`;
    text += `Project: \`${path.basename(projectPath)}\`\n`;
    text += `Model: *${modelInfo?.name ?? currentModel}*\n\n`;

    text += `*Telegram Commands*\n`;
    text += `/m — switch model\n`;
    text += `/link — switch project\n`;
    text += `/unlink — unlink from project\n`;
    text += `/status — current state\n`;
    text += `/cancel — abort current task\n`;
    text += `/help — this message\n`;

    text += `\n*Session Commands*\n`;
    text += `/compact — compress context\n`;
    text += `/new — fresh session\n`;
    text += `/session — list sessions\n`;
    text += `/branch — fork conversation\n`;
    text += `/branches — list branches\n`;
    text += `/clear — clear session\n`;
    text += `/settings — show/modify settings\n`;

    // Prompt-template commands
    if (PROMPT_COMMANDS.length > 0) {
      text += `\n*Agent Commands*\n`;
      for (const cmd of PROMPT_COMMANDS) {
        text += `/${cmd.name} — ${cmd.description}\n`;
      }
    }

    // Custom commands from .gg/commands/
    const customCmds = await loadCustomCommands(projectPath);
    if (customCmds.length > 0) {
      text += `\n*Custom Commands*\n`;
      for (const cmd of customCmds) {
        text += `/${cmd.name} — ${cmd.description}\n`;
      }
    }

    if (!linked) {
      text += `\n_Tip: send /link to connect this chat to a specific project._`;
    }

    text += `\nSend any message to start coding.`;

    return text;
  }

  async function linkChat(chatId: number, projectPath: string, chatTitle?: string): Promise<void> {
    config.chats[String(chatId)] = projectPath;
    await saveConfig(config);

    // Dispose existing session if switching projects
    const existing = chatStates.get(chatId);
    if (existing && existing.cwd !== projectPath) {
      await existing.session.dispose();
      chatStates.delete(chatId);
    }

    const name = chatTitle ?? path.basename(projectPath);
    await bot.send(chatId, `Linked *${name}* → \`${projectPath}\``);
  }

  bot.onAddedToGroup(async (chatId, chatTitle) => {
    const groupName = chatTitle ?? "this group";
    await bot.send(
      chatId,
      `*ggcoder* joined *${groupName}*\n\n` +
        `Send /link to connect to a project\n` +
        `Send /help for all commands`,
    );
    log("INFO", "serve", `Bot added to group ${chatId}`, { title: chatTitle ?? "unknown" });
  });

  bot.onRemovedFromGroup(async (chatId) => {
    // Clean up config and session when bot is removed from a group
    const existing = chatStates.get(chatId);
    if (existing) {
      stopTyping(existing);
      await existing.session.dispose();
      chatStates.delete(chatId);
    }
    if (config.chats[String(chatId)]) {
      delete config.chats[String(chatId)];
      await saveConfig(config);
    }
    log("INFO", "serve", `Bot removed from group ${chatId} — unlinked`);
  });

  bot.onText(async (msg: TelegramMessage) => {
    const { text, chatId } = msg;

    // Check for pending selections (user sent a number after /link or /m)
    const pendingProjects = pendingLinkSelections.get(chatId);
    if (pendingProjects) {
      pendingLinkSelections.delete(chatId);
      const num = parseInt(text.trim(), 10);
      if (isNaN(num) || num < 1 || num > pendingProjects.length) {
        await bot.send(chatId, "Invalid selection. Send /link to try again.");
        return;
      }
      const selected = pendingProjects[num - 1]!;
      await linkChat(chatId, selected, msg.chatTitle);
      return;
    }

    const pendingModels = pendingModelSelections.get(chatId);
    if (pendingModels) {
      pendingModelSelections.delete(chatId);
      const num = parseInt(text.trim(), 10);
      if (isNaN(num) || num < 1 || num > pendingModels.length) {
        await bot.send(chatId, "Invalid selection. Send /m to try again.");
        return;
      }
      const selected = pendingModels[num - 1]!;
      if (selected.billing?.paid) {
        await bot.send(chatId, paidModelRefusal(selected.name));
        return;
      }
      const projectPath = resolveProjectPath(chatId);
      const chatState = await getOrCreateChat(chatId, projectPath);
      await chatState.session.switchModel(selected.provider, selected.id);
      await bot.send(chatId, `Switched to *${selected.name}*`);
      return;
    }

    if (!text.startsWith("/")) {
      await handlePrompt(chatId, text);
      return;
    }

    const parts = text.trim().split(/\s+/);
    const cmd = parts[0]!.slice(1).toLowerCase().replace(/@\w+$/, ""); // strip /cmd@botname
    const args = parts.slice(1).join(" ");

    // ── Telegram-specific commands ──

    if (cmd === "help") {
      await bot.send(chatId, await buildHelpText(chatId));
      return;
    }

    if (cmd === "status") {
      const projectPath = resolveProjectPath(chatId);
      const state = chatStates.get(chatId);
      const linked = config.chats[String(chatId)];
      const projectName = linked ? path.basename(projectPath) : "default";

      if (!state) {
        await bot.send(
          chatId,
          `*${projectName}*\n\n` +
            `Path  \`${projectPath}\`\n` +
            `Session  _not started_\n\n` +
            `_Send a message to initialize._`,
        );
        return;
      }

      const sessionState = state.session.getState();
      const modelInfo = MODELS.find((m) => m.id === sessionState.model);
      const contextWindow = getContextWindow(sessionState.model, {
        provider: sessionState.provider,
        accountId: sessionState.accountId,
      });
      const contextTokens = estimateConversationTokens(state.session.getMessages());
      const statusPctRaw = (contextTokens / contextWindow) * 100;
      const statusContextStr =
        statusPctRaw > 0 && statusPctRaw < 1 ? "<1" : String(Math.round(statusPctRaw));

      await bot.send(
        chatId,
        `*${projectName}*\n\n` +
          `Model  *${modelInfo?.name ?? sessionState.model}*\n` +
          `Messages  ${sessionState.messageCount}\n` +
          `Context  ${statusContextStr}%\n` +
          `Status  ${state.isProcessing ? "_working..._" : "_idle_"}\n\n` +
          `\`${sessionState.cwd}\``,
      );
      return;
    }

    if (cmd === "cancel") {
      const state = chatStates.get(chatId);
      if (state?.isProcessing) {
        state.ac.abort();
        // Replace AbortController so the session's next prompt gets a fresh signal
        const newAc = new AbortController();
        state.ac = newAc;
        state.session.setSignal(newAc.signal);
        await bot.send(chatId, "Cancelled.");
      } else {
        await bot.send(chatId, "_Nothing to cancel._");
      }
      return;
    }

    if (cmd === "link") {
      if (args && path.isAbsolute(args.trim())) {
        // Direct path provided — link immediately
        const projectPath = args.trim();
        await linkChat(chatId, projectPath, msg.chatTitle);
        return;
      }

      // No path — show project picker
      const projects = await discoverProjects();
      if (projects.length === 0) {
        await bot.send(chatId, "_No projects found._\n\nUse /link `<path>` to link manually.");
        return;
      }

      const current = config.chats[String(chatId)];
      const lines = projects.map((p, i) => {
        const name = path.basename(p);
        const active = p === current ? "  _current_" : "";
        return `*${i + 1}.* *${name}*${active}\n    \`${p}\``;
      });

      pendingLinkSelections.set(chatId, projects);
      await bot.send(
        chatId,
        `*Select a project*\n\n${lines.join("\n\n")}\n\nSend the number to link.`,
      );
      return;
    }

    if (cmd === "unlink") {
      if (!config.chats[String(chatId)]) {
        await bot.send(chatId, "_This chat isn't linked to a project._");
        return;
      }
      const existing = chatStates.get(chatId);
      if (existing) {
        await existing.session.dispose();
        chatStates.delete(chatId);
      }
      delete config.chats[String(chatId)];
      await saveConfig(config);
      await bot.send(chatId, `✓ *Unlinked*\n\nDefault project: \`${path.basename(options.cwd)}\``);
      return;
    }

    if (cmd === "start") {
      await bot.send(chatId, await buildHelpText(chatId));
      return;
    }

    if (cmd === "new" || cmd === "n") {
      const projectPath = resolveProjectPath(chatId);
      const state = await getOrCreateChat(chatId, projectPath);
      await state.session.newSession();
      await bot.send(chatId, "── *New session* ──");
      return;
    }

    if (cmd === "m" || cmd === "model") {
      const state = chatStates.get(chatId);
      const currentModel = state?.session.getState().model;

      if (args) {
        // Direct switch: /m 3 (number) or /m opus (name fragment)
        const num = parseInt(args, 10);
        if (!isNaN(num) && num >= 1 && num <= getListedModels().length) {
          const selected = getListedModels()[num - 1]!;
          if (selected.billing?.paid) {
            await bot.send(chatId, paidModelRefusal(selected.name));
            return;
          }
          const projectPath = resolveProjectPath(chatId);
          const chatState = await getOrCreateChat(chatId, projectPath);
          await chatState.session.switchModel(selected.provider, selected.id);
          await bot.send(chatId, `Switched to *${selected.name}*`);
          return;
        }
        // Try matching by name fragment
        const lower = args.toLowerCase();
        const match = getListedModels().find(
          (m) => m.name.toLowerCase().includes(lower) || m.id.toLowerCase().includes(lower),
        );
        if (match) {
          if (match.billing?.paid) {
            await bot.send(chatId, paidModelRefusal(match.name));
            return;
          }
          const projectPath = resolveProjectPath(chatId);
          const chatState = await getOrCreateChat(chatId, projectPath);
          await chatState.session.switchModel(match.provider, match.id);
          await bot.send(chatId, `Switched to *${match.name}*`);
          return;
        }
        await bot.send(chatId, `No model matching "${args}". Send /m to see the list.`);
        return;
      }

      // No args — show numbered list grouped by provider
      let listText = "*Models*\n";
      let lastProvider = "";
      const modelList = getListedModels();
      modelList.forEach((m, i) => {
        if (m.provider !== lastProvider) {
          lastProvider = m.provider;
          const providerName =
            m.provider === "anthropic"
              ? "Anthropic"
              : m.provider === "openai"
                ? "OpenAI"
                : m.provider === "glm"
                  ? "Z.AI"
                  : "Moonshot";
          listText += `\n_${providerName}_\n`;
        }
        const active = m.id === currentModel ? "  ←" : "";
        listText += `  *${i + 1}.* ${m.name}${active}\n`;
      });

      pendingModelSelections.set(chatId, modelList);
      listText += `\nSend number or name to switch.`;
      await bot.send(chatId, listText);
      return;
    }

    // ── Forward to ggcoder slash commands ──

    if (!TELEGRAM_COMMANDS.has(cmd)) {
      const projectPath = resolveProjectPath(chatId);
      const state = await getOrCreateChat(chatId, projectPath);

      if (state.isProcessing) {
        await bot.send(
          chatId,
          "ggcoder is still processing. Wait for the current task to finish, or send /cancel to interrupt.",
        );
        return;
      }

      state.isProcessing = true;
      startTyping(state);
      state.textBuffer = "";
      state.activeTools = new Map();

      try {
        await state.session.prompt(text.trim());
        await flushText(state);
      } catch (err) {
        if (isAbortError(err)) {
          await bot.send(chatId, "Cancelled.");
        } else {
          await bot.send(chatId, `Command failed: ${formatUserError(err)}`);
        }
      } finally {
        stopTyping(state);
        state.isProcessing = false;
      }
      return;
    }
  });

  // ── Voice note handler ────────────────────────────────

  bot.onVoice(async (msg: TelegramVoiceMessage) => {
    const { chatId } = msg;

    const state = chatStates.get(chatId);
    if (state?.isProcessing) {
      await bot.send(
        chatId,
        "ggcoder is still processing. Wait for the current task to finish, or send /cancel to interrupt.",
      );
      return;
    }

    try {
      if (!isModelLoaded()) {
        await bot.send(
          chatId,
          "Setting up voice transcription — downloading Whisper model. This only happens once.",
        );
        setProgressCallback((info) => {
          if (info.status === "progress" && info.progress !== undefined) {
            const pct = Math.round(info.progress);
            if (pct % 25 === 0 && pct > 0) {
              bot.sendTyping(chatId).catch(() => {});
            }
          }
        });
      }
      await bot.sendTyping(chatId);

      const fileUrl = await bot.getFileUrl(msg.fileId);
      const text = await transcribeVoice(fileUrl);

      if (!text) {
        await bot.send(chatId, "_Could not transcribe voice note._");
        return;
      }

      // Show what was heard, then process as a prompt
      await bot.send(chatId, `_Voice: "${text}"_`);
      await handlePrompt(chatId, text);
    } catch (err) {
      log(
        "ERROR",
        "telegram",
        `Voice transcription failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      await bot.send(
        chatId,
        `_Voice transcription failed: ${err instanceof Error ? err.message : String(err)}_`,
      );
    }
  });

  // ── Prompt handler ──────────────────────────────────

  async function handlePrompt(chatId: number, text: string): Promise<void> {
    const projectPath = resolveProjectPath(chatId);
    const state = await getOrCreateChat(chatId, projectPath);

    if (state.isProcessing) {
      await bot.send(
        chatId,
        "ggcoder is still processing. Wait for the current task to finish, or send /cancel to interrupt.",
      );
      return;
    }

    state.isProcessing = true;
    startTyping(state);
    state.textBuffer = "";
    state.activeTools = new Map();

    try {
      await state.session.prompt(text);
    } catch (err) {
      if (isAbortError(err)) {
        await bot.send(chatId, "Cancelled.");
      } else {
        await bot.send(chatId, `Error: ${formatUserError(err)}`);
      }
    } finally {
      stopTyping(state);
      state.isProcessing = false;
    }
  }

  // ── Initialize and start ─────────────────────────────

  /** Stop polling and dispose every per-chat session (idempotent enough). */
  async function stop(): Promise<void> {
    bot.stop();
    for (const state of chatStates.values()) {
      stopTyping(state);
      await state.session.dispose().catch(() => {});
    }
  }

  // Verify the bot token up front so an invalid token surfaces to the caller
  // (the embedded app shows it as a start error) instead of failing silently
  // inside the background polling loop.
  const me = await verifyBotToken(options.telegram.botToken);
  if (!me.ok) {
    await stop();
    throw new Error("Invalid bot token — Telegram rejected it.");
  }

  if (!embedded) {
    // Clear terminal
    process.stdout.write("\x1b[2J\x1b[3J\x1b[H");

    const linkedCount = Object.keys(config.chats).length;
    const modelInfo = MODELS.find((m) => m.id === options.model);
    const modelName = modelInfo?.name ?? options.model;
    const home = process.env.HOME ?? "";
    const displayPath =
      home && options.cwd.startsWith(home) ? "~" + options.cwd.slice(home.length) : options.cwd;

    // GG logo with gradient (matches the interactive TUI banner)
    console.log();
    for (const row of renderLogoBlock([
      chalk.hex("#60a5fa").bold("GG Coder") +
        chalk.hex("#6b7280")(` v${options.version}`) +
        chalk.hex("#6b7280")(" · By ") +
        chalk.white.bold("Ken Kai"),
      chalk.hex("#a78bfa")(modelName),
      chalk.hex("#6b7280")(displayPath),
    ])) {
      console.log(row);
    }
    console.log();
    console.log(
      chalk.hex("#6b7280")("  Mode      ") +
        chalk.hex("#a78bfa")("Telegram") +
        chalk.hex("#6b7280")("  ·  User ") +
        chalk.white(String(options.telegram.userId)) +
        (linkedCount > 0 ? chalk.hex("#6b7280")(`  ·  ${linkedCount} linked chat(s)`) : ""),
    );
    console.log();
    console.log(
      chalk.hex("#4ade80")("  Ready. ") +
        chalk.hex("#6b7280")("Open Telegram and message your bot."),
    );
    console.log();
    console.log(
      chalk.hex("#6b7280")("  /help  ") +
        chalk.hex("#6b7280")("all commands") +
        chalk.hex("#6b7280")("    /link  ") +
        chalk.hex("#6b7280")("switch project") +
        chalk.hex("#6b7280")("    /m  ") +
        chalk.hex("#6b7280")("switch model"),
    );
    console.log();
  }

  // Launch long-polling in the background. Errors (network blips) are logged;
  // the loop self-recovers. The caller controls lifetime via the returned stop.
  void bot.start().catch((err) => {
    log(
      "ERROR",
      "serve",
      `Bot polling stopped: ${err instanceof Error ? err.message : String(err)}`,
    );
  });

  return { stop };
}

/**
 * CLI serve flow (`ggcoder serve`): prints the banner, starts the bot, wires
 * SIGINT/SIGTERM/SIGHUP to a deadline-bounded shutdown, then blocks until the
 * process exits.
 */
export async function runServeMode(options: ServeModeOptions): Promise<void> {
  let controller: ServeController;
  try {
    controller = await startServeMode({ ...options, embedded: false });
  } catch (err) {
    console.error(`Failed to start: ${formatUserError(err)}`);
    closeLogger();
    process.exit(1);
  }

  // A closed terminal delivers one SIGHUP and never a second key press, so the
  // bot has to stop polling on the first signal — an orphaned poller keeps
  // spending API calls with nobody attached. The deadline covers a Telegram
  // long-poll or MCP server that refuses to close.
  installTerminationHandlers({
    scope: "serve",
    onShutdownStart: () => console.log("\nShutting down..."),
    teardown: async () => {
      await controller.stop();
      closeLogger();
    },
  });

  // Block forever — the bot polls in the background; shutdown exits the process.
  await new Promise<never>(() => {});
}

// ── Helpers ───────────────────────────────────────────────

function formatArgs(args: Record<string, unknown>): string {
  const entries = Object.entries(args);
  if (entries.length === 0) return "";
  const [_key, value] = entries[0]!;
  const str = typeof value === "string" ? value : JSON.stringify(value);
  const truncated = str.length > 60 ? str.slice(0, 57) + "..." : str;
  // Strip backticks to avoid breaking Telegram markdown code spans
  const safe = truncated.replace(/`/g, "'");
  return `\`${safe}\``;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}
