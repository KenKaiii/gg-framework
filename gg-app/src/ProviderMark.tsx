import { useId } from "react";
import { PROVIDER_MARKS, type ProviderMarkName } from "./provider-marks";
import { SolarIcon } from "./SolarIcon";

const BY_PROVIDER: Readonly<Record<string, ProviderMarkName>> = {
  anthropic: "claude",
  openai: "openai",
  gemini: "gemini",
  xai: "grok",
  moonshot: "kimi",
  glm: "zai",
  minimax: "minimax",
  xiaomi: "mimo",
  deepseek: "deepseek",
  huggingface: "huggingface",
  opencode: "opencode",
  "opencode-go": "opencode",
  sakana: "sakana",
  openrouter: "openrouter",
};

/** The official mark for a provider id (`ModelInfo.provider`); a local model by its server. */
export function markFor(provider: string, endpoint?: string): ProviderMarkName | null {
  if (provider === "local") {
    if (endpoint && /lm\s?studio/i.test(endpoint)) return "lmstudio";
    if (endpoint && /ollama/i.test(endpoint)) return "ollama";
    return null;
  }
  return BY_PROVIDER[provider] ?? null;
}

/**
 * A provider's logo: `color` in the brand's own colours, `plain` in the text's
 * (an unselected tab). A server glyph when it has none.
 */
export function ProviderMark({
  provider,
  endpoint,
  size = 14,
  tone = "color",
}: {
  readonly provider: string;
  readonly endpoint?: string;
  readonly size?: number;
  readonly tone?: "color" | "plain";
}): React.ReactElement {
  // Gradient ids must be unique per copy, or a hidden copy blanks the others.
  const uid = useId().replace(/[^\w-]/g, "");
  const name = markFor(provider, endpoint);
  if (!name) return <SolarIcon name="server" size={size} className="pmark" />;
  const mark: { plain: string; color?: string } = PROVIDER_MARKS[name];
  const colored = tone === "color" && mark.color !== undefined;
  return (
    <svg
      className="pmark"
      data-mark={name}
      data-tone={colored ? "color" : "plain"}
      fill="currentColor"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      // Vendored constant markup (provider-marks.ts), never user input.
      dangerouslySetInnerHTML={{
        __html: (colored ? mark.color! : mark.plain).replace(/_R_0_/g, uid),
      }}
    />
  );
}
