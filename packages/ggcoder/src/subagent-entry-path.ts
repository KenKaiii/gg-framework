import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { setSubAgentCliEntry } from "@kenkaiiii/gg-engine/internal/tools/subagent-shared.js";

// Sub-agent children start from the slim entry beside this file (else the CLI).
// The desktop bundle ships neither and the engine falls back to the bundle itself.
for (const rel of ["./subagent-entry.js", "./cli.js"]) {
  const entry = fileURLToPath(new URL(rel, import.meta.url));
  if (existsSync(entry)) {
    setSubAgentCliEntry(entry);
    break;
  }
}
