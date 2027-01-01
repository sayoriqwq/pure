import { expect, test, type Page } from "@playwright/test";

async function lightRoom(page: Page) {
  await page.goto("/about");
  await page.getByRole("button", { name: "water it" }).click();
  const sky = page.locator("#sunlit-sky");
  await expect(sky).toHaveCSS("opacity", "1");
  return sky;
}

test.use({
  launchOptions: async ({ launchOptions }, use) => {
    await use({ ...launchOptions, ignoreDefaultArgs: ["--hide-scrollbars"] });
  },
});

test("the moving shadows and the steady scene share one right edge", async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("pure:preferences", JSON.stringify({ unlocked: true, sunlit: true })),
  );
  await page.goto("/reading-sample");
  const sky = page.locator("#sunlit-sky");
  const edges = () =>
    sky.evaluate((el) => {
      const room = el.querySelector(":scope > canvas") ?? el;
      return [
        room.getBoundingClientRect().right,
        el.querySelector("#dappled-light")!.getBoundingClientRect().right,
      ];
    });
  const right = await page.evaluate(() => document.documentElement.clientWidth);
  const toggle = page.getByRole("button", { name: "Toggle Sunlit atmosphere" });
  expect(await edges()).toEqual([right, right]);
  for (const opacity of ["0", "1"]) {
    await toggle.click();
    expect(await edges()).toEqual([right, right]);
    await expect(sky).toHaveCSS("opacity", opacity);
    expect(await edges()).toEqual([right, right]);
  }
});

test("sunset keeps the approved light, projection and ink together across the 120 ms crossing", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("pure:preferences", JSON.stringify({ unlocked: true, sunlit: true })),
  );
  await page.goto("/design-needs-motivation");
  const result = await page.evaluate(() => {
    const get = (selector: string) => document.querySelector<HTMLElement>(selector)!;
    const style = (selector: string) => getComputedStyle(get(selector));
    get("[data-action=dark]").click();
    const sky = get("#sunlit-sky");
    const phase = sky.getAnimations().find((a) => a instanceof CSSAnimation)!;
    const tilt = get(".blinds-perspective")
      .getAnimations()
      .find((a) => a instanceof CSSTransition && a.transitionProperty === "transform")!;
    const ink = document.documentElement.getAnimations()[0];
    const tracks = [...sky.getAnimations({ subtree: true }), ink].filter(
      (a) => a.effect?.getTiming().iterations === 1,
    );
    const samples = [570, 615, 630, 645, 690].map((ms) => {
      for (const a of tracks) {
        a.pause();
        a.currentTime = ms;
      }
      return {
        sky: style("#sunlit-sky").backgroundColor,
        gap: style(".shutters").rowGap,
        pose: tilt.effect!.getComputedTiming().progress,
        color: style("body").color,
        link: style("article a").color,
        navigation: style("nav a").color,
        title: style("article h1").color,
      };
    });
    return { duration: [phase, tilt, ink].map((a) => a.effect!.getTiming().duration), samples };
  });
  expect(result.duration).toEqual([1400, 1400, 1400]);
  const middle = result.samples[2];
  expect(middle.sky).toBe("rgb(231, 152, 75)");
  expect(middle.gap).toBe("37.6px");
  expect(middle.pose).toBeCloseTo(0.83407, 4);
  expect(new Set(result.samples.map((s) => s.color)).size).toBe(5);
  for (const sample of result.samples) {
    expect(sample.link).toBe(sample.color);
    expect(sample.navigation).toBe(sample.title);
  }
});

