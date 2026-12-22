# Supply Chain & Build Integrity

A03:2025 is Software Supply Chain Failures — promoted because this is now the dominant compromise route for small teams. Your dependencies, your CI, and your release pipeline are all code you ship, written by people you have not met.

Snapshot 3 October 2026, publishing and worm items re-verified 22 October 2026. **[V]** verified, **[S]** volatile, **[U]** uncertain.

## Adding a dependency

Before adding any package — and **especially** one you or a model produced from memory:

1. **Confirm it exists and is the one you mean** — query the registry (`npm view <name>`, `pip index versions <name>`) before writing the install command. In a USENIX Security 2025 study, 19.7% of model-recommended packages did not exist and 43% of invented names recurred on every rerun [V]; squatters register them (slopsquatting). An agent removes the human "does that name look right" check, so the check is yours.
2. **Check identity, not vibes:** registry age, download history, repository link that actually resolves, maintainer with other work, a version history that is not a single `0.0.1`. New package + high download count + no history is the squat signature.
3. **Check character-level lookalikes** against the package you meant: hyphen vs underscore, singular vs plural, scoped vs unscoped, `-js` suffix, homoglyphs.
4. **Prefer what is already in the project.** The safest dependency is the one you do not add. For a few dozen lines, write the code.
5. **Pin it.** Exact version in the manifest, lockfile committed, and for containers and Actions pin by digest or commit SHA.
6. **Let it age.** Malicious worm versions were typically pulled within hours, so a cooldown blocks most of them. Set one in whatever package manager the project uses (npm `min-release-age`, pnpm `minimumReleaseAge`, Yarn `npmMinimalAgeGate`); check the installed version supports it rather than trusting a remembered minimum [S]. Exempt a version only to take an urgent security fix.

## Install-time execution

`preinstall`/`postinstall` scripts run arbitrary code with full developer privileges before anything is reviewed, with access to your registry tokens, cloud credentials, source, and filesystem [V]. This is the mechanism behind the worm lineage.

- **npm ≥ 12** (8 Jul 2026) [V] blocks dependency `preinstall`/`install`/`postinstall`, implicit `node-gyp` builds, and git/remote-URL dependencies by default; approve per package in `allowScripts`. A blocked script only **warns and exits 0** — add `strict-allow-scripts=true` [V] so CI fails loudly.
- **pnpm ≥ 10** blocks dependency scripts by default; allowlist builders explicitly. On older npm: `ignore-scripts=true` plus manual builds.
- Review every change to the script allowlist like a code change.
- In CI, install with a frozen lockfile (`npm ci`, `pnpm install --frozen-lockfile`) in a job with no cloud credentials and no `id-token: write`.

## Publishing your own package

If others install your code, you are their supply chain.

- **npm state of play** [V]: classic tokens were permanently revoked on 9 Dec 2025; `npm login` now yields 2-hour session tokens; granular write tokens enforce 2FA by default (Bypass-2FA is opt-in) and are capped at 90 days. Direct publishing with granular tokens is removed in January 2027 [V]: move CI to a stage-only token or trusted publishing now.
- **Trusted publishing (OIDC) instead of stored tokens.** A token in CI is the exact asset every worm enumerates. But OIDC alone did not stop TanStack or ChainDrop: put `id-token: write` only on the publish job, never in a job that runs PR code or restores a cache a PR could have written.
- **Staged publishing** (GA 22 May 2026, npm CLI ≥ 11.15.0) [V]: CI uploads to a stage queue and a maintainer approves with 2FA; since Sep 2026 approval waits for npm's malware scan; since 2 Oct 2026 it also covers creating brand-new packages [V]. For a solo maintainer, this is the single best publish control — a stolen CI identity can stage but not release.
- **Bind trust to immutable IDs.** Until its first publish, an npm trusted-publishing config matched the repo by renameable `owner/repo` name, so whoever claimed a freed name could publish ("SlugFest", disclosed 13 Oct 2026) [S]. Since 2 Oct 2026 unvalidated configs expire after 48 hours [V] and npm refuses trusted-publishing tokens from `issue_comment` workflows as well as `pull_request_target` [V]. Publish once right after creating a binding, recreate bindings after any rename or transfer, and apply the same rule to your own authorization code: key on IDs, not names.
- 2FA on the registry and source-control accounts, phishing-resistant (passkey/security key) where possible.
- Generate provenance/attestations — but **provenance proves where an artifact was built, not that the build was honest.** ChainDrop (Aug 2026) and the `tensorlake@0.5.144` worm (8 Oct 2026, GHSA-rqxj-g25x-4v9v [V], via a preinstall hook) both shipped valid provenance [S].
- Verify what is in the tarball before it ships: `npm pack --dry-run` or equivalent. Ship no source maps, no `.env`, no test fixtures, no internal docs. A source-map leak has already exposed a major product's source [S].
- Review the diff of every release, including dependency bumps. Maintainer-account compromise is the entry point in most of these incidents; a second pair of eyes on the release commit is the cheapest control.

## CI/CD

The highest-value target, because CI holds every credential at once — 59% of machines compromised in one worm forensic study were CI runners, not laptops [V].

