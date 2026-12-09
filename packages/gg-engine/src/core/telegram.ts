/**
 * Minimal Telegram Bot API client using raw fetch().
 * Supports long polling, markdown messages, inline keyboards, and message splitting.
 */
import path from "node:path";
import { readFile } from "node:fs/promises";

// Uploads carry whole clips; give them longer than a text call.
const UPLOAD_TIMEOUT_MS = 120_000;

const mediaTypeOf = (file: string): string => {
  const ext = path.extname(file).toLowerCase();
  return ext === ".png"
    ? "image/png"
    : ext === ".jpg" || ext === ".jpeg"
      ? "image/jpeg"
      : ext === ".mp4"
        ? "video/mp4"
        : ext === ".webm"
          ? "video/webm"
          : ext === ".html"
            ? "text/html"
            : "application/octet-stream";
};

const TELEGRAM_API = "https://api.telegram.org";
/** Server-side wait for getUpdates; the client timeout sits a little above it. */
const LONG_POLL_SECONDS = 30;
/** Every other Bot API call (sends, edits, file downloads metadata). */
const API_TIMEOUT_MS = 30_000;
const MAX_MESSAGE_LENGTH = 4096;

export interface TelegramConfig {
  botToken: string;
  /** Only accept messages from this Telegram user ID. */
  allowedUserId: number;
}

export interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from: { id: number; first_name: string };
    chat: { id: number; type: string; title?: string };
    text?: string;
    voice?: { file_id: string; duration: number; mime_type?: string; file_size?: number };
  };
  callback_query?: {
    id: string;
    from: { id: number };
    message: { chat: { id: number } };
    data: string;
  };
  my_chat_member?: {
    chat: { id: number; type: string; title?: string };
    from: { id: number };
    new_chat_member: { status: string };
  };
}

export interface InlineButton {
  text: string;
  callback_data: string;
}

/** Incoming message with chat context. */
export interface TelegramMessage {
  text: string;
  chatId: number;
  chatType: "private" | "group" | "supergroup" | "channel";
  chatTitle?: string;
}

/** Incoming voice note with chat context. */
export interface TelegramVoiceMessage {
  fileId: string;
  duration: number;
  chatId: number;
  chatType: "private" | "group" | "supergroup" | "channel";
  chatTitle?: string;
}

export class TelegramBot {
  private token: string;
  private allowedUserId: number;
  private offset = 0;
  private running = false;
  /** Aborts the in-flight long poll so stop() takes effect immediately. */
  private pollAbort: AbortController | null = null;

  private onMessage: ((msg: TelegramMessage) => void) | null = null;
  private onVoiceMessage: ((msg: TelegramVoiceMessage) => void) | null = null;
  private onCallback: ((data: string, chatId: number) => void) | null = null;
  private onBotAdded: ((chatId: number, chatTitle?: string) => void) | null = null;
  private onBotRemoved: ((chatId: number) => void) | null = null;

  constructor(config: TelegramConfig) {
    this.token = config.botToken;
    this.allowedUserId = config.allowedUserId;
  }

  /** Register handler for incoming text messages. */
  onText(handler: (msg: TelegramMessage) => void): void {
    this.onMessage = handler;
  }

  /** Register handler for incoming voice notes. */
  onVoice(handler: (msg: TelegramVoiceMessage) => void): void {
    this.onVoiceMessage = handler;
  }

  /** Register handler for inline keyboard button presses. */
  onCallbackQuery(handler: (data: string, chatId: number) => void): void {
    this.onCallback = handler;
  }

  /** Register handler for when the bot is added to a group. */
  onAddedToGroup(handler: (chatId: number, chatTitle?: string) => void): void {
    this.onBotAdded = handler;
  }

  /** Register handler for when the bot is removed from a group. */
  onRemovedFromGroup(handler: (chatId: number) => void): void {
    this.onBotRemoved = handler;
  }

  /** Start long polling. Blocks until stop() is called. */
  async start(): Promise<void> {
    this.running = true;

    // Verify bot token works
    const me = await this.apiCall("getMe");
    if (!me.ok) {
      throw new Error(`Invalid bot token: ${JSON.stringify(me)}`);
    }

    while (this.running) {
      try {
        const updates = await this.getUpdates();
        for (const update of updates) {
          await this.handleUpdate(update);
        }
      } catch (err) {
        if (!this.running) break;
        console.error(`[telegram] Poll error: ${err instanceof Error ? err.message : err}`);
        await sleep(3000);
      }
    }
  }

  /** Stop long polling. */
  stop(): void {
    this.running = false;
    this.pollAbort?.abort();
  }

