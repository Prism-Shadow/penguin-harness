/**
 * A direct Settings link opens before the chat finishes mounting. The composer must not take
 * the keyboard from the page. A chat opened by itself starts in the composer, and narrowing the
 * same window puts the launcher out of the way until the user pulls it back out.
 */
import { test, expect } from "@playwright/test";

const chat = "/app.html?route=/chat/s-hooks-index&mode=light&lang=en";

for (const width of [390, 1440]) {
  test(`Settings keeps the keyboard when the conversation loads at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`${chat}&open=settings`);
    // A phone opens the list of categories, a desktop window the first category's page.
    const settings = page.locator("[data-settings-page]");
    await expect(settings).toBeVisible();
    await expect(settings).toHaveAttribute(
      "data-settings-page",
      width < 768 ? "index" : "appearance",
    );
    // The conversation stays mounted behind the page, its composer hidden and without the caret.
    // Appearance shows a message box too, in its preview.
    const composer = page.locator('[data-slot="composer"] textarea');
    await expect(composer).toBeAttached();
    await expect(composer).toBeHidden();
    await expect(composer).not.toBeFocused();
    // Nothing holds the keyboard, so Tab starts at the top of the page.
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();
    await expect(composer).toBeVisible();
  });
}

test("a narrow Settings deep link names its page, on the page and in the list", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // The key that opens the page at its top: `account` goes to the password, `users` to the users.
  await page.goto(`${chat}&open=settings.profile`);
  const title = page.getByRole("heading", { level: 1, name: "Account & users" });
  // The whole name, not only a part of it: nothing past its box or the window's edges.
  const expectWhole = (item) =>
    expect
      .poll(() =>
        item.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return rect.left >= 0 && rect.right <= innerWidth && el.scrollWidth <= el.clientWidth + 1;
        }),
      )
      .toBe(true);
  await expect(title).toBeInViewport();
  await expectWhole(title);
  // The list of categories is the sidebar's sheet on a phone, its column on a desktop window.
  const list = page.getByRole("navigation", { name: "Settings categories" });
  const selected = list.locator('[aria-current="page"]');
  await page.getByRole("button", { name: /Toggle sidebar|^Chats/ }).click();
  await expect(selected).toHaveText("Account & users");
  await expect(selected).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(selected).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 320, height: 844 });
  await expect(title).toBeInViewport();
  await expectWhole(title);
});

test("the users' old address goes to their card on the account's page", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${chat}&open=settings.users`);
  await expect(page.locator('[data-settings-page="account"]')).toBeVisible();
  await expect(page.locator('[data-settings-anchor="users"]')).toBeInViewport();
});

test("narrowing a conversation tucks the launcher and still lets the user reopen it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(chat);
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toBeFocused();
  const ball = page.getByTestId("dock-launcher-ball");
  await expect(ball).toBeInViewport();
  await page.setViewportSize({ width: 390, height: 844 });
  const handle = page.locator('[data-slot="floating-ball-handle"]');
  await expect(handle).toBeVisible();
  await expect(ball).not.toBeInViewport();
  await handle.click();
  await expect(ball).toBeInViewport();
  await expect(handle).toBeHidden();
});

test("opening Storage directly puts focus on Measure again when the page arrives", async ({
  page,
}) => {
  await page.goto(`${chat}&open=settings.storage`);
  const measure = page
    .locator('[data-settings-page="storage"]')
    .getByRole("button", { name: "Measure again" });
  await expect(measure).toBeFocused();
  await expect(measure).toBeInViewport({ ratio: 1 });
});

