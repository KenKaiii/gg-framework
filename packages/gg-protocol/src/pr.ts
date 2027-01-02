/** A GitHub pull request the agent opened, as the transcript's PR card shows it. */
export interface PrRef {
  owner: string;
  repo: string;
  number: number;
  url: string;
}

/** A PR card as the sidecar sends and persists it. `after` marks a card that
 *  moved to the end once the user answered it, with what they answered. */
export type PrCardData = PrRef & {
  after?: "ship" | "changes";
  // Only cards delivered with the run's reply share its time, never standalone Git actions.
  afterReply?: true;
};

/** A user message that answered a PR card, carried in the prompt's meta. */
export interface PrAnswer {
  url: string;
  answer: "ship" | "changes";
}

/** `GET /pr-status`: the PR's live title and state from `gh pr view`. */
export interface PrStatus {
  title: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  /** The PR's branch and the branch it merges into, when GitHub says. */
  head?: string;
  base?: string;
}