  /** Send a text message to a specific chat. Converts markdown and splits long messages. */
  async send(chatId: number, text: string, buttons?: InlineButton[][]): Promise<void> {
    const converted = toTelegramMarkdown(text);
    const chunks = splitMessage(converted);

    for (let i = 0; i < chunks.length; i++) {
      const isLast = i === chunks.length - 1;
      const replyMarkup =
        isLast && buttons
          ? {
              inline_keyboard: buttons.map((row) =>
                row.map((b) => ({ text: b.text, callback_data: b.callback_data })),
              ),
            }
          : undefined;

      await this.apiCall("sendMessage", {
        chat_id: chatId,
        text: chunks[i],
        parse_mode: "Markdown",
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
    }
  }

  /** Send a plain text message (no markdown parsing) to a specific chat. */
  async sendPlain(chatId: number, text: string): Promise<void> {
    const chunks = splitMessage(text);
    for (const chunk of chunks) {
      await this.apiCall("sendMessage", {
        chat_id: chatId,
        text: chunk,
      });
    }
  }

  /** Send a typing indicator to a specific chat. */
  async sendTyping(chatId: number): Promise<void> {
    await this.apiCall("sendChatAction", {
      chat_id: chatId,
      action: "typing",
    });
  }

  /** Upload a picture (PNG/JPEG up to 10 MB). */
  async sendPhoto(chatId: number, file: string, caption?: string): Promise<boolean> {
    return this.upload("sendPhoto", chatId, { photo: file }, caption ? { caption } : {});
  }

  /** Upload a clip (mp4 up to 50 MB), with its poster as the thumbnail. */
  async sendVideo(
    chatId: number,
    file: string,
    opts: {
      caption?: string;
      thumbnail?: string;
      width?: number;
      height?: number;
      durationMs?: number;
    } = {},
  ): Promise<boolean> {
    const fields: Record<string, string> = { supports_streaming: "true" };
    if (opts.caption) fields.caption = opts.caption;
    if (opts.width) fields.width = String(Math.round(opts.width));
    if (opts.height) fields.height = String(Math.round(opts.height));
    if (opts.durationMs) fields.duration = String(Math.max(1, Math.round(opts.durationMs / 1000)));
    return this.upload(
      "sendVideo",
      chatId,
      { video: file, ...(opts.thumbnail ? { thumbnail: opts.thumbnail } : {}) },
      fields,
    );
  }

  /** Upload any file (a report, a WebM clip) up to 50 MB. */
  async sendDocument(chatId: number, file: string, caption?: string): Promise<boolean> {
    return this.upload("sendDocument", chatId, { document: file }, caption ? { caption } : {});
  }

  /** Two to ten pictures as one album. */
  async sendMediaGroup(chatId: number, photos: string[]): Promise<boolean> {
    if (photos.length < 2) return photos[0] ? this.sendPhoto(chatId, photos[0]) : false;
    const files: Record<string, string> = {};
    const media = photos.slice(0, 10).map((p, i) => {
      files[`p${i}`] = p;
      return { type: "photo", media: `attach://p${i}` };
    });
    return this.upload("sendMediaGroup", chatId, files, { media: JSON.stringify(media) });
  }

  /** Get a direct download URL for a Telegram file. */
  async getFileUrl(fileId: string): Promise<string> {
    const result = await this.apiCall("getFile", { file_id: fileId });
    if (!result.ok) throw new Error(`Failed to get file: ${JSON.stringify(result)}`);
    const filePath = (result.result as { file_path: string }).file_path;
    return `${TELEGRAM_API}/file/bot${this.token}/${filePath}`;
  }

  // ── Private ───────────────────────────────────────────

  private async getUpdates(): Promise<TelegramUpdate[]> {
    const poll = new AbortController();
    this.pollAbort = poll;
    let result: { ok: boolean; result?: unknown };
    try {
      result = await this.apiCall(
        "getUpdates",
        {
          offset: this.offset,
          timeout: LONG_POLL_SECONDS,
          allowed_updates: ["message", "callback_query", "my_chat_member"],
        },
        // A half-open socket would otherwise hang the poll forever.
        AbortSignal.any([poll.signal, AbortSignal.timeout((LONG_POLL_SECONDS + 15) * 1000)]),
      );
    } finally {
      if (this.pollAbort === poll) this.pollAbort = null;
    }

    // Throw rather than return [] so start() backs off: an HTTP error (409 from
    // a second bot instance, 401 revoked token, 429) otherwise comes straight
    // back and the loop re-polls with no pause, spinning CPU and network.
    if (!result.ok || !Array.isArray(result.result)) {
      throw new Error(`getUpdates failed: ${JSON.stringify(result)}`);
    }

    const updates = result.result as TelegramUpdate[];
    if (updates.length > 0) {
      this.offset = updates[updates.length - 1]!.update_id + 1;
    }
    return updates;
  }

  private async handleUpdate(update: TelegramUpdate): Promise<void> {
    if (update.message) {
      const msg = update.message;

      // Auth check
      if (msg.from.id !== this.allowedUserId) {
        return;
      }

      if (msg.text && this.onMessage) {
        this.onMessage({
          text: msg.text,
          chatId: msg.chat.id,
          chatType: msg.chat.type as TelegramMessage["chatType"],
          chatTitle: msg.chat.title,
        });
      } else if (msg.voice && this.onVoiceMessage) {
        this.onVoiceMessage({
          fileId: msg.voice.file_id,
          duration: msg.voice.duration,
          chatId: msg.chat.id,
          chatType: msg.chat.type as TelegramMessage["chatType"],
          chatTitle: msg.chat.title,
        });
      }
    }

    // Bot membership changed in a group
    if (update.my_chat_member) {
      const member = update.my_chat_member;
      const status = member.new_chat_member.status;
      if ((status === "member" || status === "administrator") && this.onBotAdded) {
        this.onBotAdded(member.chat.id, member.chat.title);
      } else if ((status === "left" || status === "kicked") && this.onBotRemoved) {
        this.onBotRemoved(member.chat.id);
      }
    }

    if (update.callback_query) {
      const cb = update.callback_query;

      if (cb.from.id !== this.allowedUserId) return;

      await this.apiCall("answerCallbackQuery", { callback_query_id: cb.id });

      if (cb.data && this.onCallback) {
        this.onCallback(cb.data, cb.message.chat.id);
      }
    }
  }

  /** A multipart call with files read from disk; false when Telegram refuses it. */
  private async upload(
    method: string,
    chatId: number,
    files: Record<string, string>,
    fields: Record<string, string>,
  ): Promise<boolean> {
    const form = new FormData();
    form.set("chat_id", String(chatId));
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    for (const [k, file] of Object.entries(files)) {
      const data = await readFile(file);
      form.set(
        k,
        new Blob([new Uint8Array(data)], { type: mediaTypeOf(file) }),
        path.basename(file),
      );
    }
    const response = await fetch(`${TELEGRAM_API}/bot${this.token}/${method}`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    });
    if (!response.ok) return false;
    const body = (await response.json().catch(() => ({ ok: false }))) as { ok?: boolean };
    return body.ok === true;
  }

  private async apiCall(
    method: string,
    body?: Record<string, unknown>,
    signal: AbortSignal = AbortSignal.timeout(API_TIMEOUT_MS),
  ): Promise<{ ok: boolean; result?: unknown }> {
    const url = `${TELEGRAM_API}/bot${this.token}/${method}`;

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal,
    });

