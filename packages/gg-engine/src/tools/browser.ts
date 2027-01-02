import { z } from "zod";
import type { AgentTool, StructuredToolResult, ToolContext } from "@kenkaiiii/gg-agent";
import { downscaleForPreview, shrinkToFit } from "../utils/image.js";
import { BROWSER_API_NAMES, createBrowserApi, type Screenshot, type Video } from "./browser-api.js";
import { runBrowserScript, type ScriptOutcome } from "./browser-sandbox.js";
import { BrowserUnavailableError, type BrowserManager } from "./browser-session.js";

export { BrowserManager } from "./browser-session.js";

export const BROWSER_SCRIPT_TIMEOUT_MS = 120_000;
export const MAX_BROWSER_OUTPUT = 10_000;
// Each attached image costs the model ~1-2k tokens; later ones stay on disk.
export const MAX_BROWSER_IMAGES = 4;

// Wording and API tuned in bench/browser-tools: one script per flow took about
// half the turns of one tool call per step (Opus and Haiku).
const DESCRIPTION = `Test a real web page in one multi-step async JS call. Return or log() results. Page persists. Screenshots, new console errors and failed/slow requests attached. Sandbox: only these functions and in-page fetch.
Target: ref "e12", visible text, {role,name}, {label} or {selector}; optional nth.
open(url) → controls with refs
snapshot({interactiveOnly}) → tree with refs
click(target,{double}), fill({Label:value,...} or [{...target,value,type:"checkbox"|"radio"|"combobox"}],{submit}) → changes
check({text|texts|url|page_title|...target,state,value,count,timeout_ms}) → {pass,detail}; retries for 3000ms by default
resize(width,height) → shown/hidden elements
screenshot({full_page,element,as,if_changed,annotate}) → path; as names a shot, if_changed skips duplicates, annotate:[target|{target,label}] draws boxes
variants({widths:[1280,390],schemes:["light","dark"]}) → grid + overflow warnings
compare({before,after}) → named shots side by side (after defaults to current page)
scheme("light"|"dark"|null) → emulate prefers-color-scheme across tabs
record({title,steps}) starts video across calls; note(text) captions it; stop({verdict:"pass"|"fail"|"partial",title,lines}) saves with cursor, clicks and end slide
evaluate(fnOrExpression,arg) → page result
problems() → all console errors and failed requests
Return only needed output; cut at ${MAX_BROWSER_OUTPUT.toLocaleString("en")} characters.`;

const BrowserParams = z.object({
  code: z.string().min(1).describe("Async function body; use await and return"),
});

const pretty = (v: unknown): string => {
  try {
    return typeof v === "string" ? v : (JSON.stringify(v, null, 2) ?? String(v));
  } catch {
    return String(v);
  }
};

export function createBrowserTool(
  cwd: string,
  manager: BrowserManager,
): AgentTool<typeof BrowserParams> {
  return {
    name: "browser",
    description: DESCRIPTION,
    parameters: BrowserParams,
    executionMode: "sequential",
    timeoutMs: BROWSER_SCRIPT_TIMEOUT_MS + 30_000,
    async execute(
      args: z.infer<typeof BrowserParams>,
      context: ToolContext,
    ): Promise<string | StructuredToolResult> {
      if (context.signal.aborted) return "Browser script aborted before it started.";
      const shots: Screenshot[] = [];
      const videos: Video[] = [];
      const release = manager.acquire();
      let outcome: ScriptOutcome;
      try {
        try {
          await manager.page();
        } catch (err) {
          if (err instanceof BrowserUnavailableError) return err.message;
          return `Browser failed to start: ${err instanceof Error ? err.message : String(err)}`;
        }
        outcome = await runBrowserScript(
          args.code,
          BROWSER_API_NAMES,
          createBrowserApi(manager, cwd, shots, videos, context.signal, context.runSignal),
          { timeoutMs: BROWSER_SCRIPT_TIMEOUT_MS, signal: context.signal },
        );
        if (context.signal.aborted || outcome.timedOut) await manager.cancelRecording();
      } finally {
        release();
      }

      // Logs survive a failed script, so the model sees how far it got.
      const sections: string[] = [];
      if (outcome.logs.length) sections.push(`Log:\n${outcome.logs.join("\n")}`);
      if (outcome.error) sections.push(`Script failed: ${outcome.error}`);
      else if (outcome.result) sections.push(`Result: ${pretty(outcome.result.value)}`);
      let text = sections.join("\n\n") || "Done (no return value or logs).";
      // The point of a script is filtering in it; a page or bundle dump would flood the context.
      if (text.length > MAX_BROWSER_OUTPUT)
        text =
          `${text.slice(0, MAX_BROWSER_OUTPUT)}\n… output cut to ${MAX_BROWSER_OUTPUT.toLocaleString("en")} of ` +
          `${text.length.toLocaleString("en")} characters. Filter inside the script and return only what you need.`;

      const { problems, events } = manager.newSince(manager.reported);
      manager.reported = manager.mark();
      if (problems.length) text += `\n\nNew problems:\n${problems.join("\n")}`;
      if (events.length) text += `\n\nEvents:\n${events.join("\n")}`;
      if (manager.recording)
        text += `\n\nRecording in progress (${Math.round((Date.now() - manager.recording.startedAt) / 1000)} s); call stop() to save it.`;

      // A video's first text block names its file so a resumed session can show it.
      const videoBlock = videos.length
        ? [{ type: "text" as const, text: `Videos → ${videos.map((v) => v.path).join(", ")}` }]
        : [];
      if (!shots.length)
        return videos.length
          ? { content: [...videoBlock, { type: "text", text }], details: { videos } }
          : text;
      const attached = shots.slice(0, MAX_BROWSER_IMAGES);
      if (shots.length > attached.length)
        text += `\n\n${shots.length - attached.length} more screenshot(s) saved but not attached: ${shots
          .slice(attached.length)
          .map((s) => s.path)
          .join(", ")}`;
      const images: { type: "image"; mediaType: string; data: string }[] = [];
      const imagePreviews: { base64: string; mediaType: string; path: string }[] = [];
      for (const shot of attached) {
        const { buffer, mediaType } = await shrinkToFit(shot.data, "image/png");
        images.push({ type: "image", mediaType, data: buffer.toString("base64") });
        const preview = await downscaleForPreview(buffer);
        imagePreviews.push({ base64: preview.toString("base64"), mediaType, path: shot.path });
      }
      return {
        // First line names the files so a resumed session can link each image.
        content: [
          { type: "text", text: `Screenshots → ${attached.map((s) => s.path).join(", ")}` },
          ...videoBlock,
          { type: "text", text },
          ...images,
        ],
        details: videos.length ? { imagePreviews, videos } : { imagePreviews },
      };
    },
  };
}
