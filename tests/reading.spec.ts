import { expect, test, type Locator, type Page } from "@playwright/test";

const items = Array.from({ length: 15 }, (_, i) => ({
  key: "thoughts/2026/12/31/" + i + ".md",
  date: "2026-12-31 11:" + String(30 - i),
  html: "<p>窗边的树影 " + i + " <a href='/about'>作者</a></p>",
}));
const feed = "https://feed.example.test/thoughts*";
const nav = (page: Page, name: string) =>
  page.getByRole("navigation").getByRole("link", { name, exact: true });
function blur(target: Locator) {
  return target.evaluate((node) => {
    for (let el: Element | null = node; el; el = el.parentElement) {
      const filter = getComputedStyle(el).filter;
      if (filter !== "none") return filter;
    }
    return "none";
  });
}

const light = (page: Page) => page.getByRole("button", { name: "Toggle Sunlit atmosphere" });

test("the feed waits for the Chinese glyphs in a freshly fetched entry", async ({ page }) => {
  const item = { ...items[0], html: "<p>清晨 <strong>树影</strong></p>" };
  await page.route(feed, (r) => r.fulfill({ json: { items: [item] } }));
  await page.goto("/thoughts");
  const entry = page.locator(".thought");
  await expect(entry).toBeVisible();
  await expect(entry).toHaveCSS("font-family", /Noto Sans SC/);
  expect(
    await entry.evaluate(
      () =>
        document.fonts.check('400 15.5px "Noto Sans SC"', "清晨") &&
        document.fonts.check('600 15.5px "Noto Sans SC"', "树影"),
    ),
  ).toBe(true);
});

test("a late font cannot change a visible thought, including after a refresh", async ({ page }) => {
  let reads = 0;
  await page.route(feed, (r) => {
    reads++;
    return r.fulfill({ json: { items: [items[0]] } });
  });
  const { promise, resolve } = Promise.withResolvers<void>();
  await page.route("**/*.woff2", async (route) => {
    await promise;
    await route.continue();
  });
  const requested = page.waitForRequest(/noto-sans-sc-.*\.woff2/);
  await page.goto("/thoughts", { waitUntil: "domcontentloaded" });
  await requested;
  const entry = page.locator(".thought");
  try {
    await expect(entry).toBeVisible();
    await expect(entry).not.toHaveCSS("font-family", /Noto Sans SC/);
  } finally {
    resolve();
  }
  await page.evaluate(() => document.fonts.ready);
  await expect(entry).not.toHaveCSS("font-family", /Noto Sans SC/);
  const original = await entry.elementHandle();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect.poll(() => reads).toBe(2);
  await original.waitForElementState("hidden");
  await expect(entry).toBeVisible();
  await expect(entry).not.toHaveCSS("font-family", /Noto Sans SC/);
});

test("a reader can follow a shared link without changing preferences", async ({ page }) => {
  await page.route(feed, (r) => r.fulfill({ json: { items } }));
  await page.goto("/thoughts");
  await expect(page.getByRole("article")).toHaveCount(15);
  await expect(nav(page, "thoughts")).toBeHidden();
  await expect(light(page)).toBeHidden();
  await page.reload();
  await expect(page.getByRole("article")).toHaveCount(15);
  await expect(nav(page, "thoughts")).toBeHidden();
  await nav(page, "about").click();
  const water = page.getByRole("button", { name: "water it" });
  await water.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "dry it" })).toBeFocused();
  await nav(page, "thoughts").click();
  await light(page).click();
  await expect(nav(page, "thoughts")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("button", { name: "dry it" })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("article")).toHaveCount(15);
  await nav(page, "about").click();
  await page.getByRole("button", { name: "dry it" }).click();
  await page.goBack();
  await expect(page.getByRole("article")).toHaveCount(15);
  await expect(nav(page, "thoughts")).toBeHidden();
  await expect(light(page)).toBeHidden();
  await page.keyboard.press("b");
  await expect(page.getByRole("button", { name: "soften (B)" })).toBeVisible();
});

