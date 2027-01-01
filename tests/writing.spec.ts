import { expect, test, type Locator, type Page } from "@playwright/test";
import { pageFonts } from "../src/page-fonts";

test.use({
  viewport: { width: 1440, height: 750 },
  launchOptions: async ({ launchOptions }, use) => {
    await use({ ...launchOptions, ignoreDefaultArgs: ["--hide-scrollbars"] });
  },
});

async function expectFont(page: Page, selector: string, family: RegExp, count = 1) {
  await expect(page.locator(selector)).toHaveCount(count);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("DOM.enable");
    await cdp.send("CSS.enable");
    const { root } = await cdp.send("DOM.getDocument");
    const { nodeIds } = await cdp.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector });
    expect(nodeIds, selector).toHaveLength(count);
    for (const nodeId of nodeIds) {
      const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
      expect(fonts, selector).toMatchObject([
        { isCustomFont: true, familyName: expect.stringMatching(family) },
      ]);
    }
  } finally {
    await cdp.detach();
  }
}

test("navigation, titles, dates and reading text keep their faces without network fonts", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("pure:preferences", JSON.stringify({ unlocked: true })),
  );
  const external: string[] = [];
  await page.route("**/*.woff2", (route) => {
    external.push(route.request().url());
    return route.abort();
  });
  await page.goto("/");
  await expectFont(page, "nav a", /Newsreader/, 3);
  await expectFont(page, "main li:first-child .post-title", /Noto Sans SC/);
  await expectFont(page, "main li:first-child time", /Inter/);
  await page.locator("main li a").first().click();
  await expect(page.locator("main h1")).toBeVisible();
  await expectFont(page, "main h1", /Noto Sans SC/);
  await page.goBack();
  await expectFont(page, "main li:first-child time", /Inter/);
  await page.goto("/reading-sample");
  await page.reload();
  await expectFont(page, "article h1", /Noto Sans SC/);
  await expectFont(page, "article > p:first-of-type", /Noto Sans SC/);
  await expectFont(page, "article > h2:first-of-type", /Noto Sans SC/);
  await expectFont(page, "article > pre:last-of-type code span.line:last-child", /JetBrains Mono/);
  await page.goto("/about");
  await expectFont(page, ".water .unlocked", /Newsreader/);
  expect(external).toEqual([]);
});

test("a Chinese-only article keeps the same title baseline as a bilingual one", async ({
  page,
}) => {
  await page.goto("/reading-sample");
  const title = page.locator("article > h1");
  const html = await title.evaluate((el) => el.outerHTML);
  const measure = async (body: string) => {
    const css = await pageFonts(body, false);
    return title.evaluate(async (el, css) => {
      document.querySelector("style[data-page-fonts]")!.textContent = css;
      await Promise.all(Array.from(document.fonts, (face) => face.load()));
      const range = new Range();
      range.selectNodeContents(el);
      const ink = range.getBoundingClientRect();
      return [ink.top - el.getBoundingClientRect().top, ink.height];
    }, css);
  };
  expect(await measure(html)).toEqual(await measure(html + "<p>Sunday morning</p>"));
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

test("on desktop a date opens its essay but the empty space beside it stays quiet", async ({
  page,
}) => {
  await page.goto("/");
  const link = page.getByRole("link", { name: /做设计要有动机/ });
  const blank = await link.locator("span").evaluate((el) => {
    const { right, y } = el.getBoundingClientRect();
    return document.elementFromPoint(right + 120, y + 12)?.closest("a")?.href;
  });
  expect(blank).toBeUndefined();
  await link.locator("time").click();
  await expect(page).toHaveURL(/\/design-needs-motivation\/?$/);
});

test("dates sit against their titles and preserve the space between essays", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  const links = page.locator("main li a");
  const first = links.first();
  const date = first.locator("time");
  await expect(date).toHaveText("Dec 31, 2026");
  await expect(date).toHaveCSS("font-variant-numeric", "proportional-nums");
  const title = await first.locator("span").boundingBox();
  const stamp = await date.boundingBox();
  const next = await links.nth(1).locator("span").boundingBox();
  expect(stamp!.y).toBe(title!.y + title!.height);
  expect(next!.y - (stamp!.y + stamp!.height)).toBe(24);
  expect((await first.boundingBox())!.height).toBe(52);
});

test("a narrow desktop window keeps its theme switch anchored when the article scrolls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 720, height: 840 });
  await page.goto("/");
  const theme = page.getByRole("button", { name: "Toggle theme" });
  const before = await theme.boundingBox();
  await page.getByRole("link", { name: /做设计要有动机/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("做设计要有动机");
  expect(await theme.boundingBox()).toEqual(before);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
});

test.describe("narrow touch screens", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("the entire row opens the article without shifting the title", async ({ page }) => {
    await page.goto("/");
    const link = page.getByRole("link", { name: /做设计要有动机/ });
    const title = link.locator("span");
    await page.evaluate(() => document.fonts.ready);
    const before = await title.boundingBox();
    await expect(link).toHaveCSS("width", "342px");
    await link.tap({ position: { x: 320, y: 20 } });
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toHaveText("做设计要有动机");
    expect(await heading.boundingBox()).toMatchObject({ x: before!.x, y: before!.y });
  });
});
