/**
 * The home page, as a visitor meets it.
 *
 * - Given either language and any width from a small phone up, every section fits: the page never
 *   scrolls sideways, and the two listings stand side by side.
 * - Given styles that arrive late, so that the first layout is a sliver, the page still comes out
 *   whole and nothing throws.
 * - Given a first screen, the figures stand under the buttons and the product begins below them.
 * - Given any visit, the loading picture makes way for the page, even where the code never comes, and
 *   the four figures then count from 1 to their values; under reduced motion they stand there.
 * - Given listing sites that are slow or out of reach, the two badges look like themselves from the
 *   start, in both themes, and the real ones take their place without moving anything.
 * - Given the visitor's theme, the app is shown in the same one.
 * - Given the RSI Loop, it plays by itself while it is in view: after a
 *   round the Agent has the next version. A pointer on a platform, or a tap on its name, holds it
 *   there. Under reduced motion it is one finished picture.
 * - Given the Harness OS demo, each sentence that is sent brings the next version of the game.
 * - Given the button under the game or under a use case, it copies a prompt that names that app and
 *   whose address the site answers.
 * - Given the raffle among the use cases, its film plays to the end, names whoever has won, and closes.
 * - Given the racing game, it holds the arrow keys and Space only while somebody drives.
 * - Given a link from elsewhere to a section that has moved, it lands on the place that now says
 *   the same thing.
 * - Given the comparison of costs, its link leads to the same measured figures in full.
 * - Given a link to one way to install, that way is open when it lands.
 * - Given the questions, the first answer stands open, and any other opens under its question.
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
    await expect(page.locator("#community")).toBeAttached();
    for (const heading of await page.locator("main section h2:visible").all()) {
      await heading.scrollIntoViewIfNeeded();
      expect(await fits(page)).toBe(true);
    }
    const listings = (host) => page.locator(`a[href="https://${host}/products/penguinharness"]`);
    for (const place of (await listings("watcha.cn").all()).keys()) {
      const [left, right] = await Promise.all(
        ["www.producthunt.com", "watcha.cn"].map((host) => listings(host).nth(place).boundingBox()),
      );
      expect(left.x + left.width).toBeLessThanOrEqual(right.x);
      expect(Math.abs(left.y - right.y)).toBeLessThan(1);
      expect(right.x + right.width).toBeLessThanOrEqual(width);
    }
  });
}

for (const width of [1024, 1100, 1280]) {
  test(`with a wide font the chat apps and models keep to their places (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await speak(page, "en");
    await page.goto("/");
    const figure = page.getByRole("group", { name: /^Diagram: a message/ });
    await expect(figure).toBeAttached();
    // As wide as the widest fonts a system falls back to, whichever this machine has.
    await page.addStyleTag({ content: "main * { letter-spacing: 0.08em !important }" });
    const [left, right] = await Promise.all(
      [0, 1].map((i) => figure.getByRole("heading").nth(i).boundingBox()),
    );
    expect(left.x + left.width).toBeLessThanOrEqual(right.x);
    const cut = await figure.evaluate((el) => {
      const edge = el.getBoundingClientRect().right + 0.5;
      const range = document.createRange();
      const words = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const over = [];
      while (words.nextNode()) {
        range.selectNodeContents(words.currentNode);
        if (range.getBoundingClientRect().right > edge) over.push(words.currentNode.data);
      }
      return over;
    });
    expect(cut).toEqual([]);
    const [tabs, app] = await Promise.all([
      figure.getByRole("tab").last().boundingBox(),
      figure.locator(".film").boundingBox(),
    ]);
    expect(tabs.x + tabs.width).toBeLessThanOrEqual(app.x);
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
    await expect(page.locator("#community")).toBeAttached();
    await page.evaluate(() => document.getElementById("sliver").remove());
    for (const section of await page.locator("main section").all())
      await expect(section.locator("h1, h2").filter({ visible: true })).toHaveCount(1);
    await expect(page.locator("#rsi-loop h3")).toHaveCount(3);
    await expect(page.locator("#cases").getByRole("tab")).toHaveCount(5);
    expect(await fits(page)).toBe(true);
    expect(errors).toEqual([]);
  });
}

/** How many of a picture's points are clearly coloured: neither white, grey nor black. */
const coloured = async (page, box) => {
  const picture = (await box.screenshot({ animations: "disabled" })).toString("base64");
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    const points = context.getImageData(0, 0, image.width, image.height).data;
    let count = 0;
    for (let i = 0; i < points.length; i += 4) {
      const [red, green, blue] = points.subarray(i, i + 3);
      if (Math.max(red, green, blue) - Math.min(red, green, blue) > 40) count++;
    }
    return count;
  }, picture);
};
const LISTINGS = [
  "https://api.producthunt.com/**",
  "https://*.watcha.cn/**",
  "https://watcha.cn/**",
];