test("writing keeps flat article links, readable dates and a quiet reading surface", async ({
  page,
}) => {
  await page.goto("/");
  const links = page.getByRole("main").getByRole("link");
  await expect(links.first()).toContainText("Dec 31, 2026");
  await expect(links.first()).toHaveAttribute("href", "/design-needs-motivation");
  await links.first().click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("做设计要有动机");
  await expect(page.locator("main time")).toHaveCount(0);
  await expect(page.locator("pre")).toContainText("const rhythm");
  await page.getByRole("button", { name: "Toggle theme" }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveCSS("background-color", "rgb(14, 14, 13)");
  await expect(page.locator("article pre").first()).toHaveCSS(
    "background-color",
    "rgb(24, 23, 22)",
  );
  await nav(page, "writing").click();
  await expect(page.locator("html")).toHaveCSS("background-color", "rgb(14, 14, 13)");
});

test("Sunlit diffuses shadows and keeps the wind moving across pages", async ({ page }) => {
  await page.goto("/about");
  await page.getByRole("button", { name: "water it" }).click();
  const diffusion = await page
    .locator("#progressive-blur > div")
    .evaluateAll((layers) => layers.map((layer) => getComputedStyle(layer).backdropFilter));
  expect(diffusion).toEqual(["blur(6px)", "blur(12px)", "blur(48px)", "blur(96px)"]);
  const wind = await page.evaluateHandle(() =>
    document
      .getAnimations()
      .find((a) => a.effect?.getTiming().iterations === Infinity && a.playState === "running")!,
  );
  const before = await wind.evaluate((a) => Number(a.currentTime));
  await nav(page, "writing").click();
  await expect(page.getByText("Dec 31, 2026")).toBeVisible();
  expect(await wind.evaluate((a) => a.playState)).toBe("running");
  expect(await wind.evaluate((a) => Number(a.currentTime))).toBeGreaterThan(before);
});

test("focus clears text and images together, keyboard focus survives pointer exit", async ({
  page,
}) => {
  const image =
    '<img src="https://img.example.test/photo.webp" width="800" height="600" alt="落叶">';
  await page.route("https://img.example.test/*", (r) =>
    r.fulfill({
      contentType: "image/webp",
      body: Buffer.from("UklGRh4AAABXRUJQVlA4TBEAAAAvAkAAEAdQlZIVpPKBiOh/AAA=", "base64"),
    }),
  );
  await page.route(feed, (r) =>
    r.fulfill({
      json: {
        items: [
          items[0],
          {
            ...items[1],
            html: items[1].html + "<p>" + image + "<br>" + image + "<br>" + image + "</p>",
          },
        ],
      },
    }),
  );
  await page.goto("/thoughts");
  const row = page.getByRole("article").nth(1);
  const pictures = row.getByRole("img");
  await expect(pictures).toHaveCount(3);
  const box = await pictures.evaluateAll((images) => images.map((i) => i.getBoundingClientRect()));
  expect(box[1].x).toBeGreaterThan(box[0].x);
  expect(box[2].x).toBe(box[0].x);
  expect(box[2].y).toBeGreaterThan(box[0].y);
  const text = row.getByRole("link");
  await expect.poll(() => blur(text)).toBe("blur(1.2px)");
  expect(await blur(pictures.first())).toBe("blur(1.2px)");
  await row.getByRole("link").focus();
  await page.mouse.move(0, 0);
  await expect.poll(() => blur(text)).toBe("none");
  await expect.poll(() => blur(pictures.first())).toBe("none");
  await expect(row.locator("time")).toHaveCSS("opacity", "1");
  await page.keyboard.press("Control+b");
  await expect(page.getByText("clear all (B)")).toBeVisible();
  await page.keyboard.press("b");
  await expect(page.getByText("soften (B)")).toBeVisible();
});

test("foreground and history refresh new entries without moving the reader", async ({ page }) => {
  let current = items;
  let calls = 0;
  await page.route(feed, (r) => {
    calls++;
    return r.fulfill({ json: { items: current } });
  });
  await page.goto("/thoughts");
  const anchor = page.getByText("窗边的树影 6", { exact: false });
  await anchor.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await page.evaluate(() => document.fonts.ready);
  const y = () => anchor.evaluate((el) => el.getBoundingClientRect().top);
  const start = await y();
  current = [{ key: "new", date: "2026-12-31 15:30", html: "<p>下午的光</p>" }, ...items];
  expect(calls).toBe(1);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByText("下午的光")).toBeAttached();
  expect(Math.abs((await y()) - start)).toBeLessThan(2);
  await nav(page, "about").click();
  await expect(page.getByText("water it")).toBeVisible();
  await page.goBack();
  await expect(anchor).toBeAttached();
  await expect.poll(async () => Math.abs((await y()) - start)).toBeLessThan(2);
  expect(calls).toBe(3);
});

for (const input of ["touch", "reducedMotion"] as const) {
  test.describe(input, () => {
    test.use({
      viewport: { width: 390, height: 844 },
      hasTouch: input === "touch",
      reducedMotion: input === "reducedMotion" ? "reduce" : "no-preference",
    });
    test("quiet single-column reading stays sharp", async ({ page }) => {
      await page.route(feed, (r) => r.fulfill({ json: { items } }));
      await page.goto("/thoughts");
      await expect
        .poll(() => blur(page.getByRole("article").nth(1).getByRole("link")))
        .toBe("none");
      await expect(page.getByText("clear all (B)")).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
      expect((await page.getByRole("main").boundingBox())!.x).toBe(24);
    });
  });
}

