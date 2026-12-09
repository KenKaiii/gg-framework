import type { Proof, ProofStage, VisualMedia } from "./agent";
import { nextId, type Item } from "./transcript-item";

/** Put a Proof's card in the transcript: a new card, or the same Proof's card updated in place. */
export function upsertProof(items: Item[], proof: Proof): Item[] {
  const at = items.findIndex((it) => it.kind === "proof" && it.proof.id === proof.id);
  if (at === -1) return [...items, { kind: "proof", id: nextId(), proof }];
  const next = items.slice();
  next[at] = { ...(items[at] as Extract<Item, { kind: "proof" }>), proof };
  return next;
}

/** Restored rows: each Proof keeps its first place and its latest state. */
export function mergeProofRows(items: Item[]): Item[] {
  const latest = new Map<string, Proof>();
  for (const it of items) if (it.kind === "proof") latest.set(it.proof.id, it.proof);
  const seen = new Set<string>();
  const out: Item[] = [];
  for (const it of items) {
    if (it.kind !== "proof") {
      out.push(it);
      continue;
    }
    if (seen.has(it.proof.id)) continue;
    seen.add(it.proof.id);
    out.push({ ...it, proof: latest.get(it.proof.id)! });
  }
  return out;
}

const STAGE_WORD: Record<ProofStage, string> = {
  plan: "Planned",
  running: "Running",
  pass: "Passed",
  fail: "Failed",
  partial: "Partly passed",
};

/** The card foot: its state word and what it rests on. */
export function proofState(proof: Proof): { word: string; detail: string } {
  const total = proof.steps.length;
  const passed = proof.steps.filter((s) => s.status === "pass").length;
  const failed = proof.steps.filter((s) => s.status === "fail").length;
  const word = STAGE_WORD[proof.stage];
  if (proof.stage === "plan")
    return { word, detail: `${total} ${total === 1 ? "check" : "checks"}` };
  if (proof.stage === "running") return { word, detail: `${passed} of ${total} done` };
  const media = proof.evidence.length;
  const shown = media ? ` · ${media} ${media === 1 ? "capture" : "captures"}` : "";
  if (failed) return { word, detail: `${failed} of ${total} failed${shown}` };
  return { word, detail: `${passed}/${total} steps${shown}` };
}

/** "0:12" for a clip's length. */
export function clipLength(ms: number | undefined): string | null {
  if (ms === undefined || !Number.isFinite(ms) || ms <= 0) return null;
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Live `details.videos` from the browser and device tools, as card media. */
export function videosFromDetails(details: unknown): VisualMedia[] {
  const raw = (details as { videos?: unknown } | undefined)?.videos;
  if (!Array.isArray(raw)) return [];
  const out: VisualMedia[] = [];
  for (const v of raw) {
    const o = v as Record<string, unknown>;
    if (typeof o?.path !== "string" || typeof o.mediaType !== "string") continue;
    out.push({
      kind: "video",
      path: o.path,
      mediaType: o.mediaType,
      ...(typeof o.poster === "string" ? { poster: o.poster } : {}),
      ...(typeof o.durationMs === "number" ? { durationMs: o.durationMs } : {}),
      ...(typeof o.width === "number" && typeof o.height === "number"
        ? { width: o.width, height: o.height }
        : {}),
    });
  }
  return out;
}

/** Live `details.proof`, when it has the shape of one. */
export function proofFromDetails(details: unknown): Proof | null {
  const p = (details as { proof?: unknown } | undefined)?.proof as Partial<Proof> | undefined;
  if (!p || typeof p.id !== "string" || typeof p.stage !== "string" || !Array.isArray(p.steps))
    return null;
  return { evidence: [], plan: [], ...p } as Proof;
}
