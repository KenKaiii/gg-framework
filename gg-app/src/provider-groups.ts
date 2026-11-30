/**
 * How the AI Providers page groups providers: by where the lab is based, with
 * gateways (many labs' models behind one key) on their own. Keys match
 * `AuthProviderMeta.value`. A provider missing here lands in "Other" rather
 * than disappearing, so a new provider shows up before this table learns it.
 */
export type ProviderGroupId = "us" | "cn" | "jp" | "gw" | "other";

export interface ProviderGroupMeta {
  readonly id: ProviderGroupId;
  readonly name: string;
}

export const PROVIDER_GROUPS: readonly ProviderGroupMeta[] = [
  { id: "us", name: "United States" },
  { id: "cn", name: "China" },
  { id: "jp", name: "Japan" },
  { id: "gw", name: "Gateways" },
  { id: "other", name: "Other" },
];

const COUNTRY: Record<string, ProviderGroupId> = {
  anthropic: "us",
  openai: "us",
  gemini: "us",
  xai: "us",
  moonshot: "cn",
  glm: "cn",
  minimax: "cn",
  xiaomi: "cn",
  deepseek: "cn",
  sakana: "jp",
  openrouter: "gw",
  huggingface: "gw",
  "opencode-go": "gw",
  opencode: "gw",
};

export function providerGroupOf(value: string): ProviderGroupId {
  return COUNTRY[value] ?? "other";
}

/** The non-empty groups in display order, each keeping the providers' own order. */
export function groupProviders<T extends { value: string }>(
  providers: readonly T[],
): { group: ProviderGroupMeta; providers: T[] }[] {
  return PROVIDER_GROUPS.map((group) => ({
    group,
    providers: providers.filter((p) => providerGroupOf(p.value) === group.id),
  })).filter((g) => g.providers.length > 0);
}
