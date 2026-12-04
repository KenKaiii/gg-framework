import { createRequire } from "node:module";
import type ts from "typescript";

let loaded: typeof ts | undefined;

/**
 * The TypeScript compiler, loaded on first use.
 *
 * Imported at the top of a module, it cost every daemon and every subagent
 * worker about 60 MB and 100 ms at boot, whether or not they ever parsed a
 * file. Callers take it inside the function that needs it:
 * `const ts = typescript();`. A synchronous `require` so those functions can
 * stay synchronous; `typescript` is CommonJS.
 */
export function typescript(): typeof ts {
  loaded ??= createRequire(import.meta.url)("typescript") as typeof ts;
  return loaded;
}
