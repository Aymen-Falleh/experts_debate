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
    if (url.pathname.includes("/speech/")) return route.fulfill({ status: 503, headers: cors, json: { detail: "voices are not available" } });
    if (url.pathname.endsWith(ID)) {
      return route.fulfill({ headers: cors, json: states[Math.min(i++, states.length - 1)] });
    }
    if (route.request().method() === "POST") {
      return route.fulfill({ status: 202, headers: cors, json: { id: ID, status: "queued" } });
    }
    return route.fulfill({ headers: cors, json: [states[states.length - 1]] });
  });
}

const SOURCE = { url: "https://prices.example.com/walks", title: "What dog walking costs", text: "15 euros a walk" };
const line = (speaker: string, text: string, over = {}) => ({ speaker, to: "all", mood: "calm" as const, text, source: null, ...over });
const staged: ApiDebate = {
  ...completed, decision: "go_with_changes", first_test: "Ask ten owners to prepay",
  verdict_points: [
    { side: "pro", text: "Owners already pay for walks", expert: "sales", source: SOURCE },
    { side: "con", text: "GPS drains batteries", expert: "engineer", source: null },
    { side: "fix", text: "Start without tracking", expert: "engineer", source: null },
  ],
  scenes: [
    { round: 1, lines: [line("moderator", "Who pays for this?"), line("sales", "Owners do, fifteen euros a walk.", { to: "engineer", source: SOURCE })] },
    { round: 2, lines: [line("engineer", "Not once the battery dies.", { to: "sales", mood: "firm" })] },
    { round: 3, lines: [line("moderator", "My decision: go, but change it first.")] },
  ],
};

const next = (page: Page) => page.keyboard.press("ArrowRight");
const spoken = (page: Page) => page.locator(".room-speech [role=status]");

test("an idea opens the room, and the story plays to the report one press at a time", async ({ page, allowedErrors }) => {
  allowedErrors.push(/status of 503/); // no voices here: the lines play with subtitles
  await mockApi(page, [debate(), staged], [
    { type: "status", status: "running" },
    { type: "node", node: "select_agents", selected: ["sales", "engineer"] },
    { type: "done", status: "completed", error: null },
  ]);
  await submitIdea(page, IDEA);
  await expect(page).toHaveURL(new RegExp(`/debate/${ID}$`));
  await page.getByRole("button", { name: "Enter the war room" }).click({ timeout: 60_000 });
  await page.getByRole("button", { name: "Meet the panel" }).click();
  await expect(page.getByRole("heading", { name: "Vera" })).toBeVisible();
  await page.getByRole("button", { name: "Start the debate" }).click();
  await expect(page.getByRole("heading", { name: "Round 1" })).toBeVisible();
  await expect(spoken(page)).toHaveText("Vera: Who pays for this?", { timeout: 15_000 }); // the title moves on by itself
  await next(page);
  await expect(spoken(page)).toHaveText("Marcus: Owners do, fifteen euros a walk.");
  await expect(page.getByRole("complementary", { name: "Source" }).getByRole("link")).toHaveAttribute("href", SOURCE.url);
  await page.keyboard.press("ArrowLeft");
  await expect(spoken(page)).toHaveText("Vera: Who pays for this?");
  await next(page); await next(page); await next(page);
  await expect(spoken(page)).toHaveText("Leo: Not once the battery dies.", { timeout: 15_000 });
  await page.getByRole("button", { name: "Next: Vera" }).click();
  await page.getByRole("button", { name: "See the report" }).click();
  const report = page.getByRole("region", { name: "Go, with changes" });
  await expect(report).toContainText("Build a small pilot");
  await expect(report).toContainText("Owners already pay for walks");
  await expect(report).toContainText("Start without tracking");
  await expect(report).toContainText("Ask ten owners to prepay");
  await expect(report.getByRole("link", { name: "prices.example.com" })).toHaveAttribute("href", SOURCE.url);
  await expect(report.getByText("Changed their mind")).toBeVisible();
  await expect(report.getByRole("link", { name: "Download PDF" })).toHaveAttribute("href", `/debate/${ID}/report?print=1`);
});