test("a refresh keeps both halves of a viewport straddling a page boundary", async ({ page }) => {
  let first = items;
  const more = items.map((i) => ({
    ...i,
    key: "older-" + i.key,
    date: i.date.replace("11:", "10:"),
    html: "<p>更早 · " + i.key + "</p>",
  }));
  await page.route(feed, (route) => {
    const before = new URL(route.request().url()).searchParams.get("before");
    return route.fulfill({ json: before ? { items: more } : { items: first, next: "previous" } });
  });
  await page.goto("/thoughts");
  await page.getByText("更早的碎碎念").click();
  await expect(page.getByRole("article")).toHaveCount(30);
  await page.evaluate(() => document.fonts.ready);
  const anchor = page.getByText("窗边的树影 13");
  await anchor.evaluate((el) => el.scrollIntoView());
  const y = () => anchor.evaluate((el) => el.getBoundingClientRect().top);
  const top = await y();
  first = [{ ...items[0], html: "<p>已改</p>" }, ...items.slice(1)];
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByText("已改")).toBeAttached();
  await expect(page.getByText("更早 · " + items[0].key)).toBeInViewport();
  expect(Math.abs((await y()) - top)).toBeLessThan(2);
});

test("narrow articles keep task markers, headings, notes and overflow readable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/reading-sample");
  await page.evaluate(() => document.fonts.ready);
  const task = page.getByRole("checkbox").first();
  await expect(task).toBeChecked();
  await expect(
    page
      .getByRole("listitem")
      .filter({ has: page.getByRole("checkbox") })
      .first(),
  ).toHaveCSS("list-style-type", "none");
  const firstCell = page.getByRole("cell").first();
  expect(
    await firstCell.evaluate((el) => parseFloat(getComputedStyle(el).paddingInlineEnd)),
  ).toBeGreaterThan(0);
  await firstCell.evaluate((el) => {
    el.textContent = "a".repeat(190);
  });
  for (const block of [page.getByRole("table"), page.locator("pre").last()]) {
    expect(
      await block.evaluate((el) => {
        el.scrollLeft = 20;
        return el.scrollLeft > 0 && el.getBoundingClientRect().right <= innerWidth;
      }),
    ).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.locator("summary").click();
  await expect(page.locator("details p")).toBeVisible();
  await expect(page.locator("#footnote-label")).toHaveCSS("width", "1px");
  const ref = page.getByRole("button", { name: "注释 1" });
  await expect(ref).toHaveCSS("text-decoration-line", "none");
  await expect(page.locator("[data-footnotes]")).toBeHidden();
  await ref.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const before = await ref.boundingBox();
  const history = await page.evaluate(() => [location.href, window.history.length]);
  await ref.click();
  const note = page.getByRole("note");
  await expect(note).toBeInViewport({ ratio: 1 });
  await expect(note).toHaveText(
    "四秒是日夜切换时投影浓度变化的时间。单独点水滴打开或关掉整片光影只需 650 毫秒。",
  );
  await expect(note.locator("button, [data-footnote-backref]")).toHaveCount(0);
  await expect(note).toHaveCSS("border-top-width", "0px");
  expect(await ref.boundingBox()).toEqual(before);
  await ref.click();
  await expect(note).toBeHidden();
  await ref.press("Enter");
  await expect(note).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(note).toBeHidden();
  await expect(ref).toBeFocused();
  await expect(page.locator("details")).toHaveAttribute("open", "");
  expect(await ref.boundingBox()).toEqual(before);
  expect(await page.evaluate(() => [location.href, window.history.length])).toEqual(history);
});

test("a footnote near the bottom opens above its expanded touch target", async ({ browser }) => {
  const page = await browser.newPage({
    viewport: { width: 320, height: 568 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  try {
    await page.goto("/reading-sample");
    await page.evaluate(() => document.fonts.ready);
    const ref = page.getByRole("button", { name: "注释 1" });
    const note = page.getByRole("note");
    await ref.evaluate((el) => scrollBy(0, el.getBoundingClientRect().top - innerHeight + 28));
    const mark = (await ref.boundingBox())!;
    await page.touchscreen.tap(mark.x - 6, mark.y + 8);
    await expect(note).toBeInViewport({ ratio: 1 });
    const box = (await note.boundingBox())!;
    expect(box.y + box.height).toBeLessThan(mark.y);
    expect(await note.evaluate((el) => el.getAnimations().length)).toBe(0);
    await page.touchscreen.tap(10, 60);
    await expect(note).toBeHidden();
    expect(await ref.boundingBox()).toEqual(mark);
  } finally {
    await page.close();
  }
});

test("returning to an article keeps only one working footnote control", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: /窗边的四秒钟/ }).click();
  const trigger = page.getByRole("button", { name: "注释 1" });
  const note = page.getByRole("note");
  await trigger.click();
  await expect(note).toBeVisible();
  await nav(page, "writing").click();
  await expect(trigger).toHaveCount(0);
  await page.goBack();
  await expect(trigger).toBeVisible();
  await expect(page.locator("[data-footnotes]")).toBeHidden();
  await expect(note).toBeHidden();
  await trigger.click();
  await expect(note).toBeVisible();
  await page.mouse.click(10, 60);
  await expect(note).toBeHidden();
});