    if (!response.ok) {
      return { ok: false };
    }

    return response.json() as Promise<{ ok: boolean; result?: unknown }>;
  }
}

// ── Markdown Conversion ──────────────────────────────────

/**
 * Convert GitHub-flavored markdown to Telegram-compatible Markdown.
 *
 * Telegram supports: *bold*, _italic_, `code`, ```pre```, [link](url)
 * Does NOT support: headings, horizontal rules, tables, HTML tags, images
 */
function toTelegramMarkdown(text: string): string {
  const lines = text.split("\n");
  const result: string[] = [];
  let inCodeBlock = false;

  for (const line of lines) {
    if (line.trimStart().startsWith("```")) {
      inCodeBlock = !inCodeBlock;
      result.push(line);
      continue;
    }

    if (inCodeBlock) {
      result.push(line);
      continue;
    }

    let transformed = line;

    // Headings → bold text
    const headingMatch = transformed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      transformed = `*${headingMatch[2]}*`;
      result.push(transformed);
      continue;
    }

    // Horizontal rules → empty line
    if (/^(-{3,}|_{3,}|\*{3,})$/.test(transformed.trim())) {
      result.push("");
      continue;
    }

    // **bold** → *bold*
    transformed = transformed.replace(/\*\*(.+?)\*\*/g, "*$1*");

    result.push(transformed);
  }

  return result.join("\n");
}

// ── Helpers ───────────────────────────────────────────────

function splitMessage(text: string): string[] {
  if (text.length <= MAX_MESSAGE_LENGTH) return [text];

  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > 0) {
    if (remaining.length <= MAX_MESSAGE_LENGTH) {
      chunks.push(remaining);
      break;
    }

    let splitAt = remaining.lastIndexOf("\n", MAX_MESSAGE_LENGTH);
    if (splitAt === -1 || splitAt < MAX_MESSAGE_LENGTH * 0.5) {
      splitAt = remaining.lastIndexOf(" ", MAX_MESSAGE_LENGTH);
    }
    if (splitAt === -1 || splitAt < MAX_MESSAGE_LENGTH * 0.5) {
      splitAt = MAX_MESSAGE_LENGTH;
    }

    chunks.push(remaining.slice(0, splitAt));
    remaining = remaining.slice(splitAt).trimStart();
  }

  return chunks;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
