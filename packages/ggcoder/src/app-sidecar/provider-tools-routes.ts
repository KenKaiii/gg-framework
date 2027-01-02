import type http from "node:http";
import { claudeCodeInstallStatus, ensureClaudeCodeBinary } from "@kenkaiiii/gg-core";
import type { ProviderToolsStatus } from "@kenkaiiii/gg-protocol";
import { daemonJson } from "./http.js";
import { latestOllama, ollamaUpdate, probeOllama } from "./provider-tools-ollama.js";

export function createProviderTools(
  deps = { claudeCodeInstallStatus, ensureClaudeCodeBinary, latestOllama, probeOllama },
) {
  let phase: ProviderToolsStatus["claude"]["phase"] = "idle";
  let percent: number | null = null;
  let client: Awaited<ReturnType<typeof probeOllama>> | undefined;
  let probing: Promise<void> | undefined;
  let checking: Promise<void> | undefined;
  let latest: string | null = null;
  let checkFailed = false;

  function probe() {
    return (probing ??= deps
      .probeOllama()
      .then((value) => {
        client = value;
      })
      .finally(() => {
        probing = undefined;
      }));
  }

  function check() {
    return (checking ??= Promise.all([probe(), deps.latestOllama()])
      .then(([, version]) => {
        latest = version;
        checkFailed = version === null;
      })
      .finally(() => {
        checking = undefined;
      }));
  }

  function install() {
    const status = deps.claudeCodeInstallStatus();
    if (
      !status.supported ||
      status.installed === status.target ||
      (phase !== "idle" && phase !== "failed")
    )
      return;
    phase = "download";
    percent = null;
    void deps
      .ensureClaudeCodeBinary({
        onProgress(progress) {
          phase = progress.phase;
          percent =
            progress.phase === "download" && progress.totalBytes && progress.totalBytes > 0
              ? Math.min(100, Math.floor((progress.receivedBytes * 100) / progress.totalBytes))
              : null;
        },
      })
      .then(
        () => {
          phase = "idle";
          percent = null;
        },
        () => {
          phase = "failed";
          percent = null;
        },
      );
  }

  return async (action: "status" | "check" | "install"): Promise<ProviderToolsStatus> => {
    if (action === "install") install();
    if (action === "check") await check();
    else if (!client) await probe();
    const status = deps.claudeCodeInstallStatus();
    if (phase === "failed" && status.installed === status.target) phase = "idle";
    const { installed, probeFailed } = client!;
    return {
      claude: { ...status, phase, percent },
      ollama: { installed, probeFailed, checkFailed, update: ollamaUpdate(installed, latest) },
    };
  };
}

export function handleProviderToolRoutes(
  tools: ReturnType<typeof createProviderTools>,
  res: http.ServerResponse,
  url: string,
  method: string,
): boolean {
  const action =
    method === "GET" && url === "/provider-tools"
      ? "status"
      : method === "POST" && url === "/provider-tools/check"
        ? "check"
        : method === "POST" && url === "/provider-tools/claude/install"
          ? "install"
          : null;
  if (!action) return false;
  void tools(action).then(
    (status) => {
      if (!res.destroyed) daemonJson(res, 200, status);
    },
    () => {
      if (!res.destroyed) daemonJson(res, 500, { error: "Could not read provider tools." });
    },
  );
  return true;
}
