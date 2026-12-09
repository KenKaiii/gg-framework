import path from "node:path";
import { stat } from "node:fs/promises";
import type { Proof, VisualMedia } from "@kenkaiiii/gg-protocol";

/** Where PR media lives: an orphan branch nobody checks out. */
export const PROOF_BRANCH = "gg-proof";
/** About what one PR may add to the branch. */
export const PROOF_PUBLISH_CAP = 10 * 1024 * 1024;

/** Runs git in the repo as the user (their credentials push); returns stdout. */
export type ProofGit = (
  args: readonly string[],
  opts?: { input?: string; env?: Record<string, string> },
) => Promise<string>;

export interface PublishedProof {
  branch: string;
  commit: string;
  /** Repo path → web URL, for every file published. */
  files: Array<{ media: VisualMedia; path: string; url: string; posterUrl?: string }>;
  /** Media left out to stay under the cap. */
  skipped: VisualMedia[];
}

const sizeOf = async (file: string): Promise<number> =>
  (await stat(file).catch(() => undefined))?.size ?? Infinity;

/** Pick media to publish: pictures first (they show inline), then clips, within the cap. */
export async function chooseMedia(
  evidence: VisualMedia[],
  cap = PROOF_PUBLISH_CAP,
): Promise<{ chosen: Array<{ media: VisualMedia; files: string[] }>; skipped: VisualMedia[] }> {
  let left = cap;
  const chosen: Array<{ media: VisualMedia; files: string[] }> = [];
  const skipped: VisualMedia[] = [];
  const ordered = [
    ...evidence.filter((m) => m.kind === "image"),
    ...evidence.filter((m) => m.kind === "video"),
  ];
  for (const m of ordered) {
    const files = [m.path, ...(m.kind === "video" && m.poster ? [m.poster] : [])];
    let size = 0;
    for (const f of files) size += await sizeOf(f);
    if (size > left) {
      skipped.push(m);
      continue;
    }
    left -= size;
    chosen.push({ media: m, files });
  }
  return { chosen, skipped };
}

const blobUrl = (slug: string, commit: string, p: string, raw: boolean): string =>
  `https://github.com/${slug}/blob/${commit}/${p.split("/").map(encodeURIComponent).join("/")}${raw ? "?raw=true" : ""}`;

/**
 * Publish a Proof's media to the `gg-proof` branch on `remote` with git
 * plumbing: blobs, trees and a commit made straight in the object store, then
 * pushed. The checkout, index and current branch are never touched.
 */
export async function publishProofMedia(
  git: ProofGit,
  proof: Proof,
  opts: { slug: string; remote?: string; cap?: number },
): Promise<PublishedProof> {
  const remote = opts.remote ?? "origin";
  const { chosen, skipped } = await chooseMedia(proof.evidence, opts.cap);
  if (!chosen.length) throw new Error("No screenshots or recordings fit to publish.");

  // The branch's current tip, so this commit adds to it rather than replacing it.
  const remoteLine = (await git(["ls-remote", remote, `refs/heads/${PROOF_BRANCH}`])).trim();
  const parent = remoteLine.split(/\s+/)[0] || null;
  let rootEntries: string[] = [];
  if (parent) {
    await git(["fetch", "--quiet", "--depth=1", remote, `refs/heads/${PROOF_BRANCH}`]);
    rootEntries = (await git(["ls-tree", parent]))
      .split("\n")
      .filter((l) => l.trim() && !l.endsWith(`\t${proof.id}`));
  }

  const names = new Set<string>();
  const entries: string[] = [];
  const pathOf = new Map<string, string>();
  for (const { files } of chosen) {
    for (const f of files) {
      let name = path.basename(f).replace(/[^\w.-]/g, "_");
      while (names.has(name)) name = `x${name}`;
      names.add(name);
      const sha = (await git(["hash-object", "-w", "--", f])).trim();
      entries.push(`100644 blob ${sha}\t${name}`);
      pathOf.set(f, `${proof.id}/${name}`);
    }
  }
  const sub = (await git(["mktree"], { input: `${entries.join("\n")}\n` })).trim();
  const root = (
    await git(["mktree"], {
      input: `${[...rootEntries, `040000 tree ${sub}\t${proof.id}`].join("\n")}\n`,
    })
  ).trim();
  const commit = (
    await git(
      [
        "commit-tree",
        root,
        ...(parent ? ["-p", parent] : []),
        "-m",
        `Proof ${proof.id}: ${proof.title}`,
      ],
      {
        // A repo without an identity still gets a commit: it's GG's branch, not the user's history.
        env: {
          GIT_AUTHOR_NAME: "GG Coder",
          GIT_AUTHOR_EMAIL: "proof@ggcoder.local",
          GIT_COMMITTER_NAME: "GG Coder",
          GIT_COMMITTER_EMAIL: "proof@ggcoder.local",
        },
      },
    )
  ).trim();
  await git(["push", "--quiet", remote, `${commit}:refs/heads/${PROOF_BRANCH}`]);

  return {
    branch: PROOF_BRANCH,
    commit,
    files: chosen.map(({ media }) => {
      const p = pathOf.get(media.path)!;
      const poster = media.poster ? pathOf.get(media.poster) : undefined;
      return {
        media,
        path: p,
        url: blobUrl(opts.slug, commit, p, media.kind === "image"),
        ...(poster ? { posterUrl: blobUrl(opts.slug, commit, poster, true) } : {}),
      };
    }),
    skipped,
  };
}

const VERDICT: Record<string, string> = {
  pass: "✅ Passed",
  fail: "❌ Failed",
  partial: "⚠️ Partly passed",
};

/** The PR body's Proof section: verdict, steps, pictures inline and a link to each clip. */
export function proofPrSection(
  proof: Proof,
  published: PublishedProof | null,
  note?: string,
): string {
  const passed = proof.steps.filter((s) => s.status === "pass").length;
  const lines = [
    "## Proof",
    "",
    `**${VERDICT[proof.stage] ?? proof.stage}**: ${proof.title} (${passed}/${proof.steps.length} steps)`,
    ...(proof.summary ? ["", proof.summary] : []),
    "",
    ...proof.steps.map(
      (s) =>
        `- [${s.status === "pass" ? "x" : " "}] ${s.title}${s.status === "fail" ? " ❌" : ""}${s.detail ? ` — ${s.detail}` : ""}`,
    ),
  ];
  if (published) {
    const images = published.files.filter((f) => f.media.kind === "image");
    const videos = published.files.filter((f) => f.media.kind === "video");
    if (images.length)
      lines.push(
        "",
        ...images.map((f) => `<img src="${f.url}" width="420" alt="${path.basename(f.path)}">`),
      );
    for (const v of videos)
      lines.push(
        "",
        v.posterUrl ? `[![Recording](${v.posterUrl})](${v.url})` : `🎬 [Recording](${v.url})`,
      );
    if (published.skipped.length)
      lines.push(
        "",
        `_${published.skipped.length} more capture(s) stayed local to keep this PR under 10 MB._`,
      );
  }
  if (note) lines.push("", `_${note}_`);
  lines.push("", "<sub>Recorded by GG Coder</sub>");
  return lines.join("\n");
}
