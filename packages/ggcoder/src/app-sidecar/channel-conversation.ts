/**
 * Keeps a Play channel pointed at its captain's current conversation, so the
 * channel reopens there: the one it opened in, and any started fresh since
 * (New session, an approved plan's build, a Fix all step).
 */
export function createChannelConversation(opts: {
  /** The conversation the channel has on record. */
  readonly recorded: string | undefined;
  /** Writes the new conversation to the channel; a failure is the caller's to log. */
  readonly record: (sessionPath: string) => Promise<unknown>;
  /** The channel changed: Play's state goes out again. */
  readonly onChange: () => void;
}): (sessionPath: string | undefined) => Promise<void> {
  let recorded = opts.recorded;
  return async (sessionPath) => {
    if (!sessionPath || sessionPath === recorded) return;
    recorded = sessionPath;
    await opts.record(sessionPath);
    opts.onChange();
  };
}
