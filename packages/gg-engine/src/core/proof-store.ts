import path from "node:path";
import { randomBytes } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import type {
  Proof,
  ProofStage,
  ProofStep,
  ProofSummary,
  ProofTarget,
  VisualMedia,
} from "@kenkaiiii/gg-protocol";
import { atomicWrite } from "./session-storage.js";

export const PROOF_DIR = path.join(".gg", "proof");
export const TEST_SKILL_PATH = path.join(".gg", "skills", "test-this-app", "SKILL.md");
// Videos bigger than this are linked from report.html instead of embedded.
const EMBED_VIDEO_MAX = 8 * 1024 * 1024;

const IMAGE_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};
const VIDEO_TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
};

export const proofDir = (cwd: string, id: string): string => path.join(cwd, PROOF_DIR, id);
const proofFile = (cwd: string, id: string): string => path.join(proofDir(cwd, id), "proof.json");
const validId = (id: string): boolean => /^[\w.-]{1,80}$/.test(id) && !id.includes("..");

const slug = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32) || "proof";

function newId(title: string, now: Date): string {
  const stamp = now.toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
  return `${stamp}-${slug(title)}-${randomBytes(2).toString("hex")}`;
}

/** Media type of a screenshot or recording by its extension, or undefined if neither. */
export function mediaKind(
  file: string,
): { kind: "image" | "video"; mediaType: string } | undefined {
  const ext = path.extname(file).toLowerCase();
  if (IMAGE_TYPES[ext]) return { kind: "image", mediaType: IMAGE_TYPES[ext] };
  if (VIDEO_TYPES[ext]) return { kind: "video", mediaType: VIDEO_TYPES[ext] };
  return undefined;
}

export async function readProof(cwd: string, id: string): Promise<Proof | undefined> {
  if (!validId(id)) return undefined;
  try {
    return JSON.parse(await readFile(proofFile(cwd, id), "utf8")) as Proof;
  } catch {
    return undefined;
  }
}

async function save(proof: Proof): Promise<Proof> {
  const dir = proofDir(proof.cwd, proof.id);
  await mkdir(dir, { recursive: true });
  proof.reportPath = path.join(dir, "report.html");
  await atomicWrite(proof.reportPath, await renderProofReport(proof));
  await atomicWrite(proofFile(proof.cwd, proof.id), `${JSON.stringify(proof, null, 2)}\n`);
  return proof;
}

export interface CreateProofInput {
  title: string;
  target: ProofTarget;
  plan: string[];
  sessionPath?: string;
  now?: Date;
}

/** Start a Proof at its plan stage. */
export async function createProof(cwd: string, input: CreateProofInput): Promise<Proof> {
  const now = input.now ?? new Date();
  const proof: Proof = {
    id: newId(input.title, now),
    title: input.title,
    stage: "plan",
    target: input.target,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    cwd,
    ...(input.sessionPath ? { sessionPath: input.sessionPath } : {}),
    plan: input.plan,
    steps: input.plan.map((title) => ({ title, status: "pending" as const })),
    evidence: [],
  };
  return save(proof);
}

export interface ProofStepInput {
  title: string;
  status: ProofStep["status"];
  detail?: string;
  /** Screenshot or recording paths that show this step. */
  evidence?: string[];
}

export interface UpdateProofInput {
  stage?: ProofStage;
  steps?: ProofStepInput[];
  summary?: string;
  /** Screenshot or recording paths for the Proof as a whole. */
  evidence?: string[];
  now?: Date;
}

/**
 * Copy a file into the Proof's media folder, with a recording's poster and
 * captions (written beside it by the reel as `<name>.jpg` and `<name>.vtt`).
 */