test("auto-play needs no presses, and the verdict can be reached at once", async ({ page, allowedErrors }) => {
  test.setTimeout(90_000);
  allowedErrors.push(/status of 503/);
  await mockApi(page, [staged]);
  await page.goto(`/debate/${ID}`);
  await page.getByRole("button", { name: "Enter the war room" }).click({ timeout: 60_000 });
  await page.getByRole("button", { name: "Auto-play off" }).click();
  await expect(spoken(page)).toContainText("Owners do", { timeout: 45_000 });
  await page.getByRole("button", { name: "Skip to the verdict" }).click();
  await expect(page.getByRole("region", { name: "Go, with changes" })).toBeVisible();
});

test("changing the picture quality mid-scene never breaks the picture", async ({ page, allowedErrors }) => {
  allowedErrors.push(/status of 503/);
  await mockApi(page, [staged]);
  await page.goto(`/debate/${ID}?quality=2`); // a pinned level also exposes the switch
  await page.getByRole("button", { name: "Enter the war room" }).click({ timeout: 60_000 });
  for (const level of [3, 4, 2, 0, 3]) {
    await page.evaluate((n) => (window as unknown as { setTier: (n: number) => void }).setTier(n), level);
    await page.waitForTimeout(900); // the fixture fails on any graphics error
  }
});

test("a debate from before scenes existed still plays its written answers", async ({ page }) => {
  await mockApi(page, [completed]);
  await page.goto(`/debate/${ID}`);
  await page.getByRole("button", { name: "Enter the war room" }).click({ timeout: 60_000 });
  await next(page); await next(page);
  await expect(spoken(page)).toHaveText("Marcus: Walkers will pay", { timeout: 15_000 });
  await page.getByRole("button", { name: "Skip to the verdict" }).click();
  await expect(page.getByRole("region", { name: "The verdict" })).toContainText("Build a small pilot");
});

test("the transcript is one click away before entering and from the report", async ({ page }) => {
  await mockApi(page, [completed]);
  await page.goto(`/debate/${ID}`);
  await page.getByRole("link", { name: "Transcript", exact: true }).click({ timeout: 10_000 });
  await expect(page.getByRole("region", { name: /Final verdict/ })).toBeVisible();
  await page.getByRole("link", { name: "Watch it in the war room" }).click();
  await page.getByRole("button", { name: "Enter the war room" }).click({ timeout: 60_000 });
  await page.getByRole("button", { name: "Skip to the verdict" }).click();
  await page.getByRole("link", { name: "Transcript", exact: true }).click();
  await expect(page).toHaveURL(/\/transcript$/);
});

test("without 3D support the transcript opens instead", async ({ page }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return type.startsWith("webgl") ? null : (real as (...a: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof real;
  });
  await mockApi(page, [completed]);
  await page.goto(`/debate/${ID}`);
  await expect(page).toHaveURL(/\/transcript$/);
  await expect(page.getByRole("region", { name: /Final verdict/ })).toBeVisible();
});

