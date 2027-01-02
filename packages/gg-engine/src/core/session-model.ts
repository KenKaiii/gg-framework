import type { Provider, ThinkingLevel } from "@kenkaiiii/gg-ai";
import {
  getContextWindow,
  getModel,
  getSupportedThinkingLevels,
  parseLocalModelId,
  withoutPaidTier,
} from "@kenkaiiii/gg-core";
import type { SessionPreviewReadout } from "@kenkaiiii/gg-protocol";
import {
  APP_MARKER_CUSTOM_KIND,
  type AppMarkerPayload,
  type SessionManager,
} from "./session-manager.js";

export interface RecordedModel {
  provider: Provider;
  model: string;
  thinkingEnabled?: boolean;
  thinkingLevel?: ThinkingLevel;
}

// The sidebar streams a file, while resume loads a checkpoint. Both must replay the same switches.
export class SessionModelReader {
  private provider: unknown;
  private model: unknown;
  private level: unknown;

  add(entry: {
    type?: string;
    provider?: unknown;
    model?: unknown;
    thinkingLevel?: unknown;
    level?: unknown;
    kind?: string;
    data?: unknown;
  }): void {
    if (entry.type === "session" || entry.type === "model_change") {
      this.provider = entry.provider;
      this.model = entry.model;
      if (entry.type === "session") this.level = entry.thinkingLevel;
    } else if (entry.type === "thinking_level_change") {
      this.level = entry.level === "off" ? null : entry.level;
    } else if (entry.type === "custom" && entry.kind === APP_MARKER_CUSTOM_KIND) {
      const marker = entry.data as Partial<AppMarkerPayload> | null;
      if (marker?.kind !== "model_switch" || typeof marker.data?.to !== "string") return;
      this.model = marker.data.to;
      this.provider = marker.data.provider;
    }
  }

  result(): RecordedModel | undefined {
    const { model, provider, level } = this;
    if (typeof model !== "string") return undefined;
    const safe = withoutPaidTier(model);
    const owner = parseLocalModelId(safe) ? "local" : getModel(safe)?.provider;
    if (!owner || owner !== provider) return undefined;
    const prefs: RecordedModel = { provider: owner, model: safe };
    if (level === null) prefs.thinkingEnabled = false;
    else if (
      typeof level === "string" &&
      ["low", "medium", "high", "xhigh", "max", "ultra"].includes(level)
    ) {
      prefs.thinkingEnabled = true;
      prefs.thinkingLevel = level as ThinkingLevel;
    }
    return prefs;
  }
}

export function sessionModelPrefs(
  checkpoint: Awaited<ReturnType<SessionManager["load"]>>,
): RecordedModel | undefined {
  const reader = new SessionModelReader();
  reader.add(checkpoint.header);
  for (const entry of checkpoint.entries) reader.add(entry);
  return reader.result();
}

export function savedReadout(
  { provider, model, thinkingLevel }: RecordedModel,
  contextTokens: number,
): SessionPreviewReadout {
  return {
    provider,
    model,
    modelName: getModel(model)?.name,
    thinkingLevel: thinkingLevel ?? null,
    supportedThinkingLevels: getSupportedThinkingLevels(provider, model),
    planMode: false,
    contextTokens,
    contextWindow: getContextWindow(model, { provider }),
  };
}
