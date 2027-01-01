import { test, expect } from "@playwright/test";

test("the article keeps its six heading levels on entry and reload", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: /窗边的四秒钟/ }).click();
  const headings = page.locator("article > :is(h1,h2,h3,h4,h5,h6)");
  const scale = () =>
    headings.evaluateAll((nodes) =>
      Object.fromEntries(
        nodes.map((node) => {
          const style = getComputedStyle(node);
          return [node.tagName, [style.fontSize, style.lineHeight, style.fontWeight]];
        }),
      ),
    );
  const expected = {
    H1: ["24px", "32px", "400"],
    H2: ["18px", "28px", "600"],
    H3: ["16px", "24px", "600"],
    H4: ["15px", "24px", "600"],
    H5: ["15px", "24px", "600"],
    H6: ["14px", "24px", "600"],
  };
  await expect.poll(scale).toEqual(expected);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect.poll(scale).toEqual(expected);
  await expect(page.locator("article > h3 + h4")).toHaveCSS("margin-top", "12px");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("a spoiler can be previewed, pinned, and closed in place alongside a native disclosure", async ({
  page,
}) => {
  await page.goto("/reading-sample");
  const ink = page.locator("button.spoiler");
  await expect(ink).toHaveAccessibleName("显示遮挡的文字");
  await expect(ink).toHaveCSS("background-color", "rgb(25, 25, 25)");
  await expect(ink).toHaveCSS("color", "rgba(0, 0, 0, 0)");
  await ink.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const before = await ink.boundingBox();
  await ink.hover();
  await expect(ink).toHaveAttribute("aria-expanded", "true");
  await page.mouse.move(12, 12);
  await expect(ink).toHaveAttribute("aria-expanded", "false");
  await ink.click();
  await page.mouse.move(12, 12);
  await expect(ink).toHaveAccessibleName(/靠窗的那面墙/);
  expect(await ink.boundingBox()).toEqual(before);
  await ink.press("Escape");
  await expect(ink).toHaveAttribute("aria-expanded", "false");
  await ink.press("Space");
  await expect(ink).toHaveAttribute("aria-expanded", "true");
  await ink.press("Enter");
  await expect(ink).toHaveAttribute("aria-expanded", "false");
  const disclosure = page.locator("details");
  const label = disclosure.locator("summary");
  await expect(label).toHaveText("一句补记");
  await expect(label).toHaveCSS("list-style-type", "none");
  await label.press("Enter");
  await expect(disclosure.locator("p")).toBeVisible();
  await label.click();
  await expect(disclosure.locator("p")).toBeHidden();
});

test("the viewer is on demand, anchors zoom to the pointer, and gives focus back", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (/photo-viewer.*\.js/.test(r.url())) requests.push(r.url());
  });
  await page.goto("/");
  await page.getByRole("link", { name: /窗边的四秒钟/ }).click();
  const link = page.locator("a[data-photo]").first();
  await link.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await link.locator("img").evaluate((e) => (e as HTMLImageElement).decode());
  const scroll = await page.evaluate(() => scrollY);
  expect(requests).toEqual([]);
  await link.click();
  const dialog = page.getByRole("dialog", { name: "图片预览" });
  const image = dialog.locator("img");
  await expect(image).toBeVisible();
  expect(requests).toHaveLength(1);
  const box = async () => (await image.boundingBox())!;
  await expect.poll(async () => Math.round((await box()).width)).toBe(1296);
  await image.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const base = await box();
  const x = base.x + base.width * 0.4;
  const y = base.y + base.height * 0.4;
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, -10);
  await expect.poll(async () => (await box()).width).toBeGreaterThan(base.width);
  const zoom = await box();
  expect(zoom.width / base.width).toBeLessThan(1.05);
  expect(zoom.x + zoom.width * 0.4).toBeCloseTo(x, 0);
  await page.mouse.wheel(0, 10);
  await expect.poll(async () => (await box()).width).toBeCloseTo(base.width, 0);
  const pinch = (deltaY: number) =>
    image.dispatchEvent("wheel", { clientX: x, clientY: y, ctrlKey: true, deltaY });
  await pinch(-10);
  await expect.poll(async () => (await box()).width / base.width).toBeCloseTo(1.09, 2);
  await pinch(10);
  await expect.poll(async () => (await box()).width).toBeCloseTo(base.width, 0);
  await page.mouse.dblclick(x, y);
  await expect.poll(async () => (await box()).width).toBeCloseTo(2 * base.width, 0);
  const enlarged = await box();
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 30, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await box()).x - enlarged.x).toBeCloseTo(60, 0);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(link).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(scroll);
  await link.press("Enter");
  await expect(image).toBeVisible();
  expect(await image.evaluate((el) => el.getAnimations().length)).toBe(0);
  await page.goBack();
  await expect(page.locator("dialog.photo-viewer")).toHaveCount(0);
  await page.goForward();
  await link.click();
  await expect(image).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("touch readers can reveal a phrase, pinch and pan a photo without moving the article", async ({
  browser,
}) => {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: "reduce",
  });
  try {
    await page.goto("/reading-sample");
    const ink = page.locator("button.spoiler");
    await ink.tap();
    await expect(ink).toHaveAttribute("aria-expanded", "true");
    await ink.tap();
    await expect(ink).toHaveAttribute("aria-expanded", "false");
    const link = page.locator("a[data-photo]").first();
    await link.locator("img").evaluate((el) => (el as HTMLImageElement).decode());
    await link.tap();
    const photo = page.locator("dialog.photo-viewer img");
    await expect(photo).toBeVisible();
    const box = async () => (await photo.boundingBox())!;
    const rect = await box();
    expect(rect.width).toBeCloseTo(351, 0);
    expect(rect.x + rect.width / 2).toBeCloseTo(195, 0);
    expect(await photo.evaluate((el) => el.getAnimations().length)).toBe(0);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", xs: number[]) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: xs.map((x, id) => ({ x, y: 422, id })),
      });
    await touch("touchStart", [140, 250]);
    await touch("touchMove", [100, 290]);
    await expect.poll(async () => (await box()).width / rect.width).toBeCloseTo(190 / 110, 1);
    const zoom = await box();
    await touch("touchMove", [150, 340]);
    await touch("touchEnd", []);
    await expect.poll(async () => (await box()).x - zoom.x).toBeCloseTo(50, 0);
    await page.getByRole("button", { name: "关闭预览" }).tap();
    await expect(photo).toHaveCount(0);
    await page.locator('a[data-photo="portrait"]').tap();
    await expect(photo).toBeVisible();
    await page.touchscreen.tap(8, 20);
    await expect(photo).toHaveCount(0);
  } finally {
    await page.close();
  }
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("the image links, text and summary still work", async ({ page }) => {
    await page.goto("/reading-sample");
    const spoiler = page.locator(".spoiler");
    await expect(spoiler).toHaveText("靠窗的那面墙");
    await expect(spoiler).not.toHaveCSS("color", "rgba(0, 0, 0, 0)");
    await page.locator("summary").click();
    await expect(page.locator("details p")).toBeVisible();
    const link = page.locator("a[data-photo]").first();
    expect(await link.getAttribute("href")).toBe(await link.locator("img").getAttribute("src"));
    await link.click();
    await expect(page).toHaveURL(/\/_astro\/day\..*\.webp/);
  });
});
