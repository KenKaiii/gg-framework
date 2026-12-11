import { Channel, invoke } from "@tauri-apps/api/core";
import type { DownloadEvent, Update } from "@tauri-apps/plugin-updater";

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

/** Shown when an install keeps failing the way antivirus blocks look. */
export const BLOCKED_INSTALL_MESSAGE =
  "Your antivirus may have blocked the update. Allow GG Coder in it and try again, or use Download to get the latest version.";

/**
 * Access denied (os error 5) or a vanished download (os error 2): what an
 * antivirus quarantining or locking the installer looks like on Windows.
 */
export function isBlockedInstallError(message: string): boolean {
  return /os error [25]\b|access is denied/i.test(message);
}

/**
 * Download and install a pending update. Builds installed from the .rpm go
 * through the app's own installer (`install_rpm_update`): the plugin's bare
 * `rpm -U` is refused by RPM 6 for packages without a trusted GPG signature.
 * Every other build uses the plugin as before.
 */
export async function installUpdate(
  update: Pick<Update, "downloadAndInstall">,
  onEvent: (event: DownloadEvent) => void,
  call: Invoke = invoke,
): Promise<void> {
  const rpm = await call<boolean>("update_installs_rpm").catch(() => false);
  if (!rpm) {
    await update.downloadAndInstall(onEvent);
    return;
  }
  const channel = new Channel<DownloadEvent>();
  channel.onmessage = onEvent;
  await call("install_rpm_update", { onEvent: channel });
}
