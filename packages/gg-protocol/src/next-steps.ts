export interface NextStepsSource {
  conversationId: string;
  runId: string;
}

export type NextStepsRequest = NextStepsSource &
  (
    | { action: "list" }
    | { action: "here"; selected: number[] }
    | { action: "background"; selected: number[]; confirmExtraUsage: true }
  );

export interface NextStep {
  id: number;
  text: string;
  after?: number;
  status: "available" | "sent" | "waiting" | "running" | "completed" | "failed" | "blocked";
  branch?: string;
}

export interface NextStepsSnapshot extends NextStepsSource {
  steps: NextStep[];
}
