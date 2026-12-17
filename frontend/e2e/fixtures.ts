import { test as base, expect, type Page } from "@playwright/test";

export const IDEA = "A marketplace connecting dog walkers with owners, with live GPS tracking";

/** Every test also fails on console errors or missing CSS. Push a pattern to allow an expected error. */
export const test = base.extend<{ allowedErrors: RegExp[] }>({
  allowedErrors: [
    async ({ page }, use) => {
      const allowed: RegExp[] = [];
      const errors: string[] = [];
      // Graphics errors are only warnings to the browser, but they can freeze the picture.
      page.on("console", (m) => (m.type() === "error" || m.text().includes("GL_INVALID")) && errors.push(m.text()));
      page.on("pageerror", (e) => errors.push(String(e)));
      await use(allowed);
      expect(errors.filter((e) => !allowed.some((a) => a.test(e)))).toEqual([]);
      await expectStyled(page);
    },
    { auto: true },
  ],
});

async function expectStyled(page: Page) {
  const link = page.locator("a.btn, button.btn, .room-next, .room-top a").first(); // in the DOM at every width
  const background = await link.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(background, "stylesheet is missing").not.toBe("rgba(0, 0, 0, 0)");
}

export async function submitIdea(page: Page, idea: string, links: string[] = []) {
  await page.goto("/new");
  await page.getByLabel(/Your idea/).fill(idea);
  for (const l of links) {
    await page.getByLabel(/Links/).fill(l);
    await page.getByLabel(/Links/).press("Enter");
  }
  await page.getByRole("button", { name: "Open the war room" }).click();
}

export { expect };
