import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DebateThread } from "@/components/DebateThread";
import { NewDebateForm } from "@/components/NewDebateForm";
import type { DebateView } from "@/lib/types";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/new" }));

const base: DebateView = { id: "d", idea: "Dog walking app", links: [], status: "completed", selected: ["engineer", "product"], rounds: [], scenes: [], verdict: null, error: null };
const debated: DebateView = {
  ...base,
  rounds: [
    { round: 1, messages: [
      { agent: "engineer", availability: "ok", content: "Feasible with effort", stance: "support", reasons: [{ text: "Maps APIs exist", source: null }] },
      { agent: "product", availability: "unavailable", content: "" },
    ] },
    { round: 2, messages: [
      { agent: "engineer", availability: "ok", content: "Battery drain kills it", stance: "oppose" },
      { agent: "product", availability: "unavailable", content: "" },
    ] },
  ],
  verdict: { verdict: "Build an MVP first", confidence: 0.72, dissent_summary: "GPS risk",
    points: [{ side: "pro", text: "People pay for trust", expert: "engineer" }, { side: "con", text: "Battery drain", expert: "engineer" }] },
};

describe("DebateThread", () => {
  it("renders both acts, missing experts and the verdict", () => {
    render(<DebateThread view={debated} />);
    const act1 = within(screen.getByRole("region", { name: /Act one/ }));
    expect(act1.getByLabelText("Engineer position")).toHaveTextContent("Feasible with effort");
    expect(act1.getByLabelText("Product position")).toHaveTextContent("Unavailable this round");
    const verdict = screen.getByRole("region", { name: "Final verdict" });
    expect(verdict).toHaveTextContent("72% confidence");
    expect(verdict).toHaveTextContent("GPS risk");
    expect(within(verdict).getByRole("heading", { name: "Pros" }).nextSibling).toHaveTextContent("People pay for trust Engineer, own judgement");
    expect(within(verdict).getByRole("heading", { name: "Cons" }).nextSibling).toHaveTextContent("Battery drain Engineer, own judgement");
    expect(verdict).toHaveTextContent("Lowered because Product never answered.");
  });

  it("points out a change of mind", () => {
    render(<DebateThread view={debated} />);
    expect(screen.getByText("(was for, now against)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Engineer.*for, then against/ })).toBeInTheDocument();
  });

  it("follows one expert by folding the others", () => {
    const view = { ...debated, rounds: [{ round: 1, messages: [
      { agent: "engineer", availability: "ok" as const, content: "Hard" }, { agent: "product", availability: "ok" as const, content: "Easy" },
    ] }] };
    render(<DebateThread view={view} />);
    fireEvent.click(screen.getByRole("button", { name: /Product/ }));
    expect(screen.queryByText("Hard")).not.toBeInTheDocument();
    expect(screen.getByText("Easy")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show everyone" }));
    expect(screen.getByText("Hard")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Product/ })).toHaveFocus();
  });

  it("shows who is still preparing while live", () => {
    render(<DebateThread view={{ ...base, status: "running", rounds: [{ round: 1, messages: [{ agent: "engineer", availability: "ok", content: "Hard" }] }] }} />);
    expect(screen.getByLabelText("Product position")).toHaveTextContent("Preparing an answer");
    expect(screen.getByRole("status")).toHaveTextContent("Engineer has spoken");
    expect(screen.getByText("Act one").closest("li")).toHaveAttribute("aria-current", "step");
  });

  it("offers to finish a paused debate and keeps what was said", () => {
    const finish = vi.fn();
    render(<DebateThread view={{ ...debated, verdict: null, status: "paused", error: "The free model quota is used up for now." }} onRetry={finish} />);
    expect(screen.getByRole("alert")).toHaveTextContent("quota is used up");
    expect(screen.getByText("Feasible with effort")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Finish this debate" }));
    expect(finish).toHaveBeenCalled();
  });

  it("says when Gemini answered", () => {
    const view = { ...base, rounds: [{ round: 1, messages: [{ agent: "engineer", availability: "ok" as const, content: "x", model: "gemini-3.5-flash-lite" }] }] };
    render(<DebateThread view={view} />);
    expect(screen.getByText(/Answered by Gemini/)).toBeInTheDocument();
  });

  it("offers a retry when a debate failed", () => {
    const retry = vi.fn();
    render(<DebateThread view={{ ...base, status: "failed", error: "boom" }} onRetry={retry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("boom");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalled();
  });
});

describe("NewDebateForm", () => {
  beforeEach(() => {
    push.mockClear();
    vi.restoreAllMocks();
  });

  it("asks for a longer idea, then posts and navigates", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "abc", status: "queued" }), { status: 202 }),
    );
    render(<NewDebateForm />);
    const button = screen.getByRole("button", { name: "Start debate" });
    fireEvent.click(button);
    expect(screen.getByRole("alert")).toHaveTextContent("at least 10 characters");
    expect(screen.getByLabelText(/Your idea/)).toHaveFocus();
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Your idea/), { target: { value: "A marketplace for dog walkers" } });
    fireEvent.click(button);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/debate/abc"));
    expect(JSON.parse(fetchMock.mock.calls[0][1]!.body as string)).toMatchObject({ idea_text: "A marketplace for dog walkers", links: [] });
  });

  it("surfaces API errors such as rate limits", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ detail: "rate limit exceeded: 5 per 1 hour" }), { status: 429 }),
    );
    render(<NewDebateForm />);
    fireEvent.change(screen.getByLabelText(/Your idea/), { target: { value: "A marketplace for dog walkers" } });
    fireEvent.click(screen.getByRole("button", { name: "Start debate" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("rate limit exceeded");
    expect(push).not.toHaveBeenCalled();
  });

  it("fills in an example idea and rejects links without https", () => {
    render(<NewDebateForm />);
    fireEvent.click(screen.getByRole("button", { name: "Maths tutor" }));
    expect(screen.getByLabelText(/Your idea/)).toHaveDisplayValue(/maths tutor/);
    fireEvent.change(screen.getByLabelText(/Links/), { target: { value: "example.com" } });
    expect(screen.getByText("Start each link with https://")).toBeInTheDocument();
  });

  it("limits links to three", () => {
    render(<NewDebateForm />);
    fireEvent.change(screen.getByLabelText(/Your idea/), { target: { value: "A marketplace for dog walkers" } });
    fireEvent.change(screen.getByLabelText(/Links/), { target: { value: "https://a.co\nhttps://b.co\nhttps://c.co\nhttps://d.co" } });
    expect(screen.getByText("Use at most 3 links.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start debate" }));
    expect(screen.getByLabelText(/Links/)).toHaveFocus();
  });
});