test("the room fits a phone and respects reduced motion", async ({ page, allowedErrors }) => {
  allowedErrors.push(/status of 503/);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, [staged]);
  await page.goto(`/debate/${ID}`);
  await page.getByRole("button", { name: "Enter the war room" }).click({ timeout: 60_000 });
  await next(page); await next(page);
  await expect(spoken(page)).toContainText("Who pays", { timeout: 15_000 });
  const words = (await page.locator(".room-line").boundingBox())!, controls = (await page.locator(".room-controls").boundingBox())!;
  expect(words.y + words.height).toBeLessThanOrEqual(controls.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("a shared link opens a finished debate and survives a reload", async ({ page }) => {
  await mockApi(page, [completed]);
  await page.goto(`/debate/${ID}/transcript`);
  await expect(page.getByRole("region", { name: /Final verdict/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("region", { name: /Final verdict/ })).toBeVisible();
  await expect(page.getByRole("region", { name: /Act two/ })).toContainText("Still worth it");
});

test("invalid input explains what to fix and sends nothing", async ({ page }) => {
  await mockApi(page, [completed]);
  let posts = 0;
  page.on("request", (r) => r.method() === "POST" && posts++);
  await page.goto("/new");
  const start = page.getByRole("button", { name: "Open the war room" });
  const alert = page.locator("main").getByRole("alert");
  await start.click();
  await expect(alert).toContainText("at least 10 characters");
  await expect(page.getByLabel(/Your idea/)).toBeFocused();
  await page.getByLabel(/Your idea/).fill(IDEA);
  await page.getByLabel(/Links/).fill("example.com");
  await start.click();
  await expect(alert).toContainText("Start each link with https://");
  await expect(page.getByLabel(/Links/)).toBeFocused();
  expect(posts).toBe(0);
});

test("the briefing: what the idea covers, links as chips, Ctrl+Enter, and the history drawer", async ({ page }) => {
  await mockApi(page, [completed]);
  await page.addInitScript(() => localStorage.setItem("experts-debate:ids", JSON.stringify(["11111111-1111-4111-8111-111111111111"])));
  await page.goto("/new");
  const covers = page.getByRole("list", { name: "What your idea covers" });
  await page.getByRole("button", { name: /Leftover food/ }).click();
  await expect(page.getByLabel(/Your idea/)).toBeFocused();
  await expect(covers.locator("li[data-met=true]")).toHaveCount(4);
  await expect(page.getByText("That's a clear brief.")).toBeVisible();

  const links = page.getByLabel(/Links/);
  for (const l of ["https://a.co", "https://b.co", "https://c.co"]) { await links.fill(l); await links.press("Enter"); }
  await expect(links).toBeDisabled();
  await page.getByRole("button", { name: "Remove link b.co" }).click();
  await expect(links).toBeEnabled();

  const open = page.getByRole("button", { name: /Your debates/ });
  await expect(open).toContainText("1");
  await open.click();
  const drawer = page.getByRole("dialog", { name: "Your debates" });
  await expect(drawer.getByRole("link", { name: IDEA })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(open).toBeFocused();

  const sent = page.waitForRequest((r) => r.method() === "POST");
  await page.getByLabel(/Your idea/).press("Control+Enter");
  expect((await sent).postDataJSON()).toMatchObject({ links: ["https://a.co", "https://c.co"] });
  await expect(page).toHaveURL(new RegExp(`/debate/${ID}$`));
});

test("the briefing fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, [completed]);
  await page.goto("/new");
  await expect(page.getByRole("button", { name: "Open the war room" })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("the report prints as a plain page, also for an old debate", async ({ page }) => {
  await page.addInitScript(() => { (window as unknown as { printed: number }).printed = 0; window.print = () => { (window as unknown as { printed: number }).printed++; }; });
  await mockApi(page, [staged]);
  await page.goto(`/debate/${ID}/report?print=1`);
  const report = page.getByRole("region", { name: "Go, with changes" });
  await expect(report).toContainText("Ask ten owners to prepay");
  await expect(report.getByText("Changed their mind")).toBeVisible(); // the engineer went from mixed to for
  await expect(report.getByText(/Sources: 1 page cited/)).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);

  await mockApi(page, [completed]);
  await page.goto(`/debate/${ID}/report`);
  await expect(page.getByRole("region", { name: "The verdict" })).toContainText("Build a small pilot");
  await expect(page.getByRole("button", { name: "Save as PDF or print" })).toBeEnabled();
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
  await page.goto(`/debate/${ID}/transcript`);
  await expect(page.locator("main").getByRole("alert")).toContainText("None of the experts could be reached.");
  await expect(page.getByRole("button", { name: "Try again" })).toBeEnabled();
});

test("following one expert folds the others", async ({ page }) => {
  await mockApi(page, [completed]);
  await page.goto(`/debate/${ID}/transcript`);
  await page.getByRole("button", { name: /Engineer.*for/ }).click();
  await expect(page.getByText("Walkers will pay")).toHaveCount(0);
  await expect(page.getByText("GPS is hard")).toBeVisible();
});

test("the theme choice is remembered", async ({ page }) => {
  await mockApi(page, [completed]);
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(`/debate/${ID}/transcript`);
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
  await page.goto(`/debate/${ID}/transcript`);
  await expect(page.getByRole("region", { name: /Final verdict/ })).toBeVisible();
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
    await page.goto(`/debate/${ID}/transcript`);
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
  await page.goto(`/debate/${ID}/transcript`);
  await expect(page.getByText("Walkers will pay")).toBeVisible();
  await page.getByRole("button", { name: "Finish this debate" }).click();
  await expect(page.getByRole("region", { name: /Final verdict/ })).toContainText("Build a small pilot");
});
