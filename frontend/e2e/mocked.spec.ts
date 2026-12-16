import type { Page } from "@playwright/test";
import type { ApiDebate, Stance } from "../lib/types";
import { expect, IDEA, submitIdea, test } from "./fixtures";

const ID = "11111111-1111-4111-8111-111111111111";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type" };

const debate = (over: Partial<ApiDebate> = {}): ApiDebate => ({
  id: ID, created_at: "2026-12-16T10:00:00Z", idea_text: IDEA, status: "running", selected_agents: [],
  verdict: null, verdict_confidence: null, dissent_summary: null, error: null, rounds: [], ...over,
});

const message = (agent: string, content: string, stance: Stance) => ({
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
  await expect(page.getByRole("region", { name: /Act two/ })).toContainText("Still worth it");
});

test("invalid input explains what to fix and sends nothing", async ({ page }) => {
  await mockApi(page, [completed]);
  let posts = 0;
  page.on("request", (r) => r.method() === "POST" && posts++);
  await page.goto("/new");
  const start = page.getByRole("button", { name: "Start debate" });
  const alert = page.locator("main").getByRole("alert");
  await start.click();
  await expect(alert).toContainText("at least 10 characters");
  await expect(page.getByLabel(/Your idea/)).toBeFocused();
  await page.getByLabel(/Your idea/).fill(IDEA);
  await page.getByLabel(/Links/).fill(["a", "b", "c", "d"].map((h) => `https://${h}.co`).join("\n"));
  await start.click();
  await expect(alert).toContainText("Use at most 3 links.");
  await expect(page.getByLabel(/Links/)).toBeFocused();
  expect(posts).toBe(0);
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
    await submitIdea(page, IDEA, ["https://example.com"]);
    await expect(page.locator("main").getByRole("alert")).toContainText(shown);
    await expect(page).toHaveURL(/\/new$/);
  });
}

test("a failed debate shows its error message", async ({ page }) => {
  await mockApi(page, [debate({ status: "failed", error: "None of the experts could be reached." })]);
  await page.goto(`/debate/${ID}`);
  await expect(page.locator("main").getByRole("alert")).toContainText("None of the experts could be reached.");
  await expect(page.getByRole("button", { name: "Try again" })).toBeEnabled();
});

test("following one expert folds the others", async ({ page }) => {
  await mockApi(page, [completed]);
  await page.goto(`/debate/${ID}`);
  await page.getByRole("button", { name: /^Engineer/ }).click();
  await expect(page.getByText("Walkers will pay")).toHaveCount(0);
  await expect(page.getByText("GPS is hard")).toBeVisible();
});

test("the theme choice is remembered", async ({ page }) => {
  await mockApi(page, [completed]);
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/new");
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await background();
  await page.getByRole("button", { name: "Switch between light and dark" }).click();
  const dark = await background();
  expect(dark).not.toBe(light);
  await page.reload();
  expect(await background()).toBe(dark);
});

test("works on a phone: no sideways scroll, history in a drawer", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, [completed]);
  await page.goto(`/debate/${ID}`);
  await expect(page.getByRole("region", { name: "Final verdict" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Open history" }).click();
  await expect(page.getByRole("dialog", { name: "History" }).getByRole("link", { name: "New debate" })).toBeVisible();
});

test("source links keep a readable width on a laptop", async ({ page }) => {
  await mockApi(page, [{ ...completed, rounds: [{ round: 1, messages: [{
    ...message("sales", "Walkers will pay. ".repeat(20), "support"),
    grounding_used: [{ tool: "search", sources: [{ url: "https://marketing-research.example.com/a", title: "A" }] }],
  }] }] }]);
  for (const width of [1024, 1280, 1366, 1600]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/debate/${ID}`);
    const box = await page.getByRole("complementary", { name: "Sales sources" }).boundingBox();
    expect(box!.width, `at ${width}px`).toBeGreaterThanOrEqual(140);
  }
});

test("a paused debate can be finished", async ({ page }) => {
  const paused = debate({
    status: "paused", error: "The free model quota is used up for now.", selected_agents: ["sales", "engineer"],
    rounds: [{ round: 1, messages: completed.rounds[0].messages }],
  });
  let resumed = false;
  await page.route("**/api/debates**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/resume")) {
      resumed = true;
      return route.fulfill({ status: 202, headers: cors, json: { id: ID, status: "running" } });
    }
    const state = resumed ? completed : paused;
    return route.fulfill({ headers: cors, json: path.endsWith(ID) ? state : [state] });
  });
  await page.goto(`/debate/${ID}`);
  await expect(page.getByText("Walkers will pay")).toBeVisible();
  await page.getByRole("button", { name: "Finish this debate" }).click();
  await expect(page.getByRole("region", { name: "Final verdict" })).toContainText("Build a small pilot");
});