test("a phone opened on Storage shows it from its top, once it has measured", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${chat}&open=settings.storage`);
  const card = page.locator('[data-settings-anchor="storage"]');
  // The numbers and what can be freed are there.
  await expect(
    card
      .getByText(/^Frees up to/)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  await expect.poll(async () => (await card.boundingBox())?.y).toBeLessThan(200);
  const measure = card.getByRole("button", { name: "Measure again" });
  await expect(measure).toBeFocused();
  await expect(measure).toBeInViewport({ ratio: 1 });
});

test("Save explains an invalid goal budget and Escape preserves the previous budget", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app.html?route=/chat/new&mode=light&lang=en");
  await page.getByRole("button", { name: "More input options" }).click();
  await page.getByRole("menuitemcheckbox", { name: /Goal mode/ }).click();
  await page.getByRole("button", { name: "Budget unlimited" }).click();
  const budget = page.getByRole("textbox", { name: "Token budget" });
  await budget.fill("500k");
  await budget.press("Enter");
  const committed = page.getByRole("button", { name: "Budget 500k" });
  await committed.click();
  await budget.fill("invalid");
  await expect(budget).not.toHaveAttribute("aria-invalid", "true");
  await page.getByRole("button", { name: "Save budget" }).click();
  await expect(budget).toBeFocused();
  await expect(budget).toHaveAttribute("aria-invalid", "true");
  await expect(budget).toHaveAccessibleDescription(/budget|number|token/i);
  await page.getByPlaceholder(/Type a message/).click();
  await expect(budget).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(budget).toBeHidden();
  await expect(committed).toBeVisible();
});

test("the plugin page's machine filter shows the full selection on narrow phones", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app.html?route=/plugins&mode=light&lang=en");
  const machine = page.getByRole("combobox", { name: "Machine", exact: true });
  const values = machine.locator('[data-slot="select-value"]');
  await expect(machine).toBeVisible();
  await expect(values).toHaveText("All machines");
  const checkLabels = async () => {
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await expect
        .poll(
          () =>
            values.evaluateAll((items) =>
              items.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
            ),
          { message: `filter at ${width}px` },
        )
        .toEqual([]);
    }
  };
  await checkLabels();
  await machine.click();
  await page.getByRole("option", { name: "build-runner" }).click();
  await expect(values).toHaveText("build-runner");
  await checkLabels();
});

/**
 * A notice over the composer measures its buttons on one row, to decide whether they go under its
 * text. The transcript above must not move for that reading: at its end, the browser would clamp
 * it to the taller viewport and leave it short, as if the reader had scrolled up.
 */
test("a phone conversation with a notice over its composer stays at its end", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app.html?route=/chat/s-harness-rows&mode=light&lang=en");
  await expect(page.getByText("The conversation outgrew the model's context window")).toBeVisible();
  const stream = page.locator('[data-slot="message-scroller-viewport"]').first();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const gap = () => stream.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
  await expect.poll(gap).toBeLessThanOrEqual(1);
  // A font that arrives late has every notice measured again.
  await page.evaluate(async () => {
    document.fonts.dispatchEvent(new Event("loadingdone"));
    for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
  });
  expect(await gap()).toBeLessThanOrEqual(1);
});

test("phone chat follows a reflow until the reader scrolls up", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(chat);
  const stream = page.locator('[data-slot="message-scroller-viewport"]').first();
  const content = stream.locator('[data-slot="message-scroller-content"]').first();
  await expect(content.getByText("4 files", { exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const gap = () => stream.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
  await expect.poll(gap).toBeLessThanOrEqual(1);

  // A font can shrink a row above the viewport in the same frame a late
  // Markdown block grows below it. Native anchoring can look like a swipe up.
  await content.evaluate((el) => {
    const first = document.createElement("div");
    first.style.height = "28px";
    first.dataset.fixture = "header";
    el.prepend(first);
  });
  await expect.poll(gap).toBeLessThanOrEqual(1);
  await content.evaluate(async (el) => {
    await new Promise(requestAnimationFrame);
    el.querySelector('[data-fixture="header"]').style.height = "0px";
    const last = document.createElement("div");
    last.style.height = "228px";
    el.append(last);
  });
  await expect.poll(gap).toBeLessThanOrEqual(1);

  await stream.hover();
  await page.mouse.wheel(0, -300);
  await expect.poll(gap).toBeGreaterThan(200);
  await expect(stream).toHaveCSS("overflow-anchor", "auto");
  // Read away from the end, the empty composer folds to a low bar and gives the transcript its
  // room: the reflow below is measured once the viewport has stopped growing.
  await stream.evaluate(async (el) => {
    let height = -1;
    let still = 0;
    while (still < 12) {
      await new Promise(requestAnimationFrame);
      still = el.clientHeight === height ? still + 1 : 0;
      height = el.clientHeight;
    }
  });
  const before = await gap();
  await content.evaluate(async (el) => {
    el.querySelector('[data-fixture="header"]').style.height = "52px";
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
  await expect.poll(gap).toBeCloseTo(before, 0);

  await page.getByRole("button", { name: "Jump to latest" }).click();
  await expect.poll(gap).toBeLessThanOrEqual(1);
  await expect(stream).toHaveCSS("overflow-anchor", "none");
});

test("a taller chat viewport stays at the end when a late reply block lands", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(chat);
  const stream = page.locator('[data-slot="message-scroller-viewport"]').first();
  await expect(stream.getByText("4 files", { exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const gap = () => stream.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
  await expect.poll(gap).toBeLessThanOrEqual(1);
  await stream.evaluate((el) => {
    el.style.height = el.clientHeight - 53 + "px";
  });
  await expect.poll(gap).toBeLessThanOrEqual(1);
  const jump = await stream.evaluate((el) => {
    const before = el.scrollTop;
    el.style.height = "";
    // Force layout between the two changes without delivering a scroll event.
    const offset = before - el.scrollTop;
    el.firstElementChild.style.paddingBottom = "91px";
    return offset;
  });
  expect(jump).toBeCloseTo(53, 0);
  await expect.poll(gap).toBeLessThanOrEqual(1);
});

/** Opens the chat on a phone, with an empty block under its last message, and stands at the end. */
async function openAtEnd(page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(chat);
  const stream = page.locator('[data-slot="message-scroller-viewport"]').first();
  await expect(stream.getByText("4 files", { exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const gap = () => stream.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
  await expect.poll(gap).toBeLessThanOrEqual(1);
  await stream.evaluate((el) => {
    const block = document.createElement("div");
    block.style.height = "21px";
    el.firstElementChild.append(block);
  });
  await expect.poll(gap).toBeLessThanOrEqual(1);
  return { stream, gap };
}

test("phone chat tolerates a transient layout clamp before the reader interacts", async ({
  page,
}) => {
  const { stream, gap } = await openAtEnd(page);
  // The browser sees the shorter layout, but a scroll event only arrives
  // after more content has landed. The viewport's own height stays the same.
  const clamp = await stream.evaluate((el) => {
    const before = el.scrollTop;
    el.firstElementChild.lastElementChild.style.height = "0px";
    const offset = before - el.scrollTop;
    el.firstElementChild.lastElementChild.style.height = "91px";
    return offset;
  });
  expect(clamp).toBeCloseTo(21, 0);
  await expect.poll(gap).toBeLessThanOrEqual(1);
});

// A modifier key by itself is no act of the reader's: the view goes on following.
for (const [act, touch] of Object.entries({
  "a press": (page) => page.mouse.down(),
  "a turn of the wheel": (page) => page.mouse.wheel(0, -40),
  "an arrow key": (page) => page.keyboard.press("ArrowUp"),
})) {
  test(`phone chat stays where the reader is after ${act}, whatever comes in below`, async ({
    page,
  }) => {
    const { stream, gap } = await openAtEnd(page);
    await stream.hover();
    await stream.focus();
    await touch(page);
    if (act !== "a press") await expect.poll(gap).toBeCloseTo(40, 0);
    const before = await gap();
    await stream.evaluate(async (el) => {
      el.scrollTop -= 21;
      el.firstElementChild.lastElementChild.style.height = "91px";
      for (let frame = 0; frame < 20; frame++) await new Promise(requestAnimationFrame);
    });
    expect(await gap()).toBeCloseTo(before + 91, 0);
  });
}

/**
 * In the desktop window the page's top row carries the window's own controls: back and forward at
 * its start, minimize, maximize and close at its end on Windows and Linux. A page's title and its
 * actions keep clear of both, at every width and with the sidebar folded.
 */
for (const platform of ["win32", "linux", "darwin"]) {
  test(`the window's controls cover nothing of a page's header on ${platform}`, async ({
    page,
  }) => {
    const covered = () =>
      page.evaluate(() => {
        const box = (el) => el.getBoundingClientRect();
        const header = document.querySelector('main [data-slot="page-header"]');
        // The page's bar drags the window too: what stands on it is the page's own, no control.
        const controls = [
          ...document.querySelectorAll(
            '[data-slot="title-bar-controls"] button, [data-window-drag] button',
          ),
        ]
          .filter((el) => !header.contains(el))
          .map(box);
        if (!controls.some((b) => b.width > 0)) return ["no window control on the page"];
        const parts = [...header.querySelectorAll("button, a, input")].map((el) => [el, box(el)]);
        const text = document.createRange();
        text.selectNodeContents(header.querySelector('[data-slot="page-header-title"]'));
        parts.push([header.querySelector('[data-slot="page-header-title"]'), box(text)]);
        return parts
          .filter(([, a]) => a.width > 0 && a.height > 0)
          .filter(([, a]) =>
            controls.some(
              (b) =>
                b.width > 0 &&
                Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
                Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5,
            ),
          )
          .map(([el]) => el.getAttribute("aria-label") ?? el.textContent.trim());
      });
    for (const route of ["/plugins", "/agents", "/models", "/usage", "/session-tools/terminal"]) {
      await page.setViewportSize({ width: 1440, height: 844 });
      await page.goto(`/app.html?route=${route}&window=${platform}&mode=light&lang=en`);
      await expect(page.locator('main [data-slot="page-header-title"]').first()).toBeVisible();
      await expect.poll(covered, { message: `${route} at 1440px` }).toEqual([]);
      await page.setViewportSize({ width: 1000, height: 844 });
      await expect.poll(covered, { message: `${route} at 1000px` }).toEqual([]);
      await page.getByRole("button", { name: "Collapse sidebar" }).first().click();
      await expect(
        page.locator('[data-slot="app-shell"][data-sidebar="collapsed"]'),
      ).toBeAttached();
      await expect.poll(covered, { message: `${route}, sidebar folded` }).toEqual([]);
      await page.setViewportSize({ width: 390, height: 844 });
      await expect.poll(covered, { message: `${route} at 390px` }).toEqual([]);
      // Under the phone's own bar a page starts at its column's edge.
      const header = page.locator('main [data-slot="page-header"]').first();
      await expect(header).toHaveCSS("padding-inline-start", "0px");
    }
  });
}

/** A page's query for a two-colour wallpaper, drawn in the browser. */
async function wallpaperQuery(page) {
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 20;
    const g = canvas.getContext("2d");
    const fade = g.createLinearGradient(0, 0, 32, 20);
    fade.addColorStop(0, "#c05020");
    fade.addColorStop(1, "#2050c0");
    g.fillStyle = fade;
    g.fillRect(0, 0, 32, 20);
    return canvas.toDataURL("image/png");
  });
  return {
    wallpaper: image,
    wallpaperSettings: JSON.stringify({
      mode: "cover",
      position: "center center",
      transparency: 30,
    }),
  };
}

/** Holds the first glide of the sidebar's list and reads its rows at two hundred parts of the way. */
function readRisingRow() {
  const animate = Element.prototype.animate;
  const held = [];
  const title = (row) => row.querySelector('[data-row-part="title"]');
  const shownAt = (el) => {
    let shown = 1;
    for (let at = el; at.dataset.sidebar !== "menu"; at = at.parentElement)
      shown *= Number(getComputedStyle(at).opacity);
    return shown;
  };
  const read = () => {
    Element.prototype.animate = animate;
    const li = document.querySelector('li[data-sidebar="menu-item"][style*="z-index"]');
    const others = [...li.parentElement.children].filter((row) => row !== li && title(row));
    const run = Math.max(...held.map((a) => a.effect.getTiming().duration));
    const passed = new Set();
    const seen = { ground: getComputedStyle(li).backgroundColor, through: [], fills: [] };
    for (let step = 0; step <= 200; step++) {
      for (const a of held) a.currentTime = (run * step) / 201;
      const top = title(li).getBoundingClientRect().top;
      for (const row of others) {
        // A line's letters are 14 px high: nearer than that, two titles lie on each other.
        if (Math.abs(title(row).getBoundingClientRect().top - top) > 14) continue;
        passed.add(row);
        const shown = shownAt(title(row));
        if (shown > 0.05) seen.through.push(`${title(row).textContent} at ${shown.toFixed(2)}`);
        const open = row.querySelector("[data-session-id][data-active]");
        if (open) seen.fills.push(shownAt(open));
      }
    }
    for (const a of held) a.finish();
    seen.passed = passed.size;
    seen.landed = Math.min(...others.map((row) => shownAt(title(row))));
    globalThis.seen = seen;
  };
  globalThis.holdNextGlide = (rising) => {
    Element.prototype.animate = function (keyframes, timing) {
      const animation = animate.call(this, keyframes, timing);
      // The rows' glides and what makes way for them, not a mark that comes or goes in a row.
      const moves = this.tagName === "LI" || keyframes?.opacity?.length > 2;
      // Not before the row stands first: right after the page has come the list still settles.
      const risen = () =>
        document.querySelector('[data-testid="session-row"]')?.dataset.sessionId === rising;
      if (moves && this.closest('li[data-sidebar="menu-item"]') && risen()) {
        animation.pause();
        // Once all of them have started, and before anything else in the list moves.
        if (held.push(animation) === 1) queueMicrotask(read);
      }
      return animation;
    };
  };
}

for (const ground of ["its own colour", "a wallpaper", "the window's material"]) {
  test(`the rows a rising conversation passes make way for it, over ${ground}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(readRisingRow);
    const query = new URLSearchParams({
      route: "/chat/s-mcp-setup",
      mode: "light",
      lang: "en",
      ...(ground === "a wallpaper" ? await wallpaperQuery(page) : {}),
    });
    await page.goto(`/app.html?${query}`);
    const composer = page.locator("textarea[data-slot=prompt-input-textarea]");
    await composer.fill("One more thing");
    await page.evaluate((material) => {
      if (material) document.documentElement.setAttribute("data-vibrancy", "");
      // As if a row on the way were the open one.
      const rows = [...document.querySelectorAll('[data-testid="session-row"]')];
      const rising = rows.findIndex((row) => row.dataset.sessionId === "s-mcp-setup");
      rows[rising - 2].setAttribute("data-active", "");
      globalThis.holdNextGlide("s-mcp-setup");
    }, ground === "the window's material");
    await composer.press("Enter");
    // It rises when its answer has ended, which streams for about ten seconds.
    const risen = page.waitForFunction(() => globalThis.seen, null, { timeout: 40_000 });
    const seen = await (await risen).jsonValue();
    expect(seen.passed).toBeGreaterThan(3);
    expect(seen.through).toEqual([]);
    // The open conversation keeps its fill, and the rising row lays no ground of its own.
    expect(seen.fills.length).toBeGreaterThan(0);
    expect(Math.min(...seen.fills)).toBe(1);
    expect(seen.ground).toBe("rgba(0, 0, 0, 0)");
    // Landed, the row is one of the list again, and every word is back.
    expect(seen.landed).toBe(1);
    await expect(page.locator('li[data-sidebar="menu-item"][style*="z-index"]')).toHaveCount(0);
  });
}