for (const colorScheme of ["light", "dark"]) {
  test(`the listing badges look like themselves where their sites are out of reach (${colorScheme})`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await speak(page, "en");
    for (const site of LISTINGS) await page.route(site, (route) => route.abort());
    await page.goto("/");
    const hunt = page.getByRole("link", { name: "PenguinHarness on Product Hunt" }).first();
    const watcha = page.getByRole("link", { name: "PenguinHarness Watcha badge" }).first();
    for (const badge of [hunt, watcha]) {
      await expect(badge.locator("img").filter({ visible: true })).toHaveCount(1);
      expect(await coloured(page, badge)).toBeGreaterThan(50);
    }
    await watcha.focus();
    await watcha.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
  });
}

test("a slow listing badge neither holds up the page nor moves it when it comes", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await speak(page, "en");
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  for (const site of LISTINGS)
    await page.route(site, async (route) => {
      await held;
      await route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="250" height="54"><rect width="250" height="54" fill="rgb(20,160,90)"/></svg>',
      });
    });
  try {
    await page.goto("/", { waitUntil: "commit" });
    await expect(page.locator("#community")).toBeAttached();
    const row = page.locator(".opening-badges");
    const shown = row.locator("img").filter({ visible: true });
    await expect(shown).toHaveCount(2);
    const before = await row.boundingBox();
    const few = await coloured(page, row);
    release();
    // Each real picture takes the place of the one that stood in for it.
    await expect.poll(() => coloured(page, row)).toBeGreaterThan(few * 3);
    await expect(shown).toHaveCount(2);
    expect(await row.boundingBox()).toEqual(before);
  } finally {
    release();
  }
});

test("the listing badges are asked for before the page's code has come", async ({ page }) => {
  await page.route(/\.js(\?|$)/, () => {});
  for (const site of LISTINGS) await page.route(site, (route) => route.abort());
  const asked = ["api.producthunt.com", "watcha.cn"].map((host) =>
    page.waitForRequest((request) => new URL(request.url()).host === host, { timeout: 15_000 }),
  );
  await page.goto("/", { waitUntil: "commit" });
  await Promise.all(asked);
});

