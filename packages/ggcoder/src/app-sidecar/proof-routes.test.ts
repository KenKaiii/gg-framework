import http from "node:http";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProof, updateProof } from "@kenkaiiii/gg-engine/internal/core/proof-store.js";
import { checkedMediaFile, handleProofRoutes, mediaRoots, parseRange } from "./proof-routes.js";

describe("parseRange", () => {
  it("reads open, closed and suffix ranges and rejects the rest", () => {
    expect(parseRange(undefined, 100)).toBeNull();
    expect(parseRange("bytes=0-9", 100)).toEqual({ start: 0, end: 9 });
    expect(parseRange("bytes=90-", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=0-500", 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange("bytes=100-", 100)).toBe("bad");
    expect(parseRange("bytes=5-1", 100)).toBe("bad");
    expect(parseRange("items=0-1", 100)).toBe("bad");
  });
});

describe("proof routes", () => {
  let cwd: string;
  let base: string;
  let server: http.Server;
  let video: string;
  let proofId: string;

  beforeAll(async () => {
    cwd = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "gg-proof-routes-")));
    await fs.mkdir(path.join(cwd, ".gg", "browser"), { recursive: true });
    video = path.join(cwd, ".gg", "browser", "video-1.mp4");
    await fs.writeFile(video, Buffer.from("0123456789abcdef"));
    await fs.writeFile(path.join(cwd, "secret.png"), "nope");
    const p = await createProof(cwd, { title: "Login", target: "web", plan: ["Sign in"] });
    await updateProof(cwd, p.id, {
      stage: "pass",
      steps: [{ title: "Sign in", status: "pass", evidence: [video] }],
    });
    proofId = p.id;
    server = http.createServer((req, res) => {
      if (!handleProofRoutes({ cwd }, req, res, req.url ?? "/", req.method ?? "GET")) {
        res.statusCode = 404;
        res.end();
      }
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    server.close();
    await fs.rm(cwd, { recursive: true, force: true });
  });

  it("lists Proofs and returns one by id", async () => {
    const list = (await (await fetch(`${base}/proofs`)).json()) as { proofs: { id: string }[] };
    expect(list.proofs.map((p) => p.id)).toEqual([proofId]);
    const one = (await (await fetch(`${base}/proofs/get?id=${proofId}`)).json()) as {
      proof: { stage: string };
    };
    expect(one.proof.stage).toBe("pass");
    expect((await fetch(`${base}/proofs/get?id=..%2F..`)).status).toBe(404);
  });

  it("serves media whole and by range, and refuses files outside the media folders", async () => {
    const q = (p: string) => `${base}/proofs/media?path=${encodeURIComponent(p)}`;
    const whole = await fetch(q(video));
    expect(whole.status).toBe(200);
    expect(whole.headers.get("accept-ranges")).toBe("bytes");
    expect(whole.headers.get("content-type")).toBe("video/mp4");
    expect(await whole.text()).toBe("0123456789abcdef");
    const part = await fetch(q(video), { headers: { range: "bytes=4-7" } });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 4-7/16");
    expect(await part.text()).toBe("4567");
    expect((await fetch(q(video), { headers: { range: "bytes=99-" } })).status).toBe(416);
    expect((await fetch(q(path.join(cwd, "secret.png")))).status).toBe(404);
    expect(
      (await fetch(q(path.join(cwd, ".gg", "browser", "..", "..", "secret.png")))).status,
    ).toBe(404);
  });

  it("sends media in base64 parts that join to the file", async () => {
    type Part = { mediaType: string; size: number; offset: number; data: string };
    const q = (p: string, offset: number, length: number) =>
      `${base}/proofs/media-part?path=${encodeURIComponent(p)}&offset=${offset}&length=${length}`;
    const chunks: Buffer[] = [];
    let offset = 0;
    for (;;) {
      const r = await fetch(q(video, offset, 5));
      expect(r.status).toBe(200);
      const part = (await r.json()) as Part;
      expect(part).toMatchObject({ mediaType: "video/mp4", size: 16, offset });
      const bytes = Buffer.from(part.data, "base64");
      chunks.push(bytes);
      offset += bytes.length;
      if (offset >= part.size) break;
    }
    expect(Buffer.concat(chunks).toString()).toBe("0123456789abcdef");
    expect((await fetch(q(video, 16, 5))).status).toBe(416);
    expect((await fetch(q(video, -1, 5))).status).toBe(400);
    expect((await fetch(q(video, 0, 0))).status).toBe(400);
    expect((await fetch(q(path.join(cwd, "secret.png"), 0, 5))).status).toBe(404);
    expect(
      (await fetch(q(path.join(cwd, ".gg", "browser", "..", "..", "secret.png"), 0, 5))).status,
    ).toBe(404);
  });

  it("only accepts media types inside the roots", async () => {
    await fs.writeFile(path.join(cwd, ".gg", "browser", "notes.txt"), "x");
    expect(
      await checkedMediaFile(path.join(cwd, ".gg", "browser", "notes.txt"), mediaRoots(cwd)),
    ).toBeNull();
    expect(await checkedMediaFile("relative.mp4", mediaRoots(cwd))).toBeNull();
    expect(await checkedMediaFile(video, mediaRoots(cwd))).toBe(video);
  });
});
