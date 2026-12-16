import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DebateLive } from "@/components/DebateLive";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

class FakeEventSource {
  static all: FakeEventSource[] = [];
  onerror: (() => void) | null = null;
  onopen: (() => void) | null = null;
  closed = false;
  private handlers: Record<string, (e: MessageEvent) => void> = {};
  constructor() {
    FakeEventSource.all.push(this);
  }
  addEventListener(type: string, fn: (e: MessageEvent) => void) {
    this.handlers[type] = fn;
  }
  close() {
    this.closed = true;
  }
  emit(ev: { type: string; [k: string]: unknown }) {
    this.handlers[ev.type]({ data: JSON.stringify(ev) } as MessageEvent);
  }
}

const debate = (over = {}) => ({
  id: "d", created_at: "", idea_text: "Dog walking", status: "running", selected_agents: [], verdict: null,
  verdict_confidence: null, dissent_summary: null, error: null, rounds: [], ...over,
});
const round1 = { type: "node", node: "call_agent", agent: "sales", round: 1, availability: "ok", summary: "Good margins" };
const flush = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  FakeEventSource.all = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("keeps the transcript and reconnects when the server restarts mid-debate", async () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(debate())));
  vi.stubGlobal("fetch", fetchMock);
  render(<DebateLive id="d" />);
  await flush();
  act(() => FakeEventSource.all[0].emit(round1));
  expect(screen.getByText("Good margins")).toBeInTheDocument();

  fetchMock.mockRejectedValueOnce(new Error("server down"));
  act(() => FakeEventSource.all[0].onerror!());
  expect(FakeEventSource.all[0].closed).toBe(true);
  expect(screen.getByRole("alert")).toHaveTextContent("Reconnecting");
  await flush(2000); // first retry fails
  await flush(2000); // second one connects
  expect(FakeEventSource.all).toHaveLength(2);
  act(() => FakeEventSource.all[1].onopen!());
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  act(() => FakeEventSource.all[1].emit(round1)); // replayed event must not duplicate the message
  expect(screen.getAllByText("Good margins")).toHaveLength(1);

  fetchMock.mockResolvedValue(
    new Response(JSON.stringify(debate({ status: "completed", verdict: "Build it", verdict_confidence: 0.8 }))),
  );
  act(() => FakeEventSource.all[1].emit({ type: "done", status: "completed", error: null }));
  await flush();
  expect(screen.getByText("Build it")).toBeInTheDocument();
  expect(FakeEventSource.all).toHaveLength(2);
});
