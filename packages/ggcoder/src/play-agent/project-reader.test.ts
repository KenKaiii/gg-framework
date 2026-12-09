import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  cleanAbout,
  createProjectReaders,
  describeProject,
  fallbackAbout,
  READER_PROMPT,
} from "./project-reader.js";

describe("project reader", () => {
  let tmp: string;
  let project: string;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), "gg-reader-"));
    project = path.join(tmp, "yaatuber");
    await fs.mkdir(project);
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it("asks for a few plain lines and never a change", () => {
    expect(READER_PROMPT).toContain("2 or 3 short lines");
    expect(READER_PROMPT).toContain("never change anything");
  });

  it("cleans an answer to at most 3 plain lines", () => {
    expect(
      cleanAbout(
        "# Yaatuber\n\n- **A video editor** for YouTubers.\n2. React + Tauri\nThree\nFour",
      ),
    ).toBe("Yaatuber\nA video editor for YouTubers.\nReact + Tauri");
    expect(cleanAbout("x".repeat(700))).toHaveLength(200);
    // A long line keeps its first sentence, or is cut at a word.
    const long = `Content Cat is an AI video app. ${"It has many nodes and models. ".repeat(10)}`;
    expect(cleanAbout(long)).toBe("Content Cat is an AI video app.");
    const words = cleanAbout("word ".repeat(80));
    expect(words.endsWith("word…")).toBe(true);
    expect(words.length).toBeLessThanOrEqual(200);
    expect(cleanAbout("  \n```\ncode\n```\n")).toBe("");
  });

  it("falls back to the folder name and the README's first line of prose", async () => {
    expect(await fallbackAbout(project)).toBe("yaatuber");
    await fs.writeFile(
      path.join(project, "README.md"),
      "# yaatuber\n[![ci](x)](y)\n\nA video editor for YouTube creators.\n",
    );
    expect(await fallbackAbout(project)).toBe("yaatuber: A video editor for YouTube creators.");
    await fs.writeFile(path.join(project, "README.md"), "# The Editor\n");
    expect(await fallbackAbout(project)).toBe("yaatuber: The Editor");
  });

  it("uses the reader's answer, or the fallback when it fails, says nothing or runs too long", async () => {
    expect(await describeProject(async () => "A video editor.\nTauri app.", project)).toBe(
      "A video editor.\nTauri app.",
    );
    expect(
      await describeProject(async () => {
        throw new Error("model down");
      }, project),
    ).toBe("yaatuber");
    expect(await describeProject(async () => "  ", project)).toBe("yaatuber");
    let aborted = false;
    const slow = (_dir: string, signal: AbortSignal): Promise<string> =>
      new Promise(() => {
        signal.addEventListener("abort", () => {
          aborted = true;
        });
      });
    expect(await describeProject(slow, project, 20)).toBe("yaatuber");
    expect(aborted).toBe(true);
  });

  it("runs at most 3 readers at once, skips duplicates and saves each", async () => {
    let active = 0;
    let peak = 0;
    const saved: string[] = [];
    let changes = 0;
    const readers = createProjectReaders({
      concurrency: 3,
      read: async (dir) => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 5));
        active--;
        return `about ${path.basename(dir)}`;
      },
      save: async (channelId, folder, text) => {
        saved.push(`${channelId}:${path.basename(folder)}=${text}`);
      },
      onChange: () => changes++,
    });
    const folders = ["a", "b", "c", "d", "e"].map((n) => path.join(tmp, n));
    readers.queue("crew", folders);
    readers.queue("crew", [folders[0]!]);
    readers.queue("other", [folders[0]!]);
    expect(readers.readingFor("crew")).toEqual(folders);
    expect(readers.readingFor("other")).toEqual([folders[0]]);
    await readers.idle();
    expect(peak).toBe(3);
    expect(saved).toHaveLength(6);
    expect(saved).toContain("crew:e=about e");
    expect(readers.readingFor("crew")).toEqual([]);
    expect(changes).toBeGreaterThan(0);
  });

  it("reports a failed save and keeps going", async () => {
    const errors: string[] = [];
    const readers = createProjectReaders({
      read: async () => "x",
      save: async (_c, folder) => {
        if (folder.endsWith("a")) throw new Error("gone");
      },
      onChange: () => {},
      onError: (_e, _c, folder) => errors.push(path.basename(folder)),
    });
    readers.queue("crew", [path.join(tmp, "a"), path.join(tmp, "b")]);
    await readers.idle();
    expect(errors).toEqual(["a"]);
  });
});
