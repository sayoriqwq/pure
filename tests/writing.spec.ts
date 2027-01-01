import { expect, test, type Locator } from "@playwright/test";

test.use({
  viewport: { width: 1440, height: 750 },
  launchOptions: async ({ launchOptions }, use) => {
    await use({ ...launchOptions, ignoreDefaultArgs: ["--hide-scrollbars"] });
  },
});

test("the article title grows in place when a scrollbar appears and on return", async ({
  page,
}) => {
  const measure = (title: Locator) =>
    title.evaluate(async (el) => {
      await document.fonts.ready;
      const { x, y } = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        rail: document.querySelector("nav")!.getBoundingClientRect().x,
        x,
        y,
        weight: style.fontWeight,
        size: style.fontSize,
        line: style.lineHeight,
      };
    });
  await page.goto("/");
  const link = page.getByRole("link", { name: /做设计要有动机/ });
  const title = link.locator("span");
  await title.hover();
  const before = await measure(title);
  expect(before).toMatchObject({ weight: "400", size: "16px", line: "28px" });
  const articleTitle = { ...before, size: "24px", line: "32px" };
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(750);
  await expect(page.locator("#sunlit-sky")).toHaveCSS("width", "1440px");
  await title.click();
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("做设计要有动机");
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(750);
  expect(await measure(heading)).toEqual(articleTitle);
  await page.goBack();
  expect(await measure(title)).toEqual(before);
  await page.goForward();
  expect(await measure(heading)).toEqual(articleTitle);
});
