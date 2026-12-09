import type { PlayChannel, PlayWatch } from "./agent";

type WatchedChannel = Pick<PlayChannel, "folders" | "watch" | "projectWatch">;

/** One watcher across a channel's projects: on for all, off for all, or mixed. */
export type PlayWatchAcross = boolean | "mixed";

/** A project's watchers: its own entry, else the channel default. */
export function projectWatchOf(channel: WatchedChannel, folder: string): PlayWatch {
  return channel.projectWatch[folder] ?? channel.watch;
}

/** Each watcher across a channel's projects; with none, the channel default. */
export function allWatch(channel: WatchedChannel): { ci: PlayWatchAcross; pr: PlayWatchAcross } {
  const across = (key: keyof PlayWatch): PlayWatchAcross => {
    if (channel.folders.length === 0) return channel.watch[key];
    const on = channel.folders.filter((f) => projectWatchOf(channel, f)[key]).length;
    return on === channel.folders.length ? true : on === 0 ? false : "mixed";
  };
  return { ci: across("ci"), pr: across("pr") };
}

/**
 * A channel's watchers after a change, as play-channels.ts makes it: a project's
 * own (`folder`), or all projects and the default (`folder` null).
 */
export function applyWatch(
  channel: WatchedChannel,
  folder: string | null,
  patch: Partial<PlayWatch>,
): Pick<PlayChannel, "watch" | "projectWatch"> {
  if (folder !== null) {
    if (!channel.folders.includes(folder)) return channel;
    return {
      watch: channel.watch,
      projectWatch: {
        ...channel.projectWatch,
        [folder]: { ...projectWatchOf(channel, folder), ...patch },
      },
    };
  }
  const projectWatch: Record<string, PlayWatch> = {};
  for (const [f, w] of Object.entries(channel.projectWatch)) projectWatch[f] = { ...w, ...patch };
  return { watch: { ...channel.watch, ...patch }, projectWatch };
}
