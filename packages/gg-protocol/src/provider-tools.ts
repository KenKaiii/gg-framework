export interface ProviderToolsStatus {
  claude: {
    supported: boolean;
    installed: string | null;
    target: string;
    phase: "idle" | "download" | "verify" | "extract" | "failed";
    percent: number | null;
  };
  ollama: {
    installed: string | null;
    update: string | null;
    probeFailed: boolean;
    checkFailed: boolean;
  };
}
