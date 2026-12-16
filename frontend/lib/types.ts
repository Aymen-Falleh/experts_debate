export type Availability = "ok" | "unavailable";
export type Status = "queued" | "running" | "paused" | "completed" | "failed";
export type Stance = "support" | "mixed" | "oppose";

export interface Source {
  url: string;
  title: string;
}
export interface AgentMsg {
  agent: string;
  availability: Availability;
  content: string;
  stance?: Stance | null;
  reasons?: string[];
  researched?: boolean;
  sources?: Source[];
  /** Model that wrote this answer, when known. */
  model?: string | null;
}
export interface RoundView {
  round: number;
  messages: AgentMsg[];
}
export interface VerdictPoint {
  side: "pro" | "con";
  text: string;
  expert: string;
}
export interface Verdict {
  verdict: string;
  confidence: number;
  dissent_summary: string;
  /** Missing on debates from before pros and cons existed. */
  points?: VerdictPoint[] | null;
  model?: string | null;
}
export interface DebateView {
  id: string;
  idea: string;
  links: string[];
  status: Status;
  selected: string[];
  rounds: RoundView[];
  verdict: Verdict | null;
  error: string | null;
}

export interface ApiPosition {
  stance?: Stance;
  reasons?: string[];
  model?: string | null;
}
export interface ApiGrounding {
  tool?: string;
  summary?: string;
  sources?: Source[];
}

/** Shape returned by GET /api/debates/{id} */
export interface ApiDebate {
  id: string;
  created_at: string;
  idea_text: string;
  idea_links?: string[];
  status: Status;
  selected_agents: string[];
  verdict: string | null;
  verdict_confidence: number | null;
  dissent_summary: string | null;
  verdict_points?: VerdictPoint[] | null;
  verdict_model?: string | null;
  error: string | null;
  rounds: {
    round: number;
    messages: {
      agent: string;
      availability: Availability;
      content: string;
      position: ApiPosition | null;
      grounding_used: ApiGrounding[] | null;
    }[];
  }[];
}

export type StreamEvent =
  | { type: "status"; status: Status }
  | { type: "node"; node: string; selected?: string[]; agent?: string; round?: number;
      availability?: Availability; summary?: string | null; position?: ApiPosition | null;
      grounding_used?: ApiGrounding[] | null; verdict?: Verdict | null }
  | { type: "done"; status: Status; error: string | null };
