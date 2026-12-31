/**
 * The home page, as a visitor meets it.
 *
 * - Given either language and any width from a small phone up, every section fits: the page never
 *   scrolls sideways, and the two listings stand side by side.
 * - Given styles that arrive late, so that the first layout is a sliver, the page still comes out
 *   whole and nothing throws.
 * - Given the RSI Loop picture, a mark goes round only while the picture is in view, and never
 *   under reduced motion.
 * - Given the Harness OS demo, it makes a game by itself; the visitor can take it over, play, and
 *   send the next sentence, which changes the running game and keeps its score.
 * - Given a link from elsewhere to a section that has moved, it lands on the place that now says
 *   the same thing.
 * - Given the cost claim, its link leads to the measured figures.
 */
import { expect, test } from "@playwright/test";

const speak = (page, lang) =>
  page.addInitScript((value) => localStorage.setItem("penguin-site.lang", value), lang);
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

for (const [lang, width] of [
  ["zh", 360],
  ["en", 360],
  ["en", 1024],
  ["zh", 1440],
]) {
  test(`every section fits (${lang}, ${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await speak(page, lang);
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("PenguinHarness");
    // The sections after the hero load with it a moment later; the last one stands for them all.
    await expect(page.locator("#install")).toBeAttached();
    for (const heading of await page.locator("main section h2:visible").all()) {
      await heading.scrollIntoViewIfNeeded();
      expect(await fits(page)).toBe(true);
    }
    const [left, right] = await Promise.all(
      ["www.producthunt.com", "watcha.cn"].map((host) =>
        page.locator(`a[href="https://${host}/products/penguinharness"]`).boundingBox(),
      ),
    );
    expect(left.x + left.width).toBeLessThanOrEqual(right.x);
    expect(Math.abs(left.y - right.y)).toBeLessThan(1);
    expect(right.x + right.width).toBeLessThanOrEqual(width);
  });
}

for (const width of [390, 1440]) {
  test(`comes out whole when its styles arrive late (${width}px)`, async ({ page }) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.route(/\.css(\?|$)/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2_000));
      await route.continue();
    });
    // Until its styles settle a section can measure next to nothing. Hold it there: the browser's
    // own order of loading decides too much of when that happens.
    await page.addInitScript(() => {
      const sliver = document.createElement("style");
      sliver.id = "sliver";
      sliver.textContent = "main section * { max-width: 40px !important; padding: 0 !important }";
      new MutationObserver((_, observer) => {
        if (!document.head) return;
        observer.disconnect();
        document.head.append(sliver);
      }).observe(document, { childList: true, subtree: true });
    });
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.locator("#install")).toBeAttached();
    await page.evaluate(() => document.getElementById("sliver").remove());
    await expect(page.locator("main section h2:visible")).toHaveCount(6);
    await expect(page.locator("#rsi-loop ol li")).toHaveCount(4);
    for (const tab of await page.locator("#cases").getByRole("tab").all()) {
      await tab.click();
      await expect(page.locator("#cases").getByRole("tabpanel")).toBeVisible();
    }
    expect(await fits(page)).toBe(true);
    expect(errors).toEqual([]);
  });
}

test("listing badges share the hero entrance and reserve their bounds through slow and failed artwork", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => localStorage.setItem("penguin-site.lang", "en"));
  let releaseHunt;
  let releaseWatcha;
  const hunt = new Promise((resolve) => {
    releaseHunt = resolve;
  });
  const watcha = new Promise((resolve) => {
    releaseWatcha = resolve;
  });
  await page.route("https://api.producthunt.com/widgets/**", async (route) => {
    await hunt;
    await route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="250" height="54"><rect width="250" height="54" fill="white"/></svg>',
    });
  });
  await page.route("https://watcha.cn/api/**", async (route) => {
    await watcha;
    await route.abort();
  });
  try {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const product = page.getByRole("link", { name: "PenguinHarness on Product Hunt" });
    const other = page.getByRole("link", { name: "PenguinHarness Watcha badge" });
    const row = product.locator("..");
    await expect(row).toContainText("Watcha");
    await expect(row).toHaveCSS("animation-name", "rise-in");
    await expect(product.locator("img")).toHaveAttribute("alt", "");
    await expect(product.locator("img")).toBeHidden();
    await expect(other.locator("img")).toBeHidden();
    await expect(product.getByText("Product Hunt")).toBeVisible();
    await expect(other.getByText("Watcha")).toBeVisible();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(row).toHaveCSS("animation-name", "none");
    const initial = await row.boundingBox();
    releaseHunt();
    await expect(product.locator("img")).toBeVisible();
    releaseWatcha();
    await expect.poll(() => other.locator("img").evaluate((img) => img.complete)).toBe(true);
    await expect(other.locator("img")).toBeHidden();
    await expect(other.getByText("Watcha")).toBeVisible();
    expect(await row.boundingBox()).toEqual(initial);
    await other.focus();
    await other.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
  } finally {
    releaseHunt();
    releaseWatcha();
  }
});

test("the loop's mark goes round only while it is in view, and rests under reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const mark = page.locator("#rsi-loop .loop-mark");
  const reached = page.locator('#rsi-loop [data-reached="true"]');
  await expect(page.locator("#rsi-loop")).toBeAttached();
  await expect(mark).toHaveCount(0);
  await page.locator("#rsi-loop").scrollIntoViewIfNeeded();
  await expect(mark).toHaveCount(1);
  await expect(reached).toHaveCount(1);
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await expect(mark).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator("#rsi-loop").scrollIntoViewIfNeeded();
  await expect(page.locator("#rsi-loop ol li")).toHaveCount(4);
  await expect(mark).toHaveCount(0);
  await expect(reached).toHaveCount(0);
});

const version = (demo) => demo.locator(".os-version");
const score = async (demo) => Number(await demo.locator(".os-window-bar strong").textContent());

test("the visitor plays the game a sentence made, and the next one changes it in place", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await speak(page, "en");
  await page.goto("/");
  const demo = page.getByRole("group", { name: /Catch the Fish/ });
  const fish = demo.getByRole("button", { name: /fish/ });
  const before = await score(demo);
  await fish.press("Enter");
  await expect.poll(() => score(demo)).toBeGreaterThan(before);
  const [played, running] = [await score(demo), await version(demo).textContent()];
  await demo.getByRole("button", { name: "Send" }).click();
  await expect(version(demo)).not.toHaveText(running);
  expect(await score(demo)).toBe(played);
  await fish.click();
  await expect.poll(() => score(demo)).toBeGreaterThan(played);
});

test("the demo makes the game by itself and lets go at the visitor's first catch", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await speak(page, "en");
  await page.goto("/");
  const demo = page.getByRole("group", { name: /Catch the Fish/ });
  await demo.scrollIntoViewIfNeeded();
  await expect.poll(() => demo.locator(".os-window-bar").count()).toBe(1);
  await expect.poll(() => score(demo)).toBeGreaterThan(0);
  await expect(demo.locator(".ice-pointer")).toHaveCount(1);
  await demo.locator(".ice-board button").first().click();
  await expect(demo.locator(".ice-pointer")).toHaveCount(0);
});

/** Anchors other pages, posts and docs have linked to, and what now stands there. */
for (const [anchor, landing] of [
  ["self-evolution", "#rsi-loop"],
  ["rsi", "#rsi-loop"],
  ["harness-os", "#harness-os"],
  ["cases", "#cases"],
  ["benchmark", "#open"],
  ["scenarios", "#scenarios"],
  ["quickstart", "#install"],
  ["quickstart-install", "#install"],
]) {
  test(`a link to #${anchor} still lands`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/#${anchor}`);
    const place = page.locator(landing);
    await expect
      .poll(async () => {
        const box = await place.boundingBox();
        return box !== null && box.y >= 0 && box.y < 300;
      })
      .toBe(true);
  });
}

test("a link to the community lands at the footer that holds its links", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#community");
  await expect(page.getByRole("link", { name: "Discord" })).toBeInViewport();
});

test("the command-line install is one link from the hero", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await speak(page, "en");
  await page.goto("/");
  await page.getByRole("link", { name: "Command-line install" }).click();
  await expect(page.locator("#cli")).toBeInViewport();
  await expect(page.locator("#cli").getByText(/^curl .*install\.sh/)).toBeVisible();
});

for (const lang of ["zh", "en"]) {
  test(`the cost claim links to the figures it states (${lang})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await speak(page, lang);
    await page.goto("/");
    const claim = page.locator("#open li").last();
    const figures = (await claim.textContent()).match(/\$[\d.]+/g).map((cost) => cost.slice(1));
    expect(figures.length).toBeGreaterThan(1);
    await claim.getByRole("link").click();
    const table = page.locator("article table, main table").first();
    await expect(table).toBeInViewport();
    for (const figure of figures) await expect(table).toContainText(figure.replace(/\.$/, ""));
  });
}