/** The rows of pixels in which two pictures differ, each with the largest difference and where. */
function differentRows(page, ...pictures) {
  return page.evaluate(
    async (sources) => {
      const [a, b] = await Promise.all(
        sources.map(async (source) => {
          const picture = new Image();
          picture.src = `data:image/png;base64,${source}`;
          await picture.decode();
          const g = new OffscreenCanvas(picture.width, picture.height).getContext("2d");
          g.drawImage(picture, 0, 0);
          return g.getImageData(0, 0, picture.width, picture.height);
        }),
      );
      if (a.width !== b.width || a.height !== b.height)
        return [`${a.width} x ${a.height} against ${b.width} x ${b.height}`];
      const rows = [];
      for (let y = 0; y < a.height; y++) {
        let most = 0;
        const columns = [];
        for (let x = 0; x < a.width; x++) {
          const at = (y * a.width + x) * 4;
          const by = Math.max(...[0, 1, 2].map((c) => Math.abs(a.data[at + c] - b.data[at + c])));
          if (by > 0) columns.push(x);
          most = Math.max(most, by);
        }
        if (most > 0)
          rows.push(`row ${y} of ${a.height}: by ${most}, columns ${columns[0]}-${columns.at(-1)}`);
      }
      return rows;
    },
    pictures.map((picture) => picture.toString("base64")),
  );
}

