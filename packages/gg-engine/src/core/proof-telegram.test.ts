import os from "node:os";
import path from "node:path";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Proof } from "@kenkaiiii/gg-protocol";
import { proofText, sendProofToTelegram, type ProofBot } from "./proof-telegram.js";
import { TelegramBot } from "./telegram.js";

const proof = (dir: string, over: Partial<Proof> = {}): Proof => ({
  id: "p",
  title: "Login works",
  stage: "pass",
  target: "web",
  createdAt: "",
  updatedAt: "",
  cwd: dir,
  plan: [],
  steps: [
    { title: "Open login", status: "pass" },
    { title: "Sign in", status: "pass", detail: "Dashboard shows" },
  ],
  summary: "Signed in.",
  evidence: [
    { kind: "image", path: path.join(dir, "a.png"), mediaType: "image/png" },
    { kind: "image", path: path.join(dir, "b.png"), mediaType: "image/png" },
    {
      kind: "video",
      path: path.join(dir, "v.mp4"),
      mediaType: "video/mp4",
      poster: path.join(dir, "v.jpg"),
      durationMs: 9000,
    },
  ],
  ...over,
});

describe("sendProofToTelegram", () => {
  let dir: string;
  afterEach(async () => {
    vi.unstubAllGlobals();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("sends the verdict, an album of shots and the clip with its poster", async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "gg-tg-"));
    for (const f of ["a.png", "b.png", "v.mp4", "v.jpg"]) await writeFile(path.join(dir, f), "x");
    const calls: string[] = [];
    const bot: ProofBot = {
      sendPlain: vi.fn(
        async (_c: number, t: string) => void calls.push(`text:${t.split("\n")[0]}`),
      ),
      sendPhoto: vi.fn(async () => true),
      sendMediaGroup: vi.fn(
        async (_c: number, p: string[]) => (calls.push(`album:${p.length}`), true),
      ),
      sendVideo: vi.fn(
        async (_c: number, f: string, o: { thumbnail?: string }) => (
          calls.push(`video:${path.basename(f)}:${path.basename(o.thumbnail ?? "")}`),
          true
        ),
      ),
      sendDocument: vi.fn(async () => true),
    };
    await sendProofToTelegram(bot, 7, proof(dir));
    expect(calls).toEqual(["text:✅ PASS  Login works", "album:2", "video:v.mp4:v.jpg"]);
    expect(proofText(proof(dir))).toContain("✓ Sign in — Dashboard shows");
  });

  it("uploads files as multipart with the chat id and the poster as thumbnail", async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "gg-tg-"));
    await writeFile(path.join(dir, "v.mp4"), "mp4bytes");
    await writeFile(path.join(dir, "v.jpg"), "jpg");
    const seen: { url: string; form: FormData }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: { body: FormData }) => {
        seen.push({ url, form: init.body });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );
    const bot = new TelegramBot({ botToken: "123:abc", allowedUserId: 1 });
    expect(
      await bot.sendVideo(42, path.join(dir, "v.mp4"), {
        thumbnail: path.join(dir, "v.jpg"),
        durationMs: 9400,
      }),
    ).toBe(true);
    expect(seen[0]!.url).toBe("https://api.telegram.org/bot123:abc/sendVideo");
    const form = seen[0]!.form;
    expect(form.get("chat_id")).toBe("42");
    expect(form.get("duration")).toBe("9");
    expect((form.get("video") as File).name).toBe("v.mp4");
    expect((form.get("video") as File).type).toBe("video/mp4");
    expect(await (form.get("video") as File).text()).toBe("mp4bytes");
    expect((form.get("thumbnail") as File).name).toBe("v.jpg");
  });
});
