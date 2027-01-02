import type { ProviderToolsStatus } from "./agent";

const version = (value: unknown) =>
  typeof value === "string" && /^\d{1,8}\.\d{1,8}\.\d{1,8}$/.test(value);
const optionalVersion = (value: unknown) => value === null || version(value);

export function isProviderToolsStatus(value: unknown): value is ProviderToolsStatus {
  if (typeof value !== "object" || !value) return false;
  const { claude, ollama } = value as Partial<ProviderToolsStatus>;
  return (
    !!claude &&
    !!ollama &&
    typeof claude.supported === "boolean" &&
    version(claude.target) &&
    optionalVersion(claude.installed) &&
    ["idle", "download", "verify", "extract", "failed"].includes(claude.phase) &&
    (claude.percent === null ||
      (Number.isInteger(claude.percent) && claude.percent >= 0 && claude.percent <= 100)) &&
    optionalVersion(ollama.installed) &&
    optionalVersion(ollama.update) &&
    typeof ollama.checkFailed === "boolean" &&
    typeof ollama.probeFailed === "boolean"
  );
}
