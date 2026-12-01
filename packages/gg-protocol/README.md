<h1 align="center">@kenkaiiii/gg-protocol</h1>

<p align="center">
  <strong>Types for the HTTP contract between the GG Coder desktop app and its engine sidecar.</strong>
</p>

The desktop app ([`gg-app`](https://github.com/KenKaiii/gg-framework/tree/main/gg-app)) talks to the engine only over HTTP. This package holds the shapes both sides agree on: progress and trophies, the project checklist, Git and CI status, sessions, goals, MCP rows, slash commands and the rest.

It contains TypeScript types only. There is no JavaScript to load.

## Install

```bash
npm install --save-dev @kenkaiiii/gg-protocol
```

```ts
import type { ProgressSnapshot, GitOverview } from "@kenkaiiii/gg-protocol";
```

## License

AGPL-3.0-only. See [LICENSE](./LICENSE) and [NOTICE](./NOTICE).
