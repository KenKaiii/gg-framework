// Live prompt-cache check: runs a short tool loop on each provider you're signed
// into and reports how much came from cache. Not signed in = SKIPPED, not failed.
// Exit code 1 only when a model FAILs. Costs a few small requests per model.
//
//   pnpm cache:check                 each provider's default model
//   pnpm cache:check --model <id>    also this model (repeatable)
//   pnpm cache:check --all           every model of every signed-in provider
import { AuthStorage } from "@kenkaiiii/gg-core";
import {
  cacheCheckSkipReason,
  cacheCheckStatus,
  cacheCheckTargets,
  formatCacheCheckRow,
  runCacheCheck,
} from "../src/core/cache-check.js";

function parseArgs(argv: string[]): { models: string[]; all: boolean } {
  const models: string[] = [];
  let all = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--") continue;
    if (arg === "--all") all = true;
    else if (arg === "--model" && argv[i + 1]) models.push(argv[++i]!);
    else if (arg.startsWith("--model=")) models.push(arg.slice("--model=".length));
    else throw new Error(`Unknown argument "${arg}". Use --model <id> (repeatable) or --all.`);
  }
  return { models, all };
}

async function main(): Promise<number> {
  const targets = cacheCheckTargets(parseArgs(process.argv.slice(2)));
  const auth = new AuthStorage();
  let failed = 0;
  for (const target of targets) {
    const skipped = await cacheCheckSkipReason(target.provider, target.model, auth);
    if (skipped) {
      console.log(formatCacheCheckRow(target, { skipped }));
      continue;
    }
    const run = await runCacheCheck({ provider: target.provider, model: target.model });
    if (cacheCheckStatus(run) === "FAIL") failed++;
    console.log(formatCacheCheckRow(target, run));
  }
  console.log(failed > 0 ? `\n${failed} model(s) FAILED the cache check.` : "\nNo cache failures.");
  return failed > 0 ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(2);
  },
);
