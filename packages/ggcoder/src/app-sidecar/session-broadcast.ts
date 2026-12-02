import { environmentSecrets, redactValue } from "@kenkaiiii/gg-ai";

// A session's events to its windows. Secrets are blanked first, so everything downstream (the
// frames, and what `onEvent` keeps to answer later, such as the run in progress) sees only the
// blanked copy.

export interface BroadcastClient {
  readonly res: { write(chunk: string): unknown };
}

export function createSessionBroadcast(opts: {
  clients: Iterable<BroadcastClient>;
  /** Every event, already redacted. */
  onEvent?: (type: string, data: unknown) => void;
  env?: Record<string, string | undefined>;
}): (type: string, data: unknown) => void {
  return (type, data) => {
    const safe = redactValue(
      { type, data },
      { secrets: environmentSecrets(opts.env ?? process.env) },
    );
    opts.onEvent?.(safe.type, safe.data);
    const frame = `data: ${JSON.stringify(safe)}\n\n`;
    for (const c of opts.clients) c.res.write(frame);
  };
}
