// Play: channels, each with one captain that sends jobs to a coder per project.

export type PlayCritterBody = "wide" | "round" | "tall" | "diamond" | "gem";
export type PlayCritterEars = "cat" | "round" | "horn" | "antenna" | "none";
export type PlayCritterEyes = "normal" | "close" | "big" | "wide";
export type PlayTint =
  | "grey"
  | "sky"
  | "butter"
  | "sage"
  | "sand"
  | "lilac"
  | "mint"
  | "peri"
  | "rose"
  | "steel"
  | "olive";

/** A captain's Dot matrix face. */
export interface PlayCritter {
  body: PlayCritterBody;
  ears: PlayCritterEars;
  eyes: PlayCritterEyes;
  tint: PlayTint;
}

/** A channel's captain: the one thinking agent in it, with a name and a face of its own. */
export interface PlayLead {
  name: string;
  critter: PlayCritter;
}

/** Which of a channel's watchers are on: CI runs and the user's open pull requests. */
export interface PlayWatch {
  ci: boolean;
  pr: boolean;
}

/** A kind of risky step a coder stops for: pushes, merges, branch deletes, installs, manifest and .env edits. */
export type PlayRiskyKind = "push" | "merge" | "branch-delete" | "install" | "deps" | "env";

/** A job a coder ran: one fresh coder session per job. */
export interface PlayJobRecord {
  project: string;
  sessionPath: string;
  title: string;
  startedAt: string;
  /** When the job ended. Absent while it runs, and from older records. */
  endedAt?: string;
  /** One line on how it went: the coder's first line, or "Couldn't run: …". Absent while it runs. */
  outcome?: string;
}

/** rule, preference: stay until removed. decision, lesson, fact: age out unless confirmed. */
export type PlayMemoryKind = "rule" | "preference" | "decision" | "lesson" | "fact";

/** One line a captain keeps across sessions: in its channel, or shared by every captain. */
export interface PlayMemory {
  /** Short id the captain and the app refer to it by, like `m12`. */
  id: string;
  /** One line, at most 200 characters. */
  text: string;
  kind: PlayMemoryKind;
  createdAt: string;
  /** Last time it was saved or re-confirmed; the app marks it once 30 days old. */
  confirmedAt: string;
  /** YYYY-MM-DD: dropped after this day. */
  expiresAt?: string;
}

/** A channel's memory and the shared facts about the user, with their limits. */
export interface PlayMemorySnapshot {
  channel: PlayMemory[];
  shared: PlayMemory[];
  channelMax: number;
  sharedMax: number;
}

/** A channel, in `~/.gg/play/channels.json`: its captain, its projects and the jobs its coders ran. */
export interface PlayChannel {
  id: string;
  name: string;
  lead: PlayLead;
  /** Its projects (absolute paths): every job runs in one of them. */
  folders: string[];
  /** A short description of each project, by its path, written by a reader or the user. */
  about: Record<string, string>;
  /** Jobs sent to coders, newest first (at most 200): each one's fresh session. */
  jobs: PlayJobRecord[];
  /** The channel default: projects without their own entry, and projects added later, use it. */
  watch: PlayWatch;
  /** Each project's own watchers, by its path; a project with no entry uses `watch`. */
  projectWatch: Record<string, PlayWatch>;
  /** Kinds of risky step this channel's coders take without asking; older files load with none. */
  allowSteps: PlayRiskyKind[];
  /** The captain's conversation, once it has one. */
  leadSessionPath?: string;
  createdAt: string;
}

/** queued: a job waits; working: running; asking: waiting on the user. */
export type PlayCoderStatus = "queued" | "working" | "asking";

/** A project's live coder: one running or waiting job. */
export interface PlayCoderState {
  project: string;
  /** Its job's session, or null while the job waits to start. */
  sessionPath: string | null;
  /** The job's title. */
  title: string;
  status: PlayCoderStatus;
  /** Jobs waiting behind the running one. */
  queued: number;
}

export interface PlayChannelState extends Omit<PlayChannel, "jobs"> {
  // Latest captain or job activity. Older sidecars: fall back to createdAt.
  lastActiveMs?: number;
  /** The channel's folder: its captain session's cwd. */
  dir: string;
  /** Working while the captain or a coder runs, asking while one waits on the user. */
  status: "idle" | "working" | "asking";
  /** Projects still being read; the captain starts once this is empty. */
  reading: string[];
  /** Live coders (a job running or waiting), in the channel's project order. */
  coders: PlayCoderState[];
}

export interface PlayAskOption {
  label: string;
  value?: string;
  hint?: string;
  recommended?: boolean;
}

export interface PlayAskQuestion {
  id: string;
  question: string;
  kind: "confirm" | "choice" | "multi" | "text";
  detail?: string;
  options?: PlayAskOption[];
  allowOther?: boolean;
}

/** A question a captain or a coder is waiting on, for the requests tray. */
export interface PlayRequest {
  /** When the current question or plan first blocked the run. */
  requestAt?: number;
  sessionId: string;
  channelId: string;
  /** The coder's project; null: the captain asked. */
  project: string | null;
  /** The asking session's file, to open it at the question. */
  sessionPath: string | null;
  askId: string;
  questions: PlayAskQuestion[];
}

export interface PlayState {
  channels: PlayChannelState[];
  requests: PlayRequest[];
}

/** On a coder's user bubble: who sent the job. On a captain's: who sent a notice. */
export interface PlayMessageMarker {
  from: string;
  messageId: string;
  /** A job's short title: the bubble shows it in place of the whole job. */
  title?: string;
}

/** On the captain's user bubble: a coder's final answer to a job. */
export interface PlayReplyMarker {
  from: string;
  messageId: string;
  /** The coder's project and its job session, for an Open work link. */
  project?: string;
  sessionPath?: string;
}

/** A user bubble's Play label: a job or notice, or a coder's reply. */
export interface PlayBubble {
  kind: "message" | "reply";
  from: string;
  title?: string;
  project?: string;
  sessionPath?: string;
}

export interface PlayChannelCreateInput {
  name: string;
}

export interface PlayChannelUpdateInput {
  name?: string;
  /** Sets the default and that watcher for every project. */
  watch?: Partial<PlayWatch>;
  /** Sets one project's watchers. */
  projectWatch?: { folder: string; watch: Partial<PlayWatch> };
  /** Allows a kind of risky step for good (true) or makes it ask again (false). */
  allowSteps?: Partial<Record<PlayRiskyKind, boolean>>;
}

export interface PlayAnswerInput {
  sessionId: string;
  askId: string;
  answers: Record<string, string | string[]>;
}

/** A project's description in a channel, set by the user. */
export interface PlayAboutInput {
  folder: string;
  text: string;
}
