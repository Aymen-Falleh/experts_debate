import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DebateThread } from "@/components/DebateThread";
import { NewDebateForm } from "@/components/NewDebateForm";
import type { DebateView } from "@/lib/types";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/new" }));

const base: DebateView = { id: "d", idea: "Dog walking app", status: "completed", selected: ["engineer", "product"], rounds: [], verdict: null, error: null };

describe("DebateThread (public view, no session needed)", () => {
  it("renders rounds, role labels, unavailable notes and the verdict card", () => {
    render(
      <DebateThread
        view={{
          ...base,
          rounds: [{ round: 1, messages: [
            { agent: "engineer", availability: "ok", content: "Feasible with effort", stance: "support" },
            { agent: "product", availability: "unavailable", content: "" },
          ] }],
          verdict: { verdict: "Build an MVP first", confidence: 0.72, dissent_summary: "GPS risk" },
        }}
      />,
    );
    expect(screen.getByText("Round 1 · Opening positions")).toBeInTheDocument();
    expect(screen.getByLabelText("Engineer position")).toHaveTextContent("Feasible with effort");
    expect(screen.getByLabelText("Product position")).toHaveTextContent("Unavailable this round");
    expect(screen.getByLabelText("Final verdict")).toHaveTextContent("confidence 72%");
    expect(screen.getByText("GPS risk")).toBeInTheDocument();
  });

  it("shows a deliberating state while running and an alert on failure", () => {
    const { rerender } = render(<DebateThread view={{ ...base, status: "running" }} />);
    expect(screen.getByRole("status")).toHaveTextContent("deliberating");
    rerender(<DebateThread view={{ ...base, status: "failed", error: "boom" }} />);
    expect(screen.getByRole("alert")).toHaveTextContent("boom");
  });
});

describe("NewDebateForm", () => {
  beforeEach(() => {
    push.mockClear();
    vi.restoreAllMocks();
  });

  it("disables submit until the idea is long enough, then posts and navigates", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "abc", status: "queued" }), { status: 202 }),
    );
    render(<NewDebateForm />);
    const button = screen.getByRole("button", { name: "Start debate" });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Your idea/), { target: { value: "A marketplace for dog walkers" } });
    expect(button).toBeEnabled();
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

  it("limits links to three", () => {
    render(<NewDebateForm />);
    fireEvent.change(screen.getByLabelText(/Your idea/), { target: { value: "A marketplace for dog walkers" } });
    fireEvent.change(screen.getByLabelText(/Links/), { target: { value: "https://a.co\nhttps://b.co\nhttps://c.co\nhttps://d.co" } });
    expect(screen.getByRole("button", { name: "Start debate" })).toBeDisabled();
    expect(screen.getByText("Use at most 3 links.")).toBeInTheDocument();
  });
});
