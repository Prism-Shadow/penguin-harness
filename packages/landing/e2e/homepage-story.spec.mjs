/**
 * The home page, as a visitor meets it.
 *
 * - Given either language and any width from a small phone up, every section fits: the page never
 *   scrolls sideways, and the two listings stand side by side.
 * - Given styles that arrive late, so that the first layout is a sliver, the page still comes out
 *   whole and nothing throws.
 * - Given a first screen, the figures stand right under the buttons and the product shows below.
 * - Given the RSI Loop on a large screen, its picture stays while the scroll takes the job round,
 *   forward and back; on a phone it plays by itself; under reduced motion it is finished and the
 *   page scrolls past it like any other.
 * - Given the Harness OS demo, each sentence that is sent brings the next version of the game.
 * - Given the racing game, it holds the arrow keys and Space only while somebody drives.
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
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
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
    await expect(page.locator("#rsi-loop ol li")).toHaveCount(5);
    for (const tab of await page.locator("#cases").getByRole("tab").all()) {
      await tab.click();
      await expect(page.locator("#cases").getByRole("tabpanel")).toBeVisible();
    }
    expect(await fits(page)).toBe(true);
    expect(errors).toEqual([]);
  });
}

test("listing badges reserve their bounds through slow and failed artwork", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await speak(page, "en");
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
    await row.scrollIntoViewIfNeeded();
    await expect(product.locator("img")).toHaveAttribute("alt", "");
    await expect(product.locator("img")).toBeHidden();
    await expect(other.locator("img")).toBeHidden();
    await expect(product.getByText("Product Hunt")).toBeVisible();
    await expect(other.getByText("Watcha")).toBeVisible();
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

for (const [width, height, most] of [
  [1440, 900, 0.58],
  [1024, 768, 0.64],
  [390, 844, 0.7],
]) {
  test(`the product shows in the first screen (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await speak(page, "zh");
    await page.goto("/");
    const app = await page.locator(".hero-stage .pw").boundingBox();
    const figures = await page.locator("dl").first().boundingBox();
    const install = await page.getByRole("link", { name: "命令行安装" }).boundingBox();
    expect(figures.y).toBeGreaterThan(install.y + install.height);
    expect(figures.y - install.y - install.height).toBeLessThan(48);
    expect(app.y / height).toBeLessThanOrEqual(most);
  });
}

/** How far the job in the RSI Loop has come, as the picture shows it. */
const job = (page) =>
  page.evaluate(() => {
    const count = (selector) => document.querySelectorAll(`#rsi-loop ${selector}`).length;
    return {
      ticks: count('.score-mark[data-state="good"]'),
      crosses: count('.score-mark[data-state="bad"]'),
      upgraded: count('.case-version[data-new="true"]') === 1,
    };
  });
const NOTHING = { ticks: 0, crosses: 0, upgraded: false };
const SCORED = { ticks: 2, crosses: 2, upgraded: false };
/** The racing game of the Harness OS section. */
const race = (page) => page.getByRole("group", { name: "Night racer" });
const DONE = { ticks: 4, crosses: 0, upgraded: true };

test("the loop's picture stays while the scroll takes the job round, and back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.locator("#install")).toBeAttached();
  const panel = page.locator("#rsi-loop .loop-panel");
  const through = async (share) => {
    await page.evaluate((share) => {
      const track = document.querySelector(".loop-scroll").getBoundingClientRect();
      const top = track.top + scrollY - 57 + share * (track.height - innerHeight + 57);
      scrollTo({ top, behavior: "instant" });
    }, share);
  };
  await through(0);
  await expect.poll(() => job(page)).toEqual(NOTHING);
  const { y } = await panel.boundingBox();
  await through(0.4);
  await expect.poll(() => job(page)).toEqual(SCORED);
  expect((await panel.boundingBox()).y).toBeCloseTo(y, 0);
  await through(1);
  await expect.poll(() => job(page)).toEqual(DONE);
  expect((await panel.boundingBox()).y).toBeCloseTo(y, 0);
  await through(0.4);
  await expect.poll(() => job(page)).toEqual(SCORED);
});

test("on a phone the loop plays by itself, with nothing standing on its marks", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await speak(page, "zh");
  await page.goto("/");
  await expect(page.locator("#install")).toBeAttached();
  await page.locator("#rsi-loop .cards").evaluate((cards) => {
    scrollTo({ top: cards.getBoundingClientRect().top + scrollY - 80, behavior: "instant" });
  });
  await expect.poll(() => job(page)).toEqual(SCORED);
  await expect(page.getByRole("button", { name: "回到顶部" })).toBeHidden();
  await expect.poll(() => job(page), { timeout: 15_000 }).toEqual(DONE);
});

test("under reduced motion the loop is finished and the page scrolls past it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect.poll(() => job(page)).toEqual(DONE);
  const [track, stage] = await Promise.all(
    [".loop-scroll", ".loop-stage"].map((part) => page.locator(part).boundingBox()),
  );
  expect(track.height).toBeCloseTo(stage.height, 0);
});

test("a page printed from the top has every picture finished", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await speak(page, "en");
  await page.goto("/");
  await expect(page.locator("#install")).toBeAttached();
  await page.emulateMedia({ media: "print" });
  await expect.poll(() => job(page)).toEqual(DONE);
  await expect(race(page).getByText("v4")).toBeVisible();
});

const send = (page) => page.locator("#harness-os").getByRole("button", { name: /^Send: / });

test("the next sentence changes the game in place", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await speak(page, "en");
  await page.goto("/");
  await page.locator("#harness-os .os").scrollIntoViewIfNeeded();
  // The films are not in Git: a checkout without them shows the finished game and nothing to send.
  const finished = race(page).getByText("v4");
  await expect(send(page).or(finished)).toBeVisible();
  test.skip(await finished.isVisible(), "built without the films");
  for (const version of ["v2", "v3", "v4"]) {
    await send(page).click();
    await expect(race(page).getByText(version)).toBeVisible();
  }
  await expect(send(page)).toHaveCount(0);
});

test("the wheel takes the keys, and Escape gives them back to the page", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await speak(page, "en");
  await page.goto("/");
  await page.locator("#harness-os .os").scrollIntoViewIfNeeded();
  const take = race(page).getByRole("button", { name: "Take the wheel" });
  await take.click();
  await expect(race(page)).toBeFocused();
  const from = await page.evaluate(() => scrollY);
  for (const key of ["ArrowUp", "Space", "ArrowLeft"]) await page.keyboard.press(key);
  expect(await page.evaluate(() => scrollY)).toBe(from);
  await page.keyboard.press("Escape");
  await expect(race(page)).toHaveAttribute("data-yours", "false");
  await page.keyboard.press("Space");
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(from);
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
