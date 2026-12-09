// A new pull request's Proof section: the project's latest verdict Proof, its
// media pushed to the gg-proof branch. Off unless the project opted in.
import type { ProofSummary } from "@kenkaiiii/gg-protocol";
import {
  listProofs,
  readProof,
  recordProofPublished,
} from "@kenkaiiii/gg-engine/internal/core/proof-store.js";
import {
  proofPrSection,
  publishProofMedia,
  type ProofGit,
} from "@kenkaiiii/gg-engine/internal/core/proof-publish.js";
import { getGitHubRepoSlug } from "@kenkaiiii/gg-engine/internal/utils/github.js";
import { loadProofPublish, saveProofPublish } from "./app-settings.js";
import { runUserGit } from "./git-branches.js";

// A Proof older than this isn't about the change being shipped.
const RECENT_MS = 7 * 24 * 60 * 60_000;

export interface ProofPrDeps {
  loadPublish?: (cwd: string) => Promise<boolean>;
  savePublish?: (cwd: string, on: boolean) => Promise<void>;
  slug?: (dir: string) => Promise<string | null>;
  git?: (dir: string) => ProofGit;
  now?: () => number;
}

export async function latestVerdict(cwd: string, now = Date.now()): Promise<ProofSummary | null> {
  const proofs = await listProofs(cwd).catch(() => []);
  return (
    proofs.find(
      (p) =>
        p.stage !== "plan" && p.stage !== "running" && now - Date.parse(p.updatedAt) < RECENT_MS,
    ) ?? null
  );
}

export function createProofPr(cwd: () => string, deps: ProofPrDeps = {}) {
  const loadPublish = deps.loadPublish ?? loadProofPublish;
  const savePublish = deps.savePublish ?? saveProofPublish;
  const now = deps.now ?? Date.now;
  return {
    status: async () => ({
      publish: await loadPublish(cwd()),
      latest: await latestVerdict(cwd(), now()),
    }),
    setPublish: (enabled: boolean) => savePublish(cwd(), enabled),
    section: async (dir: string): Promise<string | null> => {
      if (!(await loadPublish(cwd()))) return null;
      const latest = await latestVerdict(cwd(), now());
      const proof = latest ? await readProof(cwd(), latest.id) : undefined;
      if (!proof) return null;
      const slug = await (deps.slug ?? getGitHubRepoSlug)(dir);
      if (!slug)
        return proofPrSection(
          proof,
          null,
          "Screenshots stay local: this repo's origin isn't on GitHub.",
        );
      const git = (
        deps.git ??
        ((d: string): ProofGit =>
          (args, o) =>
            runUserGit(args, d, o))
      )(dir);
      try {
        const published = await publishProofMedia(git, proof, { slug });
        await recordProofPublished(cwd(), proof.id, {
          branch: published.branch,
          commit: published.commit,
          urls: published.files.map((f) => f.url),
        }).catch(() => {});
        return proofPrSection(proof, published);
      } catch (err) {
        const why = err instanceof Error ? err.message.split("\n")[0] : String(err);
        return proofPrSection(proof, null, `Screenshots couldn't be published (${why}).`);
      }
    },
  };
}
