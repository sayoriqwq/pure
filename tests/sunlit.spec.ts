import { expect, test, type Page } from "@playwright/test";

async function lightRoom(page: Page) {
  await page.goto("/about");
  await page.getByRole("button", { name: "water it" }).click();
  const sky = page.locator("#sunlit-sky");
  await expect(sky).toHaveCSS("opacity", "1");
  return sky;
}

test("both theme changes start with the current reflections and ink", async ({ page }) => {
  const sky = await lightRoom(page);
  for (let i = 0; i < 2; i++) {
    const { before, start, end } = await sky.evaluate(async (el) => {
      const palette = () => [
        ...Array.from(
          el.querySelectorAll("#glow, #glow-bounce"),
          (glow) => getComputedStyle(glow).backgroundImage,
        ),
        getComputedStyle(document.body).color,
      ];
      const before = palette();
      document.querySelector<HTMLButtonElement>("button[data-action=dark]")!.click();
      const start = palette();
      await Promise.all(el.getAnimations().map((animation) => animation.finished));
      return { before, start, end: palette() };
    });
    expect(start).toEqual(before);
    for (const [index, color] of before.entries()) expect(end[index]).not.toBe(color);
  }
});

test("two theme clicks before the next frame leave the room unchanged", async ({ page }) => {
  const sky = await lightRoom(page);
  const { before, after } = await sky.evaluate((el) => {
    const button = document.querySelector<HTMLButtonElement>("button[data-action=dark]")!;
    const before = getComputedStyle(el).backgroundColor;
    button.click();
    button.click();
    return { before, after: getComputedStyle(el).backgroundColor };
  });
  expect(after).toBe(before);
  await expect(page.locator("html")).not.toHaveClass(/dark|sunlit-animate/);
});

for (const action of ["sunlit", "dark"]) {
  test(
    "interrupting sunset with " + action + " keeps the current sky and blinds",
    async ({ page }) => {
      const sky = await lightRoom(page);
      const { day, before, after } = await sky.evaluate((el, action) => {
        const click = (name: string) =>
          document.querySelector<HTMLButtonElement>("button[data-action=" + name + "]")!.click();
        const pose = () => [
          getComputedStyle(el).backgroundColor,
          getComputedStyle(el.querySelector(".blinds-perspective")!).transform,
        ];
        const day = pose();
        click("dark");
        for (const animation of el.getAnimations({ subtree: true })) {
          if (animation.effect?.getTiming().iterations === 1) animation.currentTime = 330;
        }
        const before = pose();
        click(action);
        return { day, before, after: pose() };
      }, action);
      expect(before[0]).not.toEqual(day[0]);
      expect(after).toEqual(before);
      if (action === "sunlit") {
        await expect(sky).toHaveCSS("opacity", "0");
        const running = () =>
          sky.evaluate((el) =>
            el.getAnimations({ subtree: true }).some((a) => a.playState === "running"),
          );
        await expect.poll(running, { timeout: 500 }).toBe(false);
        await page.getByRole("button", { name: "Toggle Sunlit atmosphere" }).click();
        await expect(sky).toHaveCSS("opacity", "1");
        await expect(sky).not.toHaveCSS("background-color", day[0]);
      } else {
        await expect(sky).toHaveCSS("background-color", day[0]);
      }
      await expect(page.locator("html")).not.toHaveClass(/sunlit-animate/);
    },
  );
}

test("late leaves fade into the visible window", async ({ page }) => {
  const image = Promise.withResolvers<void>();
  await page.route("**/leaves*.png", async (route) => {
    await image.promise;
    await route.continue();
  });
  await page.addInitScript(() => {
    localStorage.setItem("pure:preferences", JSON.stringify({ unlocked: true, sunlit: true }));
  });
  const request = page.waitForRequest("**/leaves*.png");
  await page.goto("/about", { waitUntil: "domcontentloaded" });
  await request;
  const leaves = page.locator("#leaves");
  const initial = await leaves.evaluate((el) => getComputedStyle(el).opacity);
  image.resolve();
  expect(initial).toBe("0");
  await page.waitForFunction(
    () => {
      const opacity = Number(getComputedStyle(document.getElementById("leaves")!).opacity);
      return opacity > 0 && opacity < 1 && !document.querySelector("#sunlit-sky > canvas");
    },
    undefined,
    { timeout: 3000 },
  );
  await expect(leaves).toHaveCSS("opacity", "1");
});