test("direct links and print still expose the source of a floating footnote", async ({ page }) => {
  await page.goto("/reading-sample#user-content-fn-timing");
  const source = page.locator("[data-footnotes] li");
  const ref = page.getByRole("button", { name: "注释 1" });
  await expect(ref).toBeAttached();
  await expect(source).toBeInViewport();
  await page.locator("[data-footnote-backref]").click();
  await expect(ref).toBeInViewport();
  await expect(source).toBeHidden();
  await ref.click();
  await expect(page.getByRole("note")).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(source).toBeVisible();
  await expect(
    page.locator(".footnote, [data-footnote-backref]").filter({ visible: true }),
  ).toHaveCount(0);
});

test.describe("plain Markdown endnotes", () => {
  test.use({ javaScriptEnabled: false });
  test("references and return links still work without scripting", async ({ page }) => {
    await page.goto("/reading-sample");
    const ref = page.locator("a[data-footnote-ref]");
    await ref.click();
    await expect(page.locator("[data-footnotes] li")).toBeInViewport();
    await page.locator("[data-footnote-backref]").click();
    await expect(ref).toBeInViewport();
  });
});

test("retry restores grouped entries and a slow portrait reserves its place on touch", async ({
  browser,
}) => {
  const page = await browser.newPage({ viewport: { width: 360, height: 780 }, hasTouch: true });
  let attempt = 0;
  const image =
    '<img src="https://img.example.test/tall.svg" width="800" height="1600" alt="清晨">';
  await page.route(feed, (r) =>
    ++attempt === 1
      ? r.fulfill({ status: 503 })
      : r.fulfill({
          json: {
            items: [
              { ...items[0], html: "<p>" + image + "</p>" },
              {
                ...items[1],
                date: "2026-12-30 20:00",
                html: "<p>" + image + image + image + "</p>",
              },
            ],
          },
        }),
  );
  const gate = Promise.withResolvers<void>();
  await page.route("https://img.example.test/tall.svg", async (r) => {
    await gate.promise;
    await r.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1600"><rect width="800" height="1600" fill="tan"/></svg>',
    });
  });
  try {
    await page.goto("/thoughts");
    await page.getByRole("button", { name: "重试" }).click();
    const articles = page.getByRole("article");
    await expect(articles).toHaveCount(2);
    await expect(page.getByRole("heading", { level: 2 })).toHaveCount(2);
    const photo = articles.first().getByRole("img");
    const photos = articles.last().getByRole("img");
    await page.evaluate(() => document.fonts.ready);
    const before = await articles.last().boundingBox();
    const dim = await photo.boundingBox();
    expect(dim!.height).toBeGreaterThan(0);
    expect(dim!.height).toBeLessThanOrEqual(348);
    expect(dim!.width).toBeLessThanOrEqual(312);
    expect(await blur(photo)).toBe("none");
    gate.resolve();
    await photo.evaluate((img) => (img as HTMLImageElement).decode());
    expect(Math.abs((await articles.last().boundingBox())!.y - before!.y)).toBeLessThan(1);
    const boxes = await photos.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()));
    expect(boxes[1].y).toBeGreaterThan(boxes[0].y);
    expect(boxes[2].x).toBe(boxes[0].x);
    await expect(page.getByRole("button", { name: "重试" })).toBeHidden();
    expect(attempt).toBe(2);
  } finally {
    gate.resolve();
    await page.close();
  }
});

test("Sunlit stops hidden wind and restores motion without replaying sunset", async ({ page }) => {
  const sky = page.locator("#sunlit-sky");
  const windTicks = () =>
    sky.locator("svg").evaluate(async (wind: SVGSVGElement) => {
      const time = wind.getCurrentTime();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return wind.getCurrentTime() > time;
    });

  await page.goto("/about");
  await expect.poll(windTicks).toBe(false);
  await page.getByRole("button", { name: "water it" }).click();
  await expect(sky).toHaveCSS("opacity", "1");
  await expect.poll(windTicks).toBe(true);
  await light(page).click();
  await expect(sky).toHaveCSS("opacity", "0");
  await expect.poll(windTicks).toBe(false);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await light(page).click();
  await page.getByRole("button", { name: "Toggle theme" }).click();
  await expect.poll(windTicks).toBe(false);
  const night = await sky.evaluate((el) => getComputedStyle(el).backgroundColor);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect.poll(windTicks).toBe(true);
  expect(await sky.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(night);
});
