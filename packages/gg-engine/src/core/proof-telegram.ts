import { stat } from "node:fs/promises";
import type { Proof } from "@kenkaiiii/gg-protocol";
import type { TelegramBot } from "./telegram.js";

// Bot API upload limits.
const PHOTO_MAX = 10 * 1024 * 1024;
const FILE_MAX = 50 * 1024 * 1024;
const MAX_SHOTS = 4;

const VERDICT: Record<string, string> = {
  pass: "✅ PASS",
  fail: "❌ FAIL",
  partial: "⚠️ PARTIAL",
};
const STEP: Record<string, string> = { pass: "✓", fail: "✗", pending: "•", skipped: "–" };

export type ProofBot = Pick<
  TelegramBot,
  "sendPlain" | "sendPhoto" | "sendMediaGroup" | "sendVideo" | "sendDocument"
>;

/** The Proof as one plain message: verdict, title, summary and each step. */
export function proofText(p: Proof): string {
  const passed = p.steps.filter((s) => s.status === "pass").length;
  const lines = [
    `${VERDICT[p.stage] ?? p.stage.toUpperCase()}  ${p.title}`,
    `${passed}/${p.steps.length} steps`,
    ...(p.summary ? ["", p.summary] : []),
    "",
    ...p.steps.map((s) => `${STEP[s.status] ?? "•"} ${s.title}${s.detail ? ` — ${s.detail}` : ""}`),
  ];
  return lines.join("\n").slice(0, 3900);
}

const sizeOf = async (file: string): Promise<number> =>
  (await stat(file).catch(() => undefined))?.size ?? Infinity;

/**
 * Send a finished Proof to a chat: the verdict and steps, two to four
 * screenshots, then the first recording with its poster. Files over the bot
 * limits are named instead of sent.
 */
export async function sendProofToTelegram(bot: ProofBot, chatId: number, p: Proof): Promise<void> {
  await bot.sendPlain(chatId, proofText(p));
  const shots: string[] = [];
  for (const m of p.evidence) {
    if (m.kind !== "image" || shots.length >= MAX_SHOTS) continue;
    if ((await sizeOf(m.path)) <= PHOTO_MAX) shots.push(m.path);
  }
  if (shots.length > 1) await bot.sendMediaGroup(chatId, shots);
  else if (shots[0]) await bot.sendPhoto(chatId, shots[0]);
  const clip = p.evidence.find((m) => m.kind === "video");
  if (!clip) return;
  const size = await sizeOf(clip.path);
  if (size > FILE_MAX) {
    await bot.sendPlain(chatId, `The recording is too big for Telegram; it's in ${clip.path}.`);
    return;
  }
  const sent =
    clip.mediaType === "video/mp4"
      ? await bot.sendVideo(chatId, clip.path, {
          caption: p.title,
          ...(clip.poster ? { thumbnail: clip.poster } : {}),
          width: clip.width,
          height: clip.height,
          durationMs: clip.durationMs,
        })
      : await bot.sendDocument(chatId, clip.path, p.title);
  if (!sent) await bot.sendPlain(chatId, `Couldn't upload the recording; it's in ${clip.path}.`);
}