async function importMedia(proof: Proof, file: string): Promise<VisualMedia> {
  const kind = mediaKind(file);
  if (!kind)
    throw new Error(
      `${file} is not a screenshot or recording (png, jpg, webp, gif, mp4, webm, mov).`,
    );
  const st = await stat(file).catch(() => undefined);
  if (!st?.isFile()) throw new Error(`No file at ${file}.`);
  const mediaDir = path.join(proofDir(proof.cwd, proof.id), "media");
  await mkdir(mediaDir, { recursive: true });
  const dest = path.join(mediaDir, path.basename(file));
  if (path.resolve(file) !== path.resolve(dest)) await copyFile(file, dest);
  const media: VisualMedia = { kind: kind.kind, path: dest, mediaType: kind.mediaType };
  if (kind.kind === "video") {
    const base = file.slice(0, -path.extname(file).length);
    for (const [ext, key] of [
      [".jpg", "poster"],
      [".vtt", "captions"],
    ] as const) {
      if (!existsSync(base + ext)) continue;
      const side = path.join(mediaDir, path.basename(base + ext));
      if (path.resolve(base + ext) !== path.resolve(side)) await copyFile(base + ext, side);
      media[key] = side;
    }
  }
  return media;
}

/** Move a Proof forward: steps, verdict, summary and evidence (copied in). */
export async function updateProof(
  cwd: string,
  id: string,
  input: UpdateProofInput,
): Promise<Proof> {
  const proof = await readProof(cwd, id);
  if (!proof) throw new Error(`No Proof ${id}.`);
  const indexOf = new Map(proof.evidence.map((m, i) => [m.path, i]));
  const add = async (file: string): Promise<number> => {
    const abs = path.resolve(cwd, file);
    const media = await importMedia(proof, abs);
    const known = indexOf.get(media.path);
    if (known !== undefined) {
      proof.evidence[known] = media;
      return known;
    }
    proof.evidence.push(media);
    indexOf.set(media.path, proof.evidence.length - 1);
    return proof.evidence.length - 1;
  };
  for (const f of input.evidence ?? []) await add(f);
  if (input.steps) {
    const steps: ProofStep[] = [];
    for (const s of input.steps) {
      const evidence: number[] = [];
      for (const f of s.evidence ?? []) evidence.push(await add(f));
      steps.push({
        title: s.title,
        status: s.status,
        ...(s.detail ? { detail: s.detail } : {}),
        ...(evidence.length ? { evidence } : {}),
      });
    }
    proof.steps = steps;
  }
  if (input.stage) proof.stage = input.stage;
  if (input.summary !== undefined) proof.summary = input.summary;
  proof.updatedAt = (input.now ?? new Date()).toISOString();
  return save(proof);
}

/** Note where a Proof's media went for a pull request. */
export async function recordProofPublished(
  cwd: string,
  id: string,
  published: NonNullable<Proof["published"]>,
): Promise<Proof> {
  const proof = await readProof(cwd, id);
  if (!proof) throw new Error(`No Proof ${id}.`);
  proof.published = published;
  return save(proof);
}

export function summarizeProof(p: Proof): ProofSummary {
  const thumb =
    p.evidence.find((m) => m.kind === "image")?.path ?? p.evidence.find((m) => m.poster)?.poster;
  return {
    id: p.id,
    title: p.title,
    stage: p.stage,
    target: p.target,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    stepsPassed: p.steps.filter((s) => s.status === "pass").length,
    stepsTotal: p.steps.length,
    ...(thumb ? { thumbnail: thumb } : {}),
    ...(p.sessionPath ? { sessionPath: p.sessionPath } : {}),
  };
}