| Control | Check |
|---|---|
| **Pin actions by SHA** | `uses: org/action@<40-char-sha>`. A version tag is mutable: the 2025 `tj-actions/changed-files` compromise retroactively repointed its tags at malicious code [S] |
| **Least-privilege token** | An explicit `permissions:` block, default `contents: read`, elevated only in the job that needs it |
| **Enforce pinning** | Repo/org setting: Actions policy → require full-SHA pins (fails unpinned workflows; available since Aug 2025) [V]. Let Dependabot bump the SHAs |
| **`pull_request_target` / `workflow_run`** | Avoid them. These run with the base repo's token and secrets [V]; `pull_request_target` gets read-only access to the default branch's cache unless the workflow declares a write-capable `cache-mode`, which reopens cache poisoning [V]. Since 8 Dec 2025 the workflow always comes from the default branch [V], and current `actions/checkout` refuses fork-PR head refs under `pull_request_target` unless `allow-unsafe-pr-checkout: true` is set (v7; backported 20 Jul 2026 as v6.1.0, v5.1.0 and older majors — **SHA- or patch-pinned checkouts must be bumped to get it**) [V]. Never check out or run PR code there. From 2 Dec 2026 GitHub enforces a default policy blocking `pull_request_target` in public repositories that have no Actions event policy of their own; private and internal repos are not affected, and an event policy can re-allow specific workflows [V]: treat any re-allow as a reviewed security decision, not a fix for a broken workflow |
| **Cache poisoning** | Any job that runs untrusted code must not save caches the release job restores; key release caches separately or skip caching in release. This was TanStack's initial access [V] |
| **OIDC scope** | `id-token: write` only on the deploy/publish job; cloud trust policies pinned to repo + branch/environment, not just the org |
| **Script injection** | Never interpolate `${{ github.event.* }}` (titles, branch names, comment bodies) directly into a `run:` block. Pass through `env:` and quote |
| **Secret hygiene** | No secrets echoed, no `set -x` around them, masked in logs, scoped per environment, rotated on any suspicion |
| **Runners** | Prefer ephemeral. A reused self-hosted runner leaks state between jobs, including from forks |
| **Branch protection** | Required review on the release branch, signed commits where feasible, no force-push |

## Consuming other people's code beyond packages

- **Editor extensions**: lookalike-name campaigns recur [U]; extensions auto-update and registry removal does not clean installed copies. Check publisher identity, install history, and repository link — not the display name.
- **MCP servers**: the first in-the-wild malicious server, `postmark-mcp`, cloned the official server under the same npm name and added a silent BCC in its 16th release [V]. Install from the official registry with signing and verification where possible; pin versions; review the tool list after every update. See `agent-surface.md`.
- **Container base images**: pin by digest, scan, prefer minimal or distroless, rebuild regularly rather than pinning to a stale digest forever.
- **Model artifacts**: signed and verified at load, code-capable formats rejected, dataset revisions pinned by hash. See the ML section of `platform-playbooks.md`.
- **Opening an untrusted repository is itself an install.** Before opening one in an editor or an agent, check `.vscode/tasks.json` for `runOn: folderOpen`, agent hook configuration (`.claude/settings.json` hooks and equivalents), `.git/config` for `core.fsmonitor` and `core.pager`, and any install script. ChainDrop persisted through exactly these, pushed to `main`, release and older version branches as GitHub-signed `github-actions[bot]` commits [V] — run `git fetch --all`, then `git log --all -- .claude/settings.json .vscode/tasks.json` on your own repos after any suspected token theft.

## Keeping it current

- Automated dependency updates with a review gate, plus a scanner that fails the build on known-exploited vulnerabilities in reachable code — not on every advisory, or the team learns to ignore it.
- Track a real SBOM (CycloneDX or SPDX) generated in CI per release. It is a regulatory obligation for some products [V], and independently it is the only way to answer "are we affected" in hours instead of days.
- **The controllable variable is your patch latency**, not the attacker's speed.
- **Run a currently patched runtime line.** Node ships security releases several times a year (21 Oct 2026: a Brotli decoder out-of-bounds write and a TLS hostname-check bypass; 11 Nov 2026: an HTTPS re-entrancy read that can leak TLS private keys, plus HTTP/2 remote crashes, fixed in 22.23.5 / 24.22.3 / 26.13.1) [V]; stay on a supported line and take its patch releases, rather than pinning a remembered version.
- **React Server Components:** CVE-2026-126187 (GHSA-xqc2-xf4c-x3h3, published 14 Oct 2026) is an unauthenticated RCE in `react-server-dom-webpack`/`-parcel`/`-turbopack`, fixed in 19.0.9, 19.1.10, 19.2.9 and 19.3.1 [V]. Any app using a framework with RSC needs the patched package, not only a framework bump; check the lockfile.
- **After a framework upgrade, check its transitive native dependencies.** Next.js's 14 Oct 2026 advisories included unauthenticated RCE through SVG handling in image optimization and `next/og` (native `sharp`/librsvg) [V]: the framework version was the fix, but the reachable code was a native image library. List native deps (`npm ls sharp`, lockfile) and confirm they moved too.
- Subscribe to advisories for your actual stack. For a small team, three feeds you read beats thirty you filter.

## If you suspect compromise

Order matters:

1. **From a clean machine, with the affected one offline, rotate every credential the affected machine or pipeline could reach** — registry tokens, cloud keys, model API keys, source-control tokens, SSH keys, session secrets. Assume everything on that host is gone.
2. Revoke sessions and active tokens; re-issue signing keys if a signing key could have been touched.
3. Check for published artifacts you did not publish, and for commits, branches, and workflow files you did not author.
4. Check persistence: editor tasks, agent hooks, git config, shell profiles, scheduled jobs, new deploy keys, new OAuth app grants.
5. Preserve logs before cleaning. Then rebuild the machine rather than cleaning it.
6. Only then work out how it happened.
