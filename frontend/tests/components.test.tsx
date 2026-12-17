import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DebateThread } from "@/components/DebateThread";
import { Briefing } from "@/components/briefing/Briefing";
import { CaseFile } from "@/components/report/CaseFile";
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

/** Answers the history list with nothing, and the POST with `post`. */
function api(post: Response) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) =>
    init?.method === "POST" ? post : new Response("[]", { status: 200 }));
}
const posts = (m: ReturnType<typeof api>) => m.mock.calls.filter(([, init]) => init?.method === "POST");

describe("Briefing", () => {
  beforeEach(() => {
    push.mockClear();
    vi.restoreAllMocks();
  });

  it("asks for a longer idea, then posts and navigates", async () => {
    const fetchMock = api(new Response(JSON.stringify({ id: "abc", status: "queued" }), { status: 202 }));
    render(<Briefing />);
    const button = screen.getByRole("button", { name: "Open the war room" });
    fireEvent.click(button);
    expect(screen.getByRole("alert")).toHaveTextContent("at least 10 characters");
    expect(screen.getByLabelText(/Your idea/)).toHaveFocus();
    expect(posts(fetchMock)).toHaveLength(0);
    fireEvent.change(screen.getByLabelText(/Your idea/), { target: { value: "A marketplace for dog walkers" } });
    fireEvent.click(button);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/debate/abc"));
    expect(JSON.parse(posts(fetchMock)[0][1]!.body as string)).toMatchObject({ idea_text: "A marketplace for dog walkers", links: [] });
  });

  it("surfaces API errors such as rate limits and keeps the idea", async () => {
    api(new Response(JSON.stringify({ detail: "rate limit exceeded: 5 per 1 hour" }), { status: 429 }));
    render(<Briefing />);
    fireEvent.change(screen.getByLabelText(/Your idea/), { target: { value: "A marketplace for dog walkers" } });
    fireEvent.click(screen.getByRole("button", { name: "Open the war room" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("rate limit exceeded");
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/Your idea/)).toHaveDisplayValue("A marketplace for dog walkers");
    expect(screen.getByRole("button", { name: "Open the war room" })).toBeEnabled();
  });

  it("fills in an example and shows what the brief covers", () => {
    render(<Briefing />);
    fireEvent.click(screen.getByRole("button", { name: /Maths tutor/ }));
    expect(screen.getByLabelText(/Your idea/)).toHaveDisplayValue(/maths tutor/);
    expect(screen.getByLabelText(/Your idea/)).toHaveFocus();
    const covers = screen.getByRole("list", { name: "What your idea covers" });
    expect(within(covers).getByText("Price").closest("li")).toHaveAttribute("data-met", "true");
  });

  it("adds links as chips, rejects ones without https, and stops at three", async () => {
    const fetchMock = api(new Response(JSON.stringify({ id: "abc", status: "queued" }), { status: 202 }));
    render(<Briefing />);
    const input = screen.getByLabelText(/Links/);
    fireEvent.change(input, { target: { value: "example.com" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByText("Start each link with https://")).toBeInTheDocument();
    for (const l of ["https://a.co", "https://b.co", "https://c.co"]) {
      fireEvent.change(input, { target: { value: l } });
      fireEvent.keyDown(input, { key: "Enter" });
    }
    expect(screen.getByRole("button", { name: "Remove link a.co" })).toBeInTheDocument();
    expect(input).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Remove link b.co" }));
    expect(input).toBeEnabled();
    fireEvent.change(screen.getByLabelText(/Your idea/), { target: { value: "A marketplace for dog walkers" } });
    fireEvent.change(input, { target: { value: "https://d.co" } }); // typed, never confirmed: still sent
    fireEvent.click(screen.getByRole("button", { name: "Open the war room" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(JSON.parse(posts(fetchMock)[0][1]!.body as string).links).toEqual(["https://a.co", "https://c.co", "https://d.co"]);
  });
});

describe("CaseFile", () => {
  const page = { url: "https://www.prices.test/a", title: "Prices" };
  const judged: DebateView = {
    ...base, selected: ["engineer", "sales"],
    rounds: [
      { round: 1, messages: [
        { agent: "engineer", availability: "ok", content: "", stance: "mixed", sources: [page] },
        { agent: "sales", availability: "ok", content: "", stance: "support" },
      ] },
      { round: 2, messages: [{ agent: "engineer", availability: "ok", content: "", stance: "support" }] },
    ],
    verdict: {
      verdict: "Build a pilot.", confidence: 0.72, dissent_summary: "Batteries die.", decision: "go_with_changes", first_test: "Ask ten owners to prepay",
      points: [
        { side: "pro", text: "Owners pay already", expert: "sales", source: page },
        { side: "fix", text: "Drop tracking", expert: "engineer", source: null },
      ],
    },
  };

  it("shows the decision, the votes, both sides, the plan and the sources", () => {
    render(<CaseFile view={judged} mode="paper" />);
    const report = screen.getByRole("region", { name: "Go, with changes" });
    expect(within(report).getByRole("meter", { name: "Confidence" })).toHaveAttribute("aria-valuetext", "72%, fairly sure");
    expect(within(report).getByText("Changed their mind")).toBeInTheDocument();
    expect(within(report).getByText("2 for")).toBeInTheDocument();
    expect(within(report).getByText("Nobody made a case against it.")).toBeInTheDocument();
    expect(within(report).getByText("Drop tracking")).toBeInTheDocument();
    expect(within(report).getByText("Ask ten owners to prepay")).toBeInTheDocument();
    expect(within(report).getByText("Sources: 1 page cited")).toBeInTheDocument();
    expect(within(report).getByRole("link", { name: "prices.test" })).toHaveAttribute("href", page.url);
  });

  it("shows only what an old debate has", () => {
    render(<CaseFile view={{ ...base, verdict: { verdict: "Maybe.", confidence: 0.5, dissent_summary: "" } }} mode="room" />);
    expect(screen.getByRole("region", { name: "The verdict" })).toHaveTextContent("Maybe.");
    expect(screen.queryByText("How the table voted")).toBeNull();
    expect(screen.queryByText(/^Sources/)).toBeNull();
  });
});
