import { createHash } from "node:crypto";
import { GGAIError, ProviderError, readHeader } from "../errors.js";
import type { AudioContent, StreamOptions, VideoContent } from "../types.js";
import { providerFetch } from "../utils/provider-fetch.js";

const FILE_LIFETIME_SECONDS = 3600;
const uploads = new Map<string, { id: string; reuseUntil: number }>();
const videoExtensions = new Map([
  ["video/mp4", "mp4"],
  ["video/quicktime", "mov"],
  ["video/webm", "webm"],
  ["video/x-matroska", "mkv"],
  ["video/x-msvideo", "avi"],
]);

// The ChatGPT sign-in preview excludes audio, video and the Files API.
export function acceptsOpenAIMedia(
  options: Pick<StreamOptions, "provider" | "model" | "accountId" | "baseUrl">,
): boolean {
  return (
    options.provider === "openai" &&
    options.model === "gpt-6.3-astra" &&
    !options.accountId &&
    (!options.baseUrl || options.baseUrl.replace(/\/+$/, "") === "https://api.openai.com/v1")
  );
}

async function uploadVideo(part: VideoContent, options: StreamOptions): Promise<string> {
  if (!options.apiKey)
    throw new GGAIError("An OpenAI API key is required to upload video.", { source: "auth" });
  const ext = videoExtensions.get(part.mediaType);
  if (!ext || !part.data) {
    throw new GGAIError("Use a non-empty MP4, MOV, WebM, MKV or AVI video for Astra.", {
      source: "capability",
    });
  }
  // Scope references to this credential and clip, never to a persisted or foreign file ID.
  const key = createHash("sha256")
    .update(options.apiKey)
    .update("\0")
    .update(ext)
    .update("\0")
    .update(part.data)
    .digest("hex");
  const cached = uploads.get(key);
  const now = Date.now();
  if (cached && cached.reuseUntil > now) return cached.id;

  const form = new FormData();
  form.set("purpose", "user_data");
  form.set("expires_after[anchor]", "created_at");
  form.set("expires_after[seconds]", String(FILE_LIFETIME_SECONDS));
  form.set(
    "file",
    new Blob([Buffer.from(part.data, "base64")], { type: part.mediaType }),
    `video.${ext}`,
  );
  const response = await (options.fetch ?? providerFetch)("https://api.openai.com/v1/files", {
    method: "POST",
    headers: { Authorization: `Bearer ${options.apiKey}` },
    body: form,
    signal: options.signal,
  });
  const file = (await response.json().catch(() => null)) as { id?: unknown } | null;
  if (!response.ok || typeof file?.id !== "string" || !file.id) {
    throw new ProviderError(
      "openai",
      "OpenAI couldn't upload the video for analysis. Check the file and your API key's Files access.",
      {
        statusCode: response.ok ? 502 : response.status,
        requestId: readHeader(response.headers, "x-request-id"),
      },
    );
  }
  if (uploads.size >= 64) uploads.delete(uploads.keys().next().value!);
  uploads.set(key, { id: file.id, reuseUntil: now + (FILE_LIFETIME_SECONDS - 300) * 1000 });
  return file.id;
}

export function openAIMedia(options: StreamOptions) {
  const pending: { part: VideoContent; reference: { file_id: string } }[] = [];
  const enabled = acceptsOpenAIMedia(options);
  return {
    encode(part: AudioContent | VideoContent) {
      if (!enabled || (part.type === "video" && !options.supportsVideo)) {
        return {
          type: "input_text",
          text: `(${part.type} omitted: unavailable on this connection)`,
        };
      }
      if (part.type === "audio") {
        const url = `data:${part.mediaType};base64,${part.data}`;
        if (
          !part.data ||
          url.length > 50 * 1024 * 1024 ||
          !/^audio\/(wav|mpeg|mp4|webm|ogg)$/.test(part.mediaType)
        ) {
          throw new GGAIError(
            "Use a shorter WAV, MP3, M4A, WebM or OGG audio clip (50 MiB maximum encoded).",
            { source: "capability" },
          );
        }
        return { type: "input_audio", audio_url: url };
      }
      const reference = { type: "input_video_reference", execution: "server", file_id: "" };
      pending.push({ part, reference });
      return reference;
    },
    // Resolve only after request validation, without mutating the conversation.
    async upload() {
      for (const { part, reference } of pending)
        reference.file_id = await uploadVideo(part, options);
      return pending.length > 0;
    },
  };
}
