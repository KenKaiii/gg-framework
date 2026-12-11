// Proofs and their media for the app and the phone gateway: list, one Proof,
// and media files with HTTP Range (phones' video players require it).
import type http from "node:http";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { listProofs, readProof } from "@kenkaiiii/gg-engine/internal/core/proof-store.js";
import { json } from "./http.js";

const MEDIA_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".vtt": "text/vtt",
  ".html": "text/html; charset=utf-8",
};

/** Folders under a project whose files the app and phone may read: Proofs and tool captures. */
export const mediaRoots = (cwd: string): string[] =>
  [path.join(".gg", "proof"), path.join(".gg", "browser"), path.join(".gg", "device")].map((p) =>
    path.join(cwd, p),
  );

/** The real path of `file` when it sits inside one of `roots` and is a media file, else null. */
export async function checkedMediaFile(
  file: string,
  roots: readonly string[],
): Promise<string | null> {
  if (!file || !path.isAbsolute(file)) return null;
  if (!MEDIA_TYPES[path.extname(file).toLowerCase()]) return null;
  const real = await fs.realpath(file).catch(() => null);
  if (!real) return null;
  for (const root of roots) {
    const r = await fs.realpath(root).catch(() => null);
    if (r && real.startsWith(r + path.sep)) return real;
  }
  return null;
}

/** `bytes=a-b`, `bytes=a-` or `bytes=-n` → an inclusive range, "bad" when unsatisfiable, null when absent. */
export function parseRange(
  header: string | undefined,
  size: number,
): { start: number; end: number } | "bad" | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return "bad";
  let start: number;
  let end: number;
  if (m[1] === "") {
    const n = Number(m[2]);
    if (n === 0) return "bad";
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) return "bad";
  return { start, end };
}

/** Send a checked file, honouring Range and HEAD. */
export async function sendMediaFile(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  file: string,
): Promise<void> {
  const st = await fs.stat(file).catch(() => null);
  if (!st?.isFile()) {
    json(res, 404, { error: "not found" });
    return;
  }
  const type = MEDIA_TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";
  const range = parseRange(req.headers.range, st.size);
  const base = {
    "content-type": type,
    "accept-ranges": "bytes",
    "cache-control": "private, max-age=3600",
  };
  if (range === "bad") {
    res.writeHead(416, { ...base, "content-range": `bytes */${st.size}` });
    res.end();
    return;
  }
  const { start, end } = range ?? { start: 0, end: st.size - 1 };
  const headers = {
    ...base,
    "content-length": String(Math.max(0, end - start + 1)),
    ...(range ? { "content-range": `bytes ${start}-${end}/${st.size}` } : {}),
  };
  res.writeHead(range ? 206 : 200, headers);
  if (req.method === "HEAD" || st.size === 0) {
    res.end();
    return;
  }
  const stream = createReadStream(file, { start, end });
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}

/** Largest part `/proofs/media-part` sends; base64 JSON must fit the phone link's frames. */
export const MEDIA_PART_MAX = 2 * 1024 * 1024;

/** One base64 slice of a checked file, for links that carry JSON only. */
export async function readMediaPart(
  file: string,
  offset: number,
  length: number,
): Promise<{ mediaType: string; size: number; offset: number; data: string } | "bad"> {
  const fh = await fs.open(file, "r");
  try {
    const { size } = await fh.stat();
    if (offset > size || (offset === size && size > 0)) return "bad";
    const buf = Buffer.alloc(Math.min(length, size - offset));
    const { bytesRead } = await fh.read(buf, 0, buf.length, offset);
    return {
      mediaType: MEDIA_TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream",
      size,
      offset,
      data: buf.subarray(0, bytesRead).toString("base64"),
    };
  } finally {
    await fh.close();
  }
}

export interface ProofRouteContext {
  readonly cwd: string;
}

/** GET /proofs, GET /proofs/get?id=, GET|HEAD /proofs/media?path=, GET /proofs/media-part?path=&offset=&length= */
export function handleProofRoutes(
  ctx: ProofRouteContext,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: string,
  method: string,
): boolean {
  const u = new URL(url, "http://local");
  if (method === "GET" && u.pathname === "/proofs") {
    void listProofs(ctx.cwd).then(
      (proofs) => json(res, 200, { proofs }),
      (err: unknown) => json(res, 500, { error: String(err) }),
    );
    return true;
  }
  if (method === "GET" && u.pathname === "/proofs/get") {
    void readProof(ctx.cwd, u.searchParams.get("id") ?? "").then(
      (proof) => (proof ? json(res, 200, { proof }) : json(res, 404, { error: "no such proof" })),
      (err: unknown) => json(res, 500, { error: String(err) }),
    );
    return true;
  }
  if ((method === "GET" || method === "HEAD") && u.pathname === "/proofs/media") {
    void (async () => {
      const file = await checkedMediaFile(u.searchParams.get("path") ?? "", mediaRoots(ctx.cwd));
      if (!file) {
        json(res, 404, { error: "not found" });
        return;
      }
      await sendMediaFile(req, res, file);
    })().catch((err: unknown) => {
      if (!res.headersSent) json(res, 500, { error: String(err) });
    });
    return true;
  }
  if (method === "GET" && u.pathname === "/proofs/media-part") {
    const offset = Number(u.searchParams.get("offset") ?? "0");
    const length = Number(u.searchParams.get("length") ?? String(MEDIA_PART_MAX));
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      !Number.isSafeInteger(length) ||
      length < 1
    ) {
      json(res, 400, { error: "offset and length must be whole numbers" });
      return true;
    }
    void (async () => {
      const file = await checkedMediaFile(u.searchParams.get("path") ?? "", mediaRoots(ctx.cwd));
      if (!file) {
        json(res, 404, { error: "not found" });
        return;
      }
      const part = await readMediaPart(file, offset, Math.min(length, MEDIA_PART_MAX));
      if (part === "bad") json(res, 416, { error: "offset is past the end" });
      else json(res, 200, part);
    })().catch((err: unknown) => {
      if (!res.headersSent) json(res, 500, { error: String(err) });
    });
    return true;
  }
  return false;
}