test("code paper follows the sky while the ink stays opaque", async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("pure:preferences", JSON.stringify({ unlocked: true, sunlit: true })),
  );
  await page.goto("/design-needs-motivation");
  const block = page.locator("article pre").first();
  await block.scrollIntoViewIfNeeded();
  for (const pivot of [630, 320]) {
    const frames = await block.evaluate(async (pre, pivot) => {
      const root = document.documentElement;
      const sample = () => ({
        paper: getComputedStyle(pre).backgroundColor,
        ink: getComputedStyle(document.body).color,
        text: getComputedStyle(pre.querySelector("span[style]")!).color,
        opacity: getComputedStyle(document.querySelector("main")!).opacity,
        shadow: getComputedStyle(pre).textShadow,
        x: pre.getBoundingClientRect().x,
        y: scrollY,
      });
      document.querySelector<HTMLButtonElement>("[data-action=dark]")!.click();
      const animation = root.getAnimations().find((a) => a.effect instanceof KeyframeEffect)!;
      const frames = [0, pivot - 90, pivot, pivot + 90].map((ms) => {
        animation.currentTime = ms;
        return sample();
      });
      const sky = document.getElementById("sunlit-sky")!;
      for (const a of [animation, ...sky.getAnimations()]) a.finish();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return [...frames, sample()];
    }, pivot);
    const [start, before, middle, after, end] = frames;
    expect(before.ink).toBe(start.ink);
    expect(before.paper).not.toBe(start.paper);
    expect(after.paper).not.toBe(end.paper);
    expect(middle.text).not.toBe(before.text);
    expect(middle.text).not.toBe(after.text);
    expect(middle.shadow).not.toBe("none");
    expect(end.shadow).toBe("none");
    for (const frame of frames) {
      expect(frame.opacity).toBe("1");
      expect([frame.x, frame.y]).toEqual([start.x, start.y]);
    }
  }
});

test("closing the window follows the actual fade without holding the twilight shadow", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("pure:preferences", JSON.stringify({ unlocked: true, sunlit: true })),
  );
  await page.goto("/design-needs-motivation");
  const states = await page
    .locator("article pre")
    .first()
    .evaluate((pre) => {
      const sky = document.getElementById("sunlit-sky")!;
      const root = document.documentElement;
      const click = (action: string) =>
        document.querySelector<HTMLButtonElement>("[data-action=" + action + "]")!.click();
      const read = () => {
        const ctx = document.createElement("canvas").getContext("2d")!;
        ctx.fillStyle = getComputedStyle(pre).backgroundColor;
        ctx.fillRect(0, 0, 1, 1);
        return {
          alpha: ctx.getImageData(0, 0, 1, 1).data[3],
          opacity: Number(getComputedStyle(sky).opacity),
          shadow: getComputedStyle(pre).textShadow,
        };
      };
      click("dark");
      for (const a of [...root.getAnimations(), ...sky.getAnimations()]) a.currentTime = 630;
      const before = read();
      click("sunlit");
      const start = read();
      const fade = sky.getAnimations().find((a) => a instanceof CSSTransition)!;
      const frames = [0.25, 0.5, 0.75].map((fraction) => {
        for (const a of [fade, ...root.getAnimations()]) {
          a.currentTime = Number(fade.effect!.getTiming().duration) * fraction;
        }
        return read();
      });
      return { before, start, frames };
    });
  expect(states.start).toEqual(states.before);
  expect(states.start.shadow).not.toBe("none");
  // The amber paper has 47% alpha minus 8% reflected light at the midpoint.
  // Quantize only the final result, since canvas returns 8-bit coverage.
  const amber = 0.39;
  expect(states.start.alpha).toBe(Math.round(255 * amber));
  for (const frame of states.frames) {
    expect(frame.shadow).toBe("none");
    // The room is translucent at twilight. The plain code surface is opaque.
    expect(frame.alpha).toBe(Math.round(255 * (1 - (1 - amber) * frame.opacity)));
  }
});

test("both theme changes start with the current reflections and ink", async ({ page }) => {
  const sky = await lightRoom(page);
  for (let i = 0; i < 2; i++) {
    const { before, start, end } = await sky.evaluate(async (el) => {
      // During interpolation the browser can serialize the same color as OKLab
      // instead of OKLCH. Compare the actual RGBA sample at the click.
      const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      const ink = () => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = getComputedStyle(document.body).color;
        ctx.fillRect(0, 0, 1, 1);
        return Array.from(ctx.getImageData(0, 0, 1, 1).data).join(",");
      };
      const palette = () => [
        ...Array.from(
          el.querySelectorAll("#glow, #glow-bounce"),
          (glow) => getComputedStyle(glow).backgroundImage,
        ),
        ink(),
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
