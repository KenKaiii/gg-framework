import { z } from "zod";
import type { AgentTool } from "@kenkaiiii/gg-agent";
import { openBrowser } from "../utils/open-browser.js";

/** What the app's live preview reports back (app-sidecar/live-preview/manager.ts). */
export interface LivePreviewResult {
  running: boolean;
  url: string | null;
  target: string | null;
  needsUrl?: boolean;
  /** The window shows it in the app's own preview panel: no browser tab. */
  inApp?: boolean;
  error?: string;
}

/** What the agent asked for: a dev server address, or project folders to serve. */
export interface LivePreviewArgs {
  url?: string;
  serve?: string[];
  device?: boolean;
  rebuild?: string;
  run?: string;
}

export type LivePreviewHandler = (args: LivePreviewArgs) => Promise<LivePreviewResult>;

const LivePreviewParams = z.object({
  url: z
    .string()
    .optional()
    .describe("Dev server address, e.g. localhost:3000; omit to use the running one"),
  serve: z
    .array(z.string())
    .max(10)
    .optional()
    .describe(
      "No dev server: project folders to serve as they are, in lookup order, e.g. " +
        '["public"] or ["."]; a bundler watching into a folder works too. Never copy files to serve them.',
    ),
  device: z
    .boolean()
    .optional()
    .describe(
      "Phone app: show the booted iOS Simulator or Android emulator (start the app on it first)",
    ),
  rebuild: z
    .string()
    .optional()
    .describe(
      "Native app (Swift, Kotlin, desktop): one command that rebuilds and relaunches it; GG runs it after each change",
    ),
  run: z
    .string()
    .optional()
    .describe(
      "Command-line app: the command GG runs now and after each change, showing its output",
    ),
});

/**
 * Open the project's running web app in the user's browser with GG Coder's
 * chat on it. Registered only in the desktop app's code windows, where the
 * sidecar can serve the preview.
 */
export function createLivePreviewTool(
  start: LivePreviewHandler,
  open: (url: string) => void = openBrowser,
): AgentTool<typeof LivePreviewParams> {
  return {
    name: "live_preview",
    description:
      "Show the project's web app in the live preview (the window's preview panel, or the user's " +
      "browser with GG Coder's chat on it), so they can point at elements and ask for changes. " +
      "It stays current on its own as files change. Start the project's dev server in the " +
      "background first and omit `url` to use it; with no dev server, pass `serve`.",
    parameters: LivePreviewParams,
    executionMode: "sequential",
    async execute({ url, serve, device, rebuild, run }) {
      const folders = serve?.map((f) => f.trim()).filter(Boolean);
      const status = await start({
        ...(url?.trim() ? { url: url.trim() } : {}),
        ...(folders && folders.length > 0 ? { serve: folders } : {}),
        ...(device ? { device: true } : {}),
        ...(rebuild?.trim() ? { rebuild: rebuild.trim() } : {}),
        ...(run?.trim() ? { run: run.trim() } : {}),
      });
      const app = device
        ? "the running simulator or emulator"
        : run?.trim()
          ? `the output of \`${run.trim()}\``
          : rebuild?.trim()
            ? "the app's build output (the app keeps its own window)"
            : null;
      if (status.running && status.url && app) {
        const where = status.inApp ? "the preview panel beside this chat" : status.url;
        if (!status.inApp) open(status.url);
        const after = run?.trim()
          ? "GG re-runs it after each change."
          : rebuild?.trim()
            ? "GG runs the rebuild command after each change; you don't need to."
            : "It updates on its own as files change.";
        return `Live preview is showing ${app} in ${where}. ${after}`;
      }
      if (status.running && status.url && status.inApp) {
        return (
          `Live preview is showing ${status.target} in the preview panel beside this chat. ` +
          "It updates there on its own as files change, so no browser tab was opened."
        );
      }
      if (status.running && status.url) {
        open(status.url);
        return (
          `Live preview is open in the user's browser at ${status.url}, showing ${status.target}. ` +
          "Messages sent from it go to a separate live preview chat, not this one."
        );
      }
      if (status.needsUrl) {
        return (
          "No web app is running for this project (an API alone can't be previewed). Start the " +
          "dev server that serves its UI in a browser with run_in_background, wait until it " +
          "prints its local address, then call live_preview again (or pass `url`). A project " +
          "with no dev server: pass `serve` with the folders holding its pages."
        );
      }
      return `Error: ${status.error ?? "the live preview didn't start."}`;
    },
  };
}
