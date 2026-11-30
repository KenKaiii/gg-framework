import type { PreviewStack } from "./agent";

// What the preview's start button says, and what it asks the window's GG to
// do, by how the project shows its UI.

export interface PreviewStart {
  /** The button's words. */
  label: string;
  /** How the request reads in the chat. */
  request: string;
  /** A line under the empty preview, or null. */
  note: string | null;
  /** What GG is asked to do. */
  prompt: string;
}

const OPEN =
  "in the background with run_in_background, wait until it prints its local address, then " +
  "open the live preview with the live_preview tool.";

/** Pure: the start button for a project's stack (null: not known yet, a web app's wording). */
export function previewStart(stack: PreviewStack | null): PreviewStart {
  switch (stack?.kind) {
    case "desktop":
      return {
        label: "Preview its UI",
        request: `Preview the ${stack.shell} app's UI`,
        note: `Its ${stack.shell} windows show here as web pages. Anything that needs the desktop app won't work.`,
        prompt:
          `This is a ${stack.shell} desktop app: its windows are web pages. Show them in the live ` +
          "preview instead of launching the desktop app. Start its frontend dev server if it has " +
          "one; otherwise build its UI files if they need bundling and serve them with a static " +
          `file server, ${OPEN} Open the main window's page. Then tell me in a line or two what ` +
          "needs the desktop app and won't work in the preview.",
      };
    case "site":
      return {
        label: "Serve its pages",
        request: "Serve the pages",
        note: null,
        prompt:
          "This project is plain web pages with no dev server. Serve the folder its pages are in " +
          `with a static file server ${OPEN}`,
      };
    default:
      return {
        label: "Start dev server",
        request: "Start the dev server",
        note: null,
        prompt:
          `Start the dev server that serves this project's UI in a browser, ${OPEN} An API ` +
          "server alone isn't enough. If its UI is web pages in a desktop app's windows, serve " +
          "those pages instead and tell me what needs the desktop app. Only if it has no web UI " +
          "at all, tell me that instead of starting anything.",
      };
  }
}
