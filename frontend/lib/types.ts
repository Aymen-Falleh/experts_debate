export type Availability = "ok" | "unavailable";
export type Status = "queued" | "running" | "paused" | "completed" | "failed";
export type Stance = "support" | "mixed" | "oppose";

export interface Source {
  url: string;
  title: string;
  /** The passage the expert was shown. */
  text?: string;
}
/** A claim, and the page that backs it. No source means it is the expert's own judgement. */
export interface Reason {
  text: string;
  source: Source | null;
}
export type Mood = "calm" | "eager" | "confident" | "doubtful" | "worried" | "firm" | "amused" | "thoughtful" | "agreeing";
export interface Line {
  speaker: string;
  to: string;
  mood: Mood;
  text: string;
  source: Source | null;
}
export interface Scene {
  round: number;
  lines: Line[];
}
export type Decision = "go" | "go_with_changes" | "no_go";
export interface AgentMsg {
  agent: string;
  availability: Availability;
  content: string;
  stance?: Stance | null;
  reasons?: Reason[];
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
  side: "reason" | "pro" | "con" | "fix";
  text: string;
  expert: string;
  source?: Source | null;
}
export interface Verdict {
  verdict: string;
  confidence: number;
  dissent_summary: string;
  /** Missing on older debates, like the first test. */
  decision?: Decision | null;
  first_test?: string | null;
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
  scenes: Scene[];
  verdict: Verdict | null;
  error: string | null;
}

export interface ApiPosition {
  stance?: Stance;
  /** Plain strings on older debates. */
  reasons?: (string | Reason)[];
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
  decision?: Decision | null;
  first_test?: string | null;
  scenes?: Scene[];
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
      grounding_used?: ApiGrounding[] | null; verdict?: Verdict | null; scenes?: Scene[] }
  | { type: "done"; status: Status; error: string | null };