/** Every Proof in the project, newest first. */
export async function listProofs(cwd: string): Promise<ProofSummary[]> {
  const names = await readdir(path.join(cwd, PROOF_DIR)).catch(() => [] as string[]);
  const out: ProofSummary[] = [];
  for (const name of names) {
    const p = await readProof(cwd, name);
    if (p) out.push(summarizeProof(p));
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Whether a passing Proof should suggest writing the project's test skill. */
export async function shouldNudgeTestSkill(cwd: string, proofId: string): Promise<boolean> {
  if (existsSync(path.join(cwd, TEST_SKILL_PATH))) return false;
  const passed = (await listProofs(cwd)).filter((p) => p.stage === "pass");
  return passed.length === 1 && passed[0]!.id === proofId;
}

const esc = (s: string): string =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

const STAGE_LABEL: Record<ProofStage, [string, string]> = {
  plan: ["Planned", "#58a6ff"],
  running: ["Running", "#58a6ff"],
  pass: ["Pass", "#2ea043"],
  fail: ["Fail", "#e5484d"],
  partial: ["Partial", "#d29922"],
};
const STEP_MARK: Record<ProofStep["status"], string> = {
  pass: "✓",
  fail: "✗",
  pending: "•",
  skipped: "–",
};

async function dataUrl(file: string, mediaType: string): Promise<string | undefined> {
  try {
    return `data:${mediaType};base64,${(await readFile(file)).toString("base64")}`;
  } catch {
    return undefined;
  }
}

async function mediaHtml(m: VisualMedia, reportDir: string): Promise<string> {
  const label = m.label ? `<figcaption>${esc(m.label)}</figcaption>` : "";
  if (m.kind === "image") {
    const src = await dataUrl(m.path, m.mediaType);
    return src ? `<figure><img src="${src}" alt="">${label}</figure>` : "";
  }
  const size = (await stat(m.path).catch(() => undefined))?.size ?? Infinity;
  const src =
    size <= EMBED_VIDEO_MAX
      ? await dataUrl(m.path, m.mediaType)
      : esc(path.relative(reportDir, m.path).split(path.sep).join("/"));
  const poster = m.poster ? await dataUrl(m.poster, "image/jpeg") : undefined;
  return src
    ? `<figure><video controls playsinline preload="metadata" src="${src}"${poster ? ` poster="${poster}"` : ""}></video>${label}</figure>`
    : "";
}

/** A single HTML file with every image (and videos up to 8 MB) embedded. */
export async function renderProofReport(p: Proof): Promise<string> {
  const reportDir = proofDir(p.cwd, p.id);
  const [label, color] = STAGE_LABEL[p.stage];
  const media = await Promise.all(p.evidence.map((m) => mediaHtml(m, reportDir)));
  const used = new Set<number>();
  const steps = p.steps
    .map((s) => {
      const shots = (s.evidence ?? []).map((i) => (used.add(i), media[i] ?? "")).join("");
      return `<li class="${s.status}"><span class="mark">${STEP_MARK[s.status]}</span><div><b>${esc(s.title)}</b>${
        s.detail ? `<p>${esc(s.detail)}</p>` : ""
      }${shots ? `<div class="media">${shots}</div>` : ""}</div></li>`;
    })
    .join("");
  const rest = media.filter((_, i) => !used.has(i)).join("");
  const passed = p.steps.filter((s) => s.status === "pass").length;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(p.title)} · Proof</title><style>
:root{color-scheme:light dark;--fg:#1f2328;--muted:#656d76;--bg:#fff;--card:#f6f8fa;--line:#d0d7de}
@media (prefers-color-scheme:dark){:root{--fg:#e6edf3;--muted:#8d96a0;--bg:#0d1117;--card:#161b22;--line:#30363d}}
body{margin:0;font:15px/1.5 system-ui,sans-serif;color:var(--fg);background:var(--bg)}
main{max-width:960px;margin:0 auto;padding:32px 20px 64px}
.badge{display:inline-block;padding:2px 12px;border-radius:999px;color:#fff;font-weight:600;background:${color}}
h1{margin:12px 0 4px;font-size:26px}.meta{color:var(--muted);font-size:13px}
ol{list-style:none;padding:0;margin:24px 0}li{display:flex;gap:12px;padding:14px 16px;border:1px solid var(--line);border-radius:10px;margin-bottom:10px;background:var(--card)}
.mark{font-weight:700;width:18px;flex:none}.pass .mark{color:#2ea043}.fail .mark{color:#e5484d}.pending .mark,.skipped .mark{color:var(--muted)}
li p{margin:4px 0 0;color:var(--muted)}.media{display:flex;flex-wrap:wrap;gap:12px;margin-top:10px}
figure{margin:0;max-width:100%}img,video{display:block;max-width:100%;max-height:520px;border-radius:8px;border:1px solid var(--line)}
figcaption{font-size:12px;color:var(--muted);margin-top:4px}h2{font-size:16px;margin-top:28px}
</style></head><body><main>
<span class="badge">${label}</span><h1>${esc(p.title)}</h1>
<div class="meta">${esc(p.target)} · ${passed}/${p.steps.length} steps passed · ${esc(new Date(p.updatedAt).toLocaleString("en"))}</div>
${p.summary ? `<p>${esc(p.summary)}</p>` : ""}
<ol>${steps}</ol>
${rest ? `<h2>Evidence</h2><div class="media">${rest}</div>` : ""}
</main></body></html>
`;
}
