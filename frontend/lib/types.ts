export type Availability = "ok" | "unavailable";
export type Status = "queued" | "running" | "completed" | "failed";

export interface AgentMsg {
  agent: string;
  availability: Availability;
  content: string;
  stance?: string | null;
  grounded?: boolean;
}
export interface RoundView {
  round: number;
  messages: AgentMsg[];
}
export interface Verdict {
  verdict: string;
  confidence: number;
  dissent_summary: string;
}
export interface DebateView {
  id: string;
  idea: string;
  status: Status;
  selected: string[];
  rounds: RoundView[];
  verdict: Verdict | null;
  error: string | null;
}

/** Shape returned by GET /api/debates/{id} */
export interface ApiDebate {
  id: string;
  created_at: string;
  idea_text: string;
  status: Status;
  selected_agents: string[];
  verdict: string | null;
  verdict_confidence: number | null;
  dissent_summary: string | null;
  error: string | null;
  rounds: {
    round: number;
    messages: {
      agent: string;
      availability: Availability;
      content: string;
      position: { stance?: string } | null;
      grounding_used: unknown[] | null;
    }[];
  }[];
}

export type StreamEvent =
  | { type: "status"; status: Status }
  | { type: "node"; node: string; selected?: string[]; agent?: string; round?: number;
      availability?: Availability; summary?: string | null; verdict?: Verdict | null }
  | { type: "done"; status: Status; error: string | null };
