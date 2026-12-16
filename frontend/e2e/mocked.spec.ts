import type { Page } from "@playwright/test";
import type { ApiDebate } from "../lib/types";
import { expect, IDEA, submitIdea, test } from "./fixtures";

const ID = "11111111-1111-4111-8111-111111111111";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type" };

const debate = (over: Partial<ApiDebate> = {}): ApiDebate => ({
  id: ID, created_at: "2026-12-16T10:00:00Z", idea_text: IDEA, status: "running", selected_agents: [],
  verdict: null, verdict_confidence: null, dissent_summary: null, error: null, rounds: [], ...over,
});

const message = (agent: string, content: string, stance: string) => ({
  agent, content, availability: "ok" as const, position: { stance }, grounding_used: [{ tool: "search" }],
});

const completed = debate({
  status: "completed", selected_agents: ["sales", "engineer"],
  verdict: "Build a small pilot", verdict_confidence: 0.72, dissent_summary: "GPS battery drain",
  rounds: [
    { round: 1, messages: [message("sales", "Walkers will pay", "support"), message("engineer", "GPS is hard", "mixed")] },
    { round: 2, messages: [message("sales", "Still worth it", "support"), message("engineer", "Use a library", "support")] },
  ],
});

/** Serves `states` in order for the debate (the last one repeats), plus an optional event stream. */
async function mockApi(page: Page, states: ApiDebate[], events: object[] = []) {
  let i = 0;
  await page.route("**/api/debates**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/stream")) {
      const body = events.map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
      return route.fulfill({ headers: cors, contentType: "text/event-stream", body });
    }
    if (url.pathname.endsWith(ID)) {
      return route.fulfill({ headers: cors, json: states[Math.min(i++, states.length - 1)] });
    }
    if (route.request().method() === "POST") {
      return route.fulfill({ status: 202, headers: cors, json: { id: ID, status: "queued" } });
    }
    return route.fulfill({ headers: cors, json: [states[states.length - 1]] });
  });
}

test("submits an idea, streams the debate and shows the verdict", async ({ page }) => {
  await mockApi(page, [debate(), completed], [
    { type: "status", status: "running" },
    { type: "node", node: "select_agents", selected: ["sales", "engineer"] },
    { type: "node", node: "call_agent", agent: "sales", round: 1, availability: "ok", summary: "Walkers will pay" },
    { type: "done", status: "completed", error: null },
  ]);
  await submitIdea(page, IDEA);
  await expect(page).toHaveURL(new RegExp(`/debate/${ID}$`));
  const verdict = page.getByRole("region", { name: "Final verdict" });
  await expect(verdict).toContainText("Build a small pilot");
  await expect(verdict).toContainText("72%");
  await expect(verdict).toContainText("GPS battery drain");
  await expect(page.getByRole("article")).toHaveCount(4);
});

test("a shared link opens a finished debate and survives a reload", async ({ page }) => {
  await mockApi(page, [completed]);
  await page.goto(`/debate/${ID}`);
  await expect(page.getByRole("region", { name: "Final verdict" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("region", { name: "Final verdict" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Round 2" })).toContainText("Still worth it");
});

test("invalid input cannot be submitted", async ({ page }) => {
  await mockApi(page, [completed]);
  await page.goto("/new");
  const start = page.getByRole("button", { name: "Start debate" });
  await expect(start).toBeDisabled();
  await page.getByLabel(/Your idea/).fill("short");
  await expect(start).toBeDisabled();
  await page.getByLabel(/Your idea/).fill(IDEA);
  await expect(start).toBeEnabled();
  await page.getByLabel(/Links/).fill(["a", "b", "c", "d"].map((h) => `https://${h}.co`).join("\n"));
  await expect(page.getByText("Use at most 3 links.")).toBeVisible();
  await expect(start).toBeDisabled();
});

for (const [name, status, detail, shown] of [
  ["rate limit", 429, "rate limit exceeded: 5 per 1 hour", /limit/i],
  ["rejected link", 422, [{ loc: ["body", "links"], msg: "Value error, links must be http(s) URLs" }], /links must be http/i],
] as const) {
  test(`a ${name} shows a readable message`, async ({ page, allowedErrors }) => {
    allowedErrors.push(new RegExp(`status of ${status}`));
    await page.route("**/api/debates**", (r) =>
      r.request().method() === "POST"
        ? r.fulfill({ status, headers: cors, json: { detail } })
        : r.fulfill({ headers: cors, json: [] }),
    );
    await submitIdea(page, IDEA, ["example.com"]);
    await expect(page.locator("main").getByRole("alert")).toContainText(shown);
    await expect(page).toHaveURL(/\/new$/);
  });
}

test("a failed debate shows its error message", async ({ page }) => {
  await mockApi(page, [debate({ status: "failed", error: "None of the experts could be reached." })]);
  await page.goto(`/debate/${ID}`);
  await expect(page.locator("main").getByRole("alert")).toContainText("None of the experts could be reached.");
});
