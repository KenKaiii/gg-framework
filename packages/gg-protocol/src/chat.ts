export type ChatAgentId = "general" | "therapist" | "research";

export type JiwaCategory =
  "identity" | "voice" | "interaction" | "boundaries" | "workflow" | "other";

export interface JiwaEntry {
  id: string;
  text: string;
  category: JiwaCategory;
  importance: number;
  createdAt: string;
  updatedAt: string;
}

export type MemoryCategory =
  "identity" | "preference" | "project" | "relationship" | "health" | "other";

export interface Memory {
  id: string;
  text: string;
  category: MemoryCategory;
  importance: number;
  createdAt: string;
  updatedAt: string;
}
