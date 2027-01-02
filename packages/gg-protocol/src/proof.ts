// Visual proof: screenshots and recordings, Proofs, the live agent stream and run states.

/** A screenshot or recording a tool made, by its path on the user's machine. */
export interface VisualMedia {
  kind: "image" | "video";
  path: string;
  mediaType: string;
  /** Still frame for a video. */
  poster?: string;
  durationMs?: number;
  /** WebVTT captions for a video. */
  captions?: string;
  /** Pixel size, so a card can hold its shape before the picture loads. */
  width?: number;
  height?: number;
  label?: string;
}

/** A Proof's life: planned, running, then a verdict. Anything but `pass` counts as not passed. */
export type ProofStage = "plan" | "running" | "pass" | "fail" | "partial";

export type ProofVerdict = Extract<ProofStage, "pass" | "fail" | "partial">;

/** What the Proof exercised. */
export type ProofTarget = "web" | "phone" | "desktop" | "cli";

export interface ProofStep {
  title: string;
  status: "pending" | "pass" | "fail" | "skipped";
  detail?: string;
  /** Indexes into the Proof's `evidence`. */
  evidence?: number[];
}

/** A Proof: plan, steps, verdict and evidence, kept in `.gg/proof/<id>/proof.json`. */
export interface Proof {
  id: string;
  title: string;
  stage: ProofStage;
  target: ProofTarget;
  createdAt: string;
  updatedAt: string;
  /** The project it ran in. */
  cwd: string;
  sessionPath?: string;
  /** What will be checked, written before running. */
  plan: string[];
  steps: ProofStep[];
  /** One or two sentences on the outcome. */
  summary?: string;
  evidence: VisualMedia[];
  /** Self-contained HTML report next to proof.json. */
  reportPath?: string;
  /** Where the media was published for a pull request (`gg-proof` branch). */
  published?: { branch: string; commit: string; urls: string[] };
}

/** A row in a Proof list (GET /proofs). */
export interface ProofSummary {
  id: string;
  title: string;
  stage: ProofStage;
  target: ProofTarget;
  createdAt: string;
  updatedAt: string;
  stepsPassed: number;
  stepsTotal: number;
  /** First image or video poster, for a thumbnail. */
  thumbnail?: string;
  sessionPath?: string;
}

/** Who drives the agent's browser or device: the agent, or the user after Take over. */
export type AgentStreamOwner = "agent" | "human";

/** Server → app messages on the agent stream WebSocket. */
export type AgentStreamFrame =
  | {
      type: "frame";
      source: "browser" | "device" | "desktop";
      /** Base64 JPEG. */
      data: string;
      width: number;
      height: number;
      t: number;
      owner: AgentStreamOwner;
      url?: string;
      title?: string;
    }
  | { type: "owner"; owner: AgentStreamOwner }
  /** Nothing to show: the agent has no browser or device open. */
  | { type: "idle" };

/** App → server input while the user has taken over (CSS pixels of the frame). */
export type AgentStreamInput =
  | { type: "take" }
  | { type: "give" }
  | {
      type: "mouse";
      action: "move" | "down" | "up" | "wheel";
      x: number;
      y: number;
      button?: "left" | "right" | "middle";
      clickCount?: number;
      deltaX?: number;
      deltaY?: number;
    }
  | { type: "key"; action: "down" | "up"; key: string; code?: string; text?: string }
  | { type: "text"; text: string };

/** A run's state for a phone's list, Live Activities and widgets (GET /run-status). */
export interface PhoneRunStatus {
  sessionPath: string | null;
  cwd: string;
  title: string;
  state: "working" | "needs_you" | "done" | "failed";
  updatedAt: string;
  proof?: ProofSummary;
}

export interface ShareReviewSource {
  conversationId: string;
  scope: "turn" | "all" | "staged";
  runId?: string;
}
export interface ShareReviewRequest extends ShareReviewSource {
  selected?: string[];
  digest?: string;
}
export interface ShareReviewResult {
  choices: { id: string; label: string; kind: "file" | "evidence" }[];
  warning?: string;
  html?: string;
  digest?: string;
}
