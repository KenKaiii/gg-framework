<h1 align="center">@kenkaiiii/gg-engine</h1>

<p align="center">
  <strong>The coding-agent engine behind GG Coder: sessions, tools, skills, MCP and safety guards. No UI.</strong>
</p>

gg-engine runs [GG Coder](https://github.com/KenKaiii/gg-framework)'s agent: `AgentSession`, the built-in tools (read, edit, bash, grep and the rest), skills, MCP servers, compaction, checkpoints and the safety guards. The desktop app's sidecar and the `ggcoder` CLI both run on it.

It builds on [`@kenkaiiii/gg-ai`](https://www.npmjs.com/package/@kenkaiiii/gg-ai), [`@kenkaiiii/gg-agent`](https://www.npmjs.com/package/@kenkaiiii/gg-agent) and [`@kenkaiiii/gg-core`](https://www.npmjs.com/package/@kenkaiiii/gg-core).

## Install

```bash
npm install @kenkaiiii/gg-engine
```

Needs Node.js 24 or newer. ESM only, with TypeScript types.

## Quick start

```ts
import { AgentSession } from "@kenkaiiii/gg-engine";

const session = new AgentSession({
  provider: "anthropic",
  model: "claude-sonnet-5-5",
  cwd: process.cwd(),
});
session.eventBus.on("text_delta", ({ text }) => process.stdout.write(text));

await session.initialize();
await session.prompt("Explain what this project does.");
await session.dispose();
```

Sign-ins come from `AuthStorage` in [`@kenkaiiii/gg-core`](https://www.npmjs.com/package/@kenkaiiii/gg-core) (`~/.gg/auth.json` by default).

Name your app and where it keeps its data before starting a session:

```ts
import { configureAppIdentity } from "@kenkaiiii/gg-ai";
import { configureAppDataDir } from "@kenkaiiii/gg-core";

configureAppIdentity({ name: "My App", userAgent: "my-app/1.0" });
configureAppDataDir("/path/to/my-app-data");
```

## Stability

Only the `@kenkaiiii/gg-engine` entry point is public API. `@kenkaiiii/gg-engine/internal/*` exists for the `ggcoder` package and can change in any release.

## License

AGPL-3.0-only. See [LICENSE](./LICENSE) and [NOTICE](./NOTICE).