test("the listings show the same coloured pictures in both themes", async ({ page }) => {
  await speak(page, "en");
  // As their sites do: in colour for a light ground, without any for a dark one.
  for (const site of ["https://api.producthunt.com/widgets/**", "https://watcha.cn/api/**"])
    await page.route(site, (route) => {
      const fill = /dark=true|theme=dark/.test(route.request().url()) ? "#333" : "rgb(20,160,90)";
      return route.fulfill({
        contentType: "image/svg+xml",
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="250" height="54"><rect width="250" height="54" fill="${fill}"/></svg>`,
      });
    });
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.goto("/");
    for (const name of ["PenguinHarness on Product Hunt", "PenguinHarness Watcha badge"]) {
      const pictures = page.getByRole("link", { name }).first().locator("img");
      await expect(pictures).toHaveCount(1);
      const badge = pictures.filter({ visible: true });
      await expect(badge).toBeVisible();
      const picture = (await badge.screenshot()).toString("base64");
      const painted = await page.evaluate(async (data) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0);
        return [...context.getImageData(image.width / 2, image.height / 2, 1, 1).data.slice(0, 3)];
      }, picture);
      expect(painted, `${name}, ${colorScheme}`).toEqual([20, 160, 90]);
    }
  }
});

for (const [width, height, most, gap] of [
  [1440, 900, 0.6, 48],
  [1024, 768, 0.64, 48],
  // On a phone the listings have a row between the buttons and the figures.
  [390, 844, 0.78, 90],
]) {
  test(`the product shows in the first screen (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await speak(page, "zh");
    await page.goto("/");
    const figures = await page.locator("dl").first().boundingBox();
    const install = await page.getByRole("link", { name: "命令行安装" }).boundingBox();
    expect(figures.y).toBeGreaterThan(install.y + install.height);
    expect(figures.y - install.y - install.height).toBeLessThan(gap);
    // Where it stands once it has come in.
    const app = page.locator(".app-film").first();
    await expect.poll(async () => (await app.boundingBox()).y / height).toBeLessThanOrEqual(most);
  });
}

for (const [width, film] of [
  [1440, "1200 / 750"],
  [390, "390 / 844"],
]) {
  test(`the app in the first screen is a film of its own layout (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    const app = page.locator(".app-film").first();
    await expect(app).toHaveAttribute("data-playing", "true");
    expect(await app.evaluate((window) => window.style.aspectRatio)).toBe(film);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(app.locator("video")).toHaveCount(0);
    await expect(app.locator("img")).toBeVisible();
  });
}

/** What the four figures read, and whether the loading picture is there, whenever it changes. */
const watchFigures = (page) =>
  page.addInitScript(() => {
    window.seen = [];
    const look = () => {
      const read = [...document.querySelectorAll("main dl:first-of-type dd [data-count]")].map(
        (figure) => figure.textContent,
      );
      const covered = !!document.querySelector("#boot:not([data-leaving])");
      if (read.length && read.join() !== window.seen.at(-1)?.read.join())
        window.seen.push({ read, covered });
      requestAnimationFrame(look);
    };
    look();
  });
const number = (reading) => Number(reading.replace(/[,+]/g, ""));
/** Every figure shows the value that is read aloud. */
const settled = (page) =>
  page.waitForFunction(() => {
    const shown = [...document.querySelectorAll("main dl:first-of-type dd [data-count]")];
    return (
      shown.length === 4 && shown.every((f) => f.textContent === f.previousSibling.textContent)
    );
  });

test("the four figures count from 1 on every visit", async ({ page }) => {
  await watchFigures(page);
  for (const visit of [() => page.goto("/"), () => page.reload()]) {
    await visit();
    await settled(page);
    const seen = await page.evaluate(() => window.seen);
    expect(seen[0].read.map(number)).toEqual([1, 1, 1, 1]);
    expect(seen.slice(1).every(({ covered }) => !covered)).toBe(true);
    expect(seen.length).toBeGreaterThan(20);
    expect(Math.min(...seen.at(-1).read.map(number))).toBeGreaterThan(1);
  }
  const counted = await page.evaluate(() => window.seen.at(-1).read);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await settled(page);
  expect(await page.evaluate(() => window.seen.map(({ read }) => read))).toEqual([counted]);
});

test("the loading picture goes by itself when the code never comes", async ({ page }) => {
  await page.route(/\.(js|tsx?)(\?|$)/, (route) => route.abort());
  await page.goto("/");
  const picture = page.locator("#boot");
  await expect(picture).toBeVisible();
  await picture.evaluate((element) =>
    element.getAnimations().forEach((animation) => (animation.currentTime = 15_500)),
  );
  await expect(picture).toBeHidden();
});

test("the app is shown in the visitor's theme", async ({ page }) => {
  await speak(page, "en");
  const picture = page.locator(".app-film img").first();
  for (const [colorScheme, file] of [
    ["dark", /opening-en(-[\w-]{8})?\.webp/],
    ["light", /opening-en-light(-[\w-]{8})?\.webp/],
  ]) {
    await page.emulateMedia({ colorScheme });
    await page.goto("/");
    await expect(picture).toHaveAttribute("src", file);
    await expect(picture).toHaveAttribute("data-still", "ready");
  }
});

/** The racing game of the Harness OS section. */
const race = (page) => page.getByRole("group", { name: "Night racer" });

test("on the Chinese page the apps in the pictures are in English", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await speak(page, "zh");
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/自部署平台/);
  await expect(page.locator(".app-film img").first()).toHaveAttribute("src", /opening-en/);
  const chat = page.locator("#adapters").getByRole("tabpanel");
  // The game is there once its section is near the screen.
  await page.locator("#harness-os").scrollIntoViewIfNeeded();
  for (const app of [chat, race(page)]) {
    await expect(app).toHaveText(/[a-z]{3}/i);
    await expect(app).not.toHaveText(/\p{Script=Han}/u);
  }
  await expect(race(page).getByRole("button", { name: "Take the wheel" })).toBeVisible();
  const cases = page.locator("#cases");
  const tabs = cases.getByRole("tab");
  for (const tab of await tabs.all()) {
    await tab.click();
    const app = cases.locator(".case-window");
    await expect(app).toHaveText(/[a-z]{3}/i);
    await expect(app).not.toHaveText(/\p{Script=Han}/u);
  }
});

const loopIn = async (page) => {
  const loop = page.locator("#rsi-loop");
  await expect(page.locator("#community")).toBeAttached();
  await loop.evaluate((el) => {
    const top = el.getBoundingClientRect().top + scrollY - 57;
    scrollTo({ top, behavior: "instant" });
  });
  return {
    loop,
    picture: loop.getByRole("img"),
    station: (name) => loop.getByRole("button", { name }),
    /** What is drawn right now. */
    drawn: () => loop.getByRole("img").evaluate((canvas) => canvas.toDataURL()),
  };
};
const atWork = (station) => expect(station).toHaveAttribute("aria-current", "step");

for (const [width, height] of [
  [1440, 900],
  [390, 844],
]) {
  test(`the loop plays by itself and comes round with the next version (${width}px)`, async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await speak(page, "en");
    await page.goto("/");
    const { loop, station, drawn } = await loopIn(page);
    expect((await loop.boundingBox()).height).toBeLessThanOrEqual(height);
    await expect(loop.getByText("v1", { exact: true })).toBeVisible();
    for (const name of ["Review Traces", "Evolve", "Explore"])
      await expect(station(name)).toHaveAttribute("aria-current", "step", { timeout: 30_000 });
    await expect(loop.getByText("v2", { exact: true })).toBeVisible();
    // Out of sight it stands still, and it goes on from there.
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    await expect(loop).not.toBeInViewport();
    await page.waitForTimeout(300);
    const before = await drawn();
    await page.waitForTimeout(500);
    expect(await drawn()).toBe(before);
    await loopIn(page);
    await expect.poll(drawn).not.toBe(before);
  });
}

test("a pointer on a platform holds the loop there until it leaves", async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await speak(page, "en");
  await page.goto("/");
  const { station } = await loopIn(page);
  const review = station("Review Traces");
  // The platform is the one above its name.
  const name = await review.boundingBox();
  const over = [name.x + name.width / 2, name.y - 110];
  await page.mouse.move(over[0] - 5, over[1]);
  await page.mouse.move(...over);
  await expect(review).toHaveAttribute("aria-pressed", "true");
  await atWork(review);
  // Longer than the loop stays there by itself.
  await page.waitForTimeout(6_000);
  await atWork(review);
  await page.mouse.move(over[0], 20);
  await expect(review).toHaveAttribute("aria-pressed", "false");
  await expect(station("Evolve")).toHaveAttribute("aria-current", "step", { timeout: 20_000 });
});

test("the name of a station holds the loop there, and lets it go", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await speak(page, "en");
  await page.goto("/");
  const { loop, station, drawn } = await loopIn(page);
  await expect(loop.getByText("v2", { exact: true })).toBeVisible();
  const finished = await drawn();
  await page.waitForTimeout(500);
  expect(await drawn()).toBe(finished);
  await station("Review Traces").click();
  await atWork(station("Review Traces"));
  await expect(loop.getByText("v1", { exact: true })).toBeVisible();
  await station("Review Traces").click();
  await atWork(station("Evolve"));
  expect(await drawn()).toBe(finished);
});

for (const lang of ["zh", "en"]) {
  test(`on a narrow phone every word of the loop has its place (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await speak(page, lang);
    await page.goto("/");
    const { loop } = await loopIn(page);
    await page.evaluate(() => document.fonts.ready);
    const words = await loop.locator("h3, p:visible").all();
    expect(words).toHaveLength(6);
    const frame = await loop.boundingBox();
    const boxes = await Promise.all(words.map((word) => word.boundingBox()));
    for (const [i, box] of boxes.entries()) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(360);
      expect(box.y + box.height).toBeLessThanOrEqual(frame.y + frame.height);
      if (i > 0) expect(box.y).toBeGreaterThanOrEqual(boxes[i - 1].y + boxes[i - 1].height - 1);
    }
  });
}

test("a page printed from the top has every picture finished", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await speak(page, "en");
  await page.goto("/");
  await expect(page.locator("#community")).toBeAttached();
  await page.emulateMedia({ media: "print" });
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

for (const width of [390, 768, 1024]) {
  test(`in the purchase form the button stands clear of the approvers (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await speak(page, "en");
    await page.goto("/");
    const cases = page.locator("#cases");
    await cases.getByRole("tab", { name: "Business workflows through web automation" }).click();
    // So much that Finance has to approve it as well.
    await cases.getByRole("textbox", { name: "Amount (USD)" }).fill("9000");
    const form = cases.locator(".approval-form");
    const last = await form.getByText("Finance", { exact: true }).boundingBox();
    const button = await form.getByRole("button", { name: "Submit request" }).boundingBox();
    expect(last.x + last.width <= button.x || last.y + last.height <= button.y).toBe(true);
  });
}

test("a case is chosen by pointer or key, and its workbench can be used", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await speak(page, "en");
  await page.goto("/");
  const cases = page.locator("#cases");
  const tab = (name) => cases.getByRole("tab", { name });
  const height = () => cases.evaluate((element) => element.offsetHeight);
  await tab("Automated testing for enterprise code").click();
  const before = await height();
  await cases.getByRole("button", { name: "Undo this change and rerun the last round" }).click();
  // It mended names with a comma and names with quotation marks.
  await expect(cases.getByText("10 of 12 pass")).toBeVisible();

  await tab("Automated testing for enterprise code").focus();
  await page.keyboard.press("End");
  const last = tab("Business workflows through web automation");
  await expect(last).toBeFocused();
  await expect(last).toHaveAttribute("aria-selected", "true");
  await cases.getByRole("button", { name: "Confirm and submit" }).click();
  await expect(cases.getByText("Request submitted").first()).toBeVisible();

  await page.keyboard.press("Home");
  await tab("Automated enterprise knowledge bases").click();
  await cases.getByRole("textbox", { name: "Ask the handbook" }).fill("Can I work from home?");
  await page.keyboard.press("Enter");
  await expect(cases.getByRole("heading", { name: "Hours and remote work" })).toBeVisible();
  expect(await height()).toBe(before);
  expect(await fits(page)).toBe(true);
});

test("the winners' film plays to its end, names whoever has won, and closes", async ({ page }) => {
  await page.clock.install();
  await speak(page, "zh");
  await page.goto("/");
  const raffle = page.locator("#cases .case-raffle");
  await page.locator("#cases").getByRole("tab").first().click();
  const winner = (await raffle.locator(".raffle-disc li").textContent()).trim();
  await raffle.getByRole("button", { name: "Winners’ film" }).click();
  // It plays while most of it can be seen.
  await page.locator("#cases").getByRole("tabpanel").scrollIntoViewIfNeeded();
  const film = raffle.getByRole("dialog");
  await expect(film.getByRole("img")).toHaveAccessibleName(new RegExp(`Grand prize.*${winner}`));
  const played = () =>
    film.locator("i").evaluate((bar) => Number(getComputedStyle(bar).scale.split(" ")[0]));
  await expect(async () => {
    await page.clock.runFor(4_000);
    expect(await played()).toBe(1);
  }).toPass({ timeout: 60_000 });
  await page.keyboard.press("Escape");
  await expect(film).toBeHidden();
});

test("the winners' film waits behind a closed curtain until somebody has won", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await speak(page, "en");
  await page.goto("/");
  await page.locator("#cases").getByRole("tab").first().click();
  const raffle = page.locator("#cases .case-raffle");
  const film = raffle.getByRole("button", { name: "Winners’ film" });
  await expect(film).toBeEnabled();
  await raffle.getByRole("button", { name: "Guest list" }).click();
  await raffle.getByRole("button", { name: "Start over" }).click();
  await expect(film).toBeDisabled();
  // Red cloth, and not an empty box.
  await expect
    .poll(() =>
      film.locator("canvas").evaluate((canvas) => {
        const { width, height } = canvas;
        const at = Math.round(width * 0.4);
        const [red, green] = canvas.getContext("2d").getImageData(at, height * 0.4, 1, 1).data;
        return red - green;
      }),
    )
    .toBeGreaterThan(30);
});

test("the cases go on by themselves until the visitor takes hold", async ({ page }) => {
  await page.clock.install();
  await speak(page, "en");
  await page.goto("/");
  const cases = page.locator("#cases");
  const chosen = cases.getByRole("tab", { selected: true });
  await cases.getByRole("tabpanel").scrollIntoViewIfNeeded();
  await expect(chosen).toHaveText("Rapid mini-app development");
  await expect(async () => {
    await page.clock.runFor(4_000);
    await expect(chosen).toHaveText("Automated testing for enterprise code", { timeout: 200 });
  }).toPass();
  await cases.getByRole("tab").nth(1).click();
  await page.clock.runFor(60_000);
  await expect(chosen).toHaveText("Automated testing for enterprise code");
});

test("every app is handed over as a prompt whose address the site answers", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await speak(page, "en");
  await page.goto("/");
  const handedOver = async (section) => {
    await page.evaluate(() => navigator.clipboard.writeText(""));
    await section.getByRole("button", { name: "Recreate this app" }).click();
    await expect(section.getByText("Copied. Paste it into a PenguinHarness chat.")).toBeVisible();
    const prompt = await page.evaluate(() => navigator.clipboard.readText());
    const [address] = prompt.match(/https?:\S+/);
    const readme = await page.request.get(address);
    // Text of any kind: how exactly it is named is the server's.
    expect(readme.headers()["content-type"]).toMatch(/^text\/(markdown|plain)/);
    expect(await readme.text()).toContain("## Build it");
    const folder = await page.request.get(address.replace("README.md", ""));
    expect(folder.headers()["content-type"]).toContain("text/html");
    expect(await folder.text()).toContain("## Build it");
    return address;
  };
  const addresses = [await handedOver(page.locator("section:has(#harness-os)"))];
  const cases = page.locator("section:has(#cases)");
  for (const tab of await cases.getByRole("tab").all()) {
    await tab.click();
    addresses.push(await handedOver(cases));
  }
  expect(new Set(addresses).size).toBe(6);
});

test("the prompt stands there to be copied by hand where the clipboard is refused", async ({
  page,
}) => {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error("refused"));
    document.execCommand = () => false;
  });
  await speak(page, "en");
  await page.goto("/");
  const section = page.locator("section:has(#harness-os)");
  await section.getByRole("button", { name: "Recreate this app" }).click();
  await expect(section.locator("textarea")).toHaveValue(/recreate\/night-racer\/README\.md/);
});

/** Anchors other pages, posts and docs have linked to, and what now stands there. */
for (const [anchor, landing] of [
  ["self-evolution", "#rsi-loop"],
  ["rsi", "#rsi-loop"],
  ["harness-os", "#harness-os"],
  ["cases", "#cases"],
  ["benchmark", "#benchmark"],
  ["compare", "#benchmark"],
  ["scenarios", "#scenarios"],
  ["quickstart", "#quickstart"],
  ["install", "#quickstart"],
  ["community", "#community"],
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

for (const [anchor, tab, shown] of [
  ["quickstart-desktop", "Desktop app", /Download the installer/],
  ["quickstart-install", "Command line", /^curl .*install\.sh/],
  ["quickstart-cli", "Terminal", /^penguin run/],
]) {
  test(`a link to #${anchor} opens that way to install`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await speak(page, "en");
    await page.goto(`/#${anchor}`);
    const install = page.locator("#quickstart");
    await expect(install.getByRole("tab", { name: tab, exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(install.getByText(shown).first()).toBeVisible();
  });
}

test("the command-line install is one link from the hero", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await speak(page, "en");
  await page.goto("/");
  await page.getByRole("link", { name: "Command-line install" }).click();
  await expect(page.locator("#cli")).toBeInViewport();
  await expect(page.locator("#cli").getByText(/^curl .*install\.sh/)).toBeVisible();
});

for (const lang of ["zh", "en"]) {
  test(`the comparison's costs are those of the full results it links to (${lang})`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await speak(page, lang);
    await page.goto("/");
    const results = page.locator("#benchmark");
    const costs = (await results.textContent()).match(/\$\d+\.\d\d/g).map((cost) => cost.slice(1));
    expect(costs).toHaveLength(6);
    const full = lang === "zh" ? "完整测试结果" : "Full results";
    await results.getByRole("link", { name: full }).click();
    const article = page.locator("article").first();
    await expect(article.locator("table").first()).toBeInViewport();
    for (const cost of costs) await expect(article).toContainText(cost);
  });
}

for (const width of [360, 768, 900]) {
  test(`every place the data is kept is written inside its panel (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await speak(page, "en");
    await page.goto("/");
    const figure = page.getByRole("group", { name: "Where your data is kept" });
    const panel = figure.locator("dl");
    await expect(panel).toBeAttached();
    const { x, width: wide } = await panel.boundingBox();
    for (const place of await panel.getByRole("definition").locator("code").all()) {
      const box = await place.boundingBox();
      expect(box.x + box.width).toBeLessThanOrEqual(x + wide + 0.5);
    }
  });
}

test("the comparison links the network report its data claims rest on", async ({ page }) => {
  await speak(page, "en");
  await page.goto("/");
  await expect(
    page.locator("#benchmark").getByRole("link", { name: "Network report" }),
  ).toHaveAttribute("href", /\/docs\/network-report\/$/);
});

test("the first question is answered, and any other opens and closes", async ({ page }) => {
  await speak(page, "en");
  await page.goto("/#faq");
  const questions = page.locator("#faq details");
  await expect(questions.first().locator("p")).toBeVisible();
  const cost = questions.filter({ hasText: "What does it cost?" });
  await expect(cost.locator("p")).toBeHidden();
  await cost.locator("summary").click();
  await expect(cost.locator("p")).toBeVisible();
  await expect(cost.getByRole("link")).toHaveAttribute("href", /\/docs\/usage\/$/);
  await cost.locator("summary").press("Enter");
  await expect(cost.locator("p")).toBeHidden();
});