test("over a wallpaper the plugins' filter bar is clear, and hides what scrolls under it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const query = new URLSearchParams({
    route: "/plugins",
    mode: "light",
    lang: "en",
    ...(await wallpaperQuery(page)),
  });
  await page.goto(`/app.html?${query}`);
  const bar = page.getByTestId("plugins-filter-bar");
  await expect(bar).toBeVisible();
  // The bar's start edge against the page just outside it: the same picture, so no slab shows.
  const step = async () => {
    const box = await bar.boundingBox();
    const shot = await page.screenshot({
      clip: { x: Math.round(box.x) - 3, y: Math.round(box.y) + 12, width: 6, height: 1 },
    });
    return page.evaluate(
      async (src) => {
        const picture = new Image();
        picture.src = src;
        await picture.decode();
        const g = new OffscreenCanvas(6, 1).getContext("2d");
        g.drawImage(picture, 0, 0, 6, 1);
        const { data } = g.getImageData(0, 0, 6, 1);
        return Math.max(...[0, 1, 2].map((c) => Math.abs(data[c] - data[20 + c])));
      },
      `data:image/png;base64,${shot.toString("base64")}`,
    );
  };
  expect(await step()).toBeLessThanOrEqual(4);
  const scroller = page.locator('[data-slot="page-frame"]').first();
  const scrollTo = async (top) => {
    await scroller.evaluate((el, top) => el.scrollTo(0, top), top);
    await expect(bar).toHaveAttribute("data-stuck", "");
  };
  // The pixels the bar paints: its edges to the nearest whole one, as the browser draws them. A
  // picture of the element takes in every pixel it touches, so one row more of what is below it.
  const painted = async () => {
    const box = await bar.boundingBox();
    const [x, y] = [Math.round(box.x), Math.round(box.y)];
    const width = Math.round(box.x + box.width) - x;
    const height = Math.round(box.y + box.height) - y;
    return page.screenshot({ clip: { x, y, width, height }, animations: "disabled" });
  };
  await scrollTo(600);
  expect(await step()).toBeLessThanOrEqual(4);
  // Whatever is under it, the stuck bar looks the same.
  const first = await painted();
  await scrollTo(700);
  const second = await painted();
  expect(await differentRows(page, first, second)).toEqual([]);
});

