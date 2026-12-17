import type { Page } from "@playwright/test";
import { expect, IDEA, submitIdea, test } from "./fixtures";

async function openTranscript(page: Page) {
  await page.getByRole("link", { name: "Transcript", exact: true }).click({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/transcript$/);
}

async function expectHealthyVerdict(page: Page) {
  const verdict = page.getByRole("region", { name: /Final verdict/ });
  await expect(verdict).toBeVisible({ timeout: 240_000 });
  await expect(verdict).not.toContainText("could not be generated");
  await expect(page.getByText(/Unavailable this round/)).toHaveCount(0);
}

test("normal idea reaches a verdict, survives a reload and can be shared", async ({ page, browser }) => {
  await submitIdea(page, IDEA);
  await openTranscript(page);
  await expect(page.getByRole("region", { name: /Act one/ })).toBeVisible({ timeout: 120_000 });
  await page.reload();
  await expectHealthyVerdict(page);
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(page.url());
  await expect(guest.getByRole("region", { name: /Final verdict/ })).toBeVisible();
});

test("a text-heavy link is researched by at least one expert", async ({ page }) => {
  await submitIdea(page, IDEA, ["https://en.wikipedia.org/wiki/Dog_walking"]);
  await openTranscript(page);
  await expectHealthyVerdict(page);
  await expect(page.getByText(/Researched on the web/).first()).toBeVisible();
});

test("a link without readable text does not break the debate", async ({ page }) => {
  await submitIdea(page, IDEA, ["https://httpbin.org/image/png"]);
  await openTranscript(page);
  await expectHealthyVerdict(page);
});
