import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type http from "node:http";
import { redactText, environmentSecrets } from "@kenkaiiii/gg-ai";
import type { ShareReviewRequest, ShareReviewResult, GitReview } from "@kenkaiiii/gg-protocol";
import { mediaKind, proofDir, readProof } from "@kenkaiiii/gg-engine/internal/core/proof-store.js";
import type { AgentSession } from "@kenkaiiii/gg-engine/internal/core/agent-session.js";
import { checkedMediaFile } from "./proof-routes.js";
import { completedReview } from "./workspace-activity.js";
import { gitReview } from "./review-routes.js";
import { json, readBody } from "./http.js";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const clean = (s: string) =>
  redactText(s, { secrets: environmentSecrets(process.env) })
    .replace(/(?:\/Users\/|\/home\/|[a-z]:[\\/]Users[\\/])[^\s/\\]+/gi, "~")
    .replace(
      /(?:password|token|secret|api[_-]?key|authorization|cookie)["']?\s*[:=].*/gi,
      "[redacted]",
    )
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[email]");
const escape = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const privatePath =
  /(?:^|\/)(?:\.env(?:\.|$)|\.npmrc|\.netrc|\.ssh|id_rsa|credentials|secrets)|\.(?:key|pem|p12|pfx)$/i;
const invalid = () => new Error("Selection unavailable");
function matches(bytes: Buffer, mime: string) {
  const head = bytes.subarray(0, 12).toString("hex");
  switch (mime) {
    case "image/png":
      return head.startsWith("89504e470d0a1a0a");
    case "image/jpeg":
      return head.startsWith("ffd8ff");
    case "image/gif":
      return head.startsWith("47494638");
    case "image/webp":
      return head.startsWith("52494646") && head.endsWith("57454250");
    case "video/webm":
      return head.startsWith("1a45dfa3");
    case "video/mp4":
    case "video/quicktime":
      return head.slice(8, 16) === "66747970";
    default:
      return false;
  }
}
export async function reviewDocument(
  cwd: string,
  review: GitReview,
  proofs: string[],
  selected?: string[],
): Promise<ShareReviewResult> {
  if (
    selected !== undefined &&
    (!Array.isArray(selected) ||
      !selected.length ||
      selected.length > 100 ||
      new Set(selected).size !== selected.length ||
      !selected.every((id) => typeof id === "string" && /^[a-f0-9]{64}$/.test(id)))
  )
    throw invalid();
  const result: ShareReviewResult = { choices: [], warning: review.omitted };
  const parts: string[] = [];
  const omit = () => {
    result.warning = "Some items are unavailable, sensitive, binary or too large.";
  };
  const add = (id: string, label: string, kind: "file" | "evidence") => {
    if (result.choices.some((c) => c.id === id)) return false;
    result.choices.push({ id, label: clean(label), kind });
    return selected?.includes(id);
  };
  for (const { path: name, previous, patch } of review.files) {
    if (
      privatePath.test(name) ||
      (previous && privatePath.test(previous)) ||
      !patch ||
      /GIT binary patch|Binary file|BEGIN [^\n]*PRIVATE KEY/.test(patch)
    ) {
      omit();
      continue;
    }
    if (add(hash(JSON.stringify([name, patch])), name, "file"))
      parts.push(
        `<section><h2>${escape(clean(name))}</h2><pre>${escape(clean(patch))}</pre></section>`,
      );
  }
  let remaining = 12 * 1024 * 1024;
  const base = await fs.realpath(cwd);
  for (const id of new Set(proofs.slice(-20))) {
    if (!/^[\w-]{1,80}$/.test(id)) {
      omit();
      continue;
    }
    const dir = proofDir(base, id),
      manifest = path.join(dir, "proof.json");
    if (
      (await fs.realpath(manifest).catch(() => null)) !== manifest ||
      (await fs.stat(manifest)).size > 512000
    ) {
      omit();
      continue;
    }
    const proof = await readProof(base, id);
    if (
      !proof ||
      proof.id !== id ||
      !Array.isArray(proof.evidence) ||
      !["pass", "fail", "partial"].includes(proof.stage)
    ) {
      omit();
      continue;
    }
    for (const media of proof.evidence.slice(0, 20)) {
      if (typeof media?.path !== "string") {
        omit();
        continue;
      }
      const root = path.join(dir, "media");
      const file = await checkedMediaFile(media.path, [root]);
      const kind = file && mediaKind(file);
      if (
        !file ||
        !kind ||
        path.dirname(file) !== root ||
        kind.mediaType !== media.mediaType ||
        kind.kind !== media.kind
      ) {
        omit();
        continue;
      }
      const stat = await fs.lstat(file).catch(() => null);
      if (!stat?.isFile() || stat.nlink !== 1 || !stat.size || stat.size > 12 * 1024 * 1024) {
        omit();
        continue;
      }
      const label = clean(`${proof.title} · ${proof.stage} · ${path.basename(file)}`);
      if (!add(hash(JSON.stringify([id, file, label, stat.size, stat.mtimeMs])), label, "evidence"))
        continue;
      if ((remaining -= stat.size) < 0) throw invalid();
      const bytes = await fs.readFile(file);
      if (bytes.length !== stat.size || !matches(bytes, kind.mediaType)) throw invalid();
      const src = `data:${kind.mediaType};base64,${bytes.toString("base64")}`;
      parts.push(
        `<section><h2>${escape(label)}</h2>${kind.kind === "image" ? `<img alt="Selected evidence" src="${src}">` : `<video controls src="${src}"></video>`}</section>`,
      );
    }
  }
  if (!selected) return result;
  if (parts.length !== selected.length) throw invalid();
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; media-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Review</title><style>body{color-scheme:light dark;font:1rem/1.5 system-ui;margin:2em auto;padding:0 1em;max-width:76ch;overflow-wrap:anywhere}h2{font-size:1em}pre{white-space:pre-wrap}img,video{max-width:100%}</style><h1>Review</h1>${parts.join("")}</html>`;
  return { ...result, html, digest: hash(html) };
}
export function shareReviewRoute(
  session: AgentSession,
  cwd: string,
  dir: string,
  req: http.IncomingMessage,
  res: http.ServerResponse,
) {
  void readBody(req, res, 16000).then(async (raw) => {
    if (raw === null) return;
    try {
      const { conversationId, scope, runId, selected, digest } = JSON.parse(
        raw,
      ) as ShareReviewRequest;
      if (
        !conversationId ||
        conversationId !== session.getState().conversationId ||
        !["turn", "all", "staged"].includes(scope)
      )
        throw invalid();
      const markers = session
        .getAppMarkers()
        .filter(
          (m) =>
            m.kind === "completed_reply" &&
            m.data.conversationId === conversationId &&
            (scope !== "turn" || (runId && m.data.runId === runId)),
        );
      const proofs = markers.flatMap((m) =>
        Array.isArray(m.data.proofs)
          ? m.data.proofs.filter((id): id is string => typeof id === "string")
          : [],
      );
      let review: GitReview;
      if (scope === "turn") {
        if (!runId || !markers.length) throw invalid();
        const saved = completedReview(conversationId, runId);
        review = saved
          ? {
              ...saved.review,
              ...(saved.turn.uncertain ? { omitted: "May include concurrent changes." } : {}),
            }
          : {
              files: [],
              selection: { paths: [], fingerprint: "" },
              omitted: "No turn patch available.",
            };
      } else {
        review = await gitReview(dir, scope);
        if (scope === "staged" && review.files.length)
          review = await gitReview(
            dir,
            scope,
            review.files.map((f) => f.path),
          );
      }
      const result = await reviewDocument(cwd, review, proofs, selected);
      if (
        session.getState().conversationId !== conversationId ||
        (digest != null && digest !== result.digest)
      )
        throw invalid();
      // Keep each part below the JSON redactor's per-string limit.
      const { html, ...rest } = result;
      json(
        res,
        200,
        html
          ? {
              ...rest,
              parts: Array.from({ length: Math.ceil(html.length / 500000) }, (_, i) =>
                html.slice(i * 500000, (i + 1) * 500000),
              ),
            }
          : rest,
      );
    } catch {
      json(res, 409, {
        error: "Review no longer available. Recheck the selection and media size.",
      });
    }
  });
}