for (const width of [390, 1440]) {
  test(`over a wallpaper the plugins' filter bar shows no line of the page's colour at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    const query = new URLSearchParams({
      route: "/plugins",
      mode: "dark",
      lang: "en",
      ...(await wallpaperQuery(page)),
    });
    await page.goto(`/app.html?${query}`);
    const bar = page.getByTestId("plugins-filter-bar");
    await expect(bar).toBeVisible();
    // Just past its place at rest: stuck in a wide window, on its way out with the page on a phone.
    await page
      .locator('[data-slot="page-frame"]')
      .first()
      .evaluate((frame) => {
        const bar = frame.querySelector('[data-testid="plugins-filter-bar"]');
        frame.scrollTo(0, bar.getBoundingClientRect().top - frame.getBoundingClientRect().top + 14);
      });
    if (width >= 640) await expect(bar).toHaveAttribute("data-stuck", "");
    // Two frames, for a mark that would come late.
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    if (width < 640) await expect(bar).not.toHaveAttribute("data-stuck", "");
    // Down the bar's start edge, clear of its words: the rule at its foot is lighter than the
    // picture round it, as every rule in dark mode is, or there is none.
    const box = await bar.boundingBox();
    const foot = Math.round(box.y + box.height);
    const shot = await page.screenshot({
      clip: { x: Math.round(box.x) + 1, y: foot - 4, width: 1, height: 6 },
    });
    const light = await page.evaluate(async (source) => {
      const picture = new Image();
      picture.src = `data:image/png;base64,${source}`;
      await picture.decode();
      const g = new OffscreenCanvas(1, picture.height).getContext("2d");
      g.drawImage(picture, 0, 0);
      const { data } = g.getImageData(0, 0, 1, picture.height);
      return Array.from({ length: picture.height }, (_, y) =>
        Math.round((data[y * 4] + data[y * 4 + 1] + data[y * 4 + 2]) / 3),
      );
    }, shot.toString("base64"));
    expect(Math.min(...light), `down the bar's foot: ${light}`).toBeGreaterThan(light[0] - 4);
  });
}
