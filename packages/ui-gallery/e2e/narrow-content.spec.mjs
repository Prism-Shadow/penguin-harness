/** Check what actually fits once the gallery's bundled fonts have loaded. */
import { expect, test } from "@playwright/test";

async function open(page, route, width, size, lang = "en") {
  await page.setViewportSize({ width, height: 844 });
  await page.goto(`/app.html?route=${route}&theme=modern&lang=${lang}&size=${size}`);
  await page.locator("html[data-gallery-ready]").waitFor();
  await page.evaluate(() => document.fonts.ready);
}

test("the new chat wordmark fits one line at the largest text size", async ({ page }) => {
  await open(page, "/chat/new", 320, "xl", "zh");
  const title = page.locator('[data-slot="brand"] h1');
  await expect(title).toBeVisible();
  expect(
    await title.evaluate((el) => {
      const line = parseFloat(getComputedStyle(el).lineHeight);
      return el.clientHeight <= line + 1 && el.scrollWidth <= el.clientWidth + 1;
    }),
  ).toBe(true);
});

test("a long MCP result leaves the event name and disclosure in the row", async ({ page }) => {
  await open(page, "/chat/s-harness-rows", 390, "l");
  const name = page.getByText("MCP connect", { exact: true });
  const row = page.getByRole("button", { name: /MCP connect/ });
  await expect(name).toBeVisible();
  expect(
    await name.evaluate((el) => {
      const summary = el.closest("[data-step-summary]");
      return el.scrollWidth <= summary.clientWidth + 1;
    }),
  ).toBe(true);
  expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
});

// The dock beside a 1280px window holds one column, the tree; from 1440px the preview is beside it.
for (const { width, split } of [
  { width: 1280, split: false },
  { width: 1440, split: true },
]) {
  test(`the default Files pane leaves room for README.md at ${width}px`, async ({ page }) => {
    await open(page, "/chat/s-hooks-index", width, "m");
    await page.getByTestId("dock-launcher-ball").click();
    await page.getByText("Files", { exact: true }).last().click();
    const file = page
      .locator('[data-tree-path="README.md"]')
      .getByText("README.md", { exact: true });
    await expect(file).toBeVisible();
    // In one column the tree has the whole row; the preview stays mounted beside it, undrawn.
    await expect(page.getByText("Select a file to preview", { exact: true })).toBeVisible({
      visible: split,
    });
    await page.evaluate(() => document.fonts.ready);
    expect(await file.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  });
}

for (const lang of ["en", "zh"]) {
  test(`the model search scope fits at the largest text size in ${lang}`, async ({ page }) => {
    await open(page, "/models", 320, "xl", lang);
    const input = page.locator('input[type="search"]:visible').first();
    await expect(input).toBeVisible();
    expect(
      await input.evaluate((el) => {
        const font = getComputedStyle(el, "::placeholder");
        const ctx = document.createElement("canvas").getContext("2d");
        ctx.font = font.font;
        const width = ctx.measureText(el.placeholder).width;
        return width > 0 && width <= el.clientWidth;
      }),
    ).toBe(true);
  });
}

/** The elements that cut their text off or run out of their own width, by their words. */
const cutOff = (list) =>
  list.evaluateAll((els) =>
    els
      .filter((el) =>
        [el, ...el.querySelectorAll("*")].some(
          (e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1,
        ),
      )
      .map((el) => el.textContent.trim()),
  );

for (const { width, size, lang, last } of [
  { width: 768, size: "xl", lang: "en", last: "Other" },
  { width: 320, size: "m", lang: "zh", last: "其他" },
]) {
  test(`the plugins' names are whole and every tab is in reach at ${width}px in ${lang}`, async ({
    page,
  }) => {
    await open(page, "/plugins", width, size, lang);
    const names = page.locator("[data-store-open]");
    await expect(names.first()).toBeVisible();
    expect(await cutOff(names)).toEqual([]);
    // The tabs that have no room are in the menu at the end of their row, which lists them all.
    const tabs = await page.getByRole("tab").allInnerTexts();
    expect(tabs.at(-1)).toBe(last);
    await page.locator('[data-slot="tabs-menu"]:visible').click();
    const entries = page.getByRole("menuitemradio");
    await expect(entries).toHaveText(tabs);
    for (const entry of await entries.all()) await expect(entry).toBeEnabled();
    await entries.last().click();
    await expect(page.getByRole("tab", { name: last, exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
}

for (const width of [320, 776]) {
  test(`the button under a reply covers no figure and names the time at ${width}px`, async ({
    page,
  }) => {
    await open(page, "/chat/s-hooks-index", width, "xl");
    const more = page.getByRole("button", { name: "More usage", exact: true });
    await expect(more.last()).toBeAttached();
    const over = await more.evaluateAll((buttons) =>
      buttons.flatMap((button) => {
        const box = button.getBoundingClientRect();
        const footer = button.closest('[data-slot="message-footer"]');
        const texts = document.createTreeWalker(footer, NodeFilter.SHOW_TEXT);
        const hit = [];
        while (texts.nextNode()) {
          const words = document.createRange();
          words.selectNodeContents(texts.currentNode);
          let { left, right } = words.getBoundingClientRect();
          for (let el = texts.currentNode.parentElement; el !== footer; el = el.parentElement)
            if (getComputedStyle(el).overflowX !== "visible")
              right = Math.min(right, el.getBoundingClientRect().right);
          if (right > left && right > box.left + 1 && left < box.right - 1)
            hit.push(texts.currentNode.data);
        }
        return hit;
      }),
    );
    expect(over).toEqual([]);
    // A figure that has no room beside the button, the time at last, is one press away.
    await more.last().click();
    const elapsed = page.locator("dl > div").filter({ hasText: "Elapsed" });
    await expect(elapsed).toHaveText(/^Elapsed\d/);
  });
}

test("an open find bar has a line of its own beside the folded sidebar too", async ({ page }) => {
  await open(page, "/chat/s-hooks-index", 820, "m");
  const header = page.locator("[data-session-toolbar]");
  const actions = header.locator('[data-slot="chat-header-actions"]');
  const left = async (part) => Math.round((await part.boundingBox()).x);
  const title = header.locator("h1");
  const beside = await left(title);
  /** How much further in the find bar starts than it ends, on the card. */
  const uneven = async () => {
    const card = await page.locator('[data-slot="shell-card"]').boundingBox();
    const bar = await header.getByRole("search").boundingBox();
    return Math.abs(bar.x - card.x - (card.x + card.width - (bar.x + bar.width)));
  };
  await page.locator("textarea").first().focus();
  await page.keyboard.press("ControlOrMeta+f");
  expect(await uneven(), "beside the open sidebar").toBeLessThanOrEqual(1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+b");
  await expect.poll(() => left(title)).toBeLessThan(beside - 200);
  await expect(page.locator(".ui-shell:not([data-folding])")).toBeVisible();
  const shut = { title: await left(title), actions: await left(actions) };
  await page.locator("textarea").first().focus();
  await page.keyboard.press("ControlOrMeta+f");
  const bar = await header.getByRole("search").boundingBox();
  const buttons = await actions.boundingBox();
  expect(bar.y).toBeGreaterThanOrEqual(buttons.y + buttons.height);
  expect({ title: await left(title), actions: Math.round(buttons.x) }).toEqual(shut);
  // That line is on the card: at its inset, as far under the top row, whose buttons stand in its
  // middle, as over the rule that ends it.
  const top = 2 * buttons.y + buttons.height;
  const row = await header.boundingBox();
  expect(await uneven()).toBeLessThanOrEqual(1);
  const below = row.y + row.height - (bar.y + bar.height);
  expect(below).toBeGreaterThan(6);
  expect(Math.abs(bar.y - top - below)).toBeLessThanOrEqual(1.5);
  const rule = () => header.evaluate((el) => getComputedStyle(el, "::before").opacity);
  expect(await rule()).toBe("1");
  // Beside the title it is on the window's ground, over the card's edge, and the title stays.
  await page.setViewportSize({ width: 1240, height: 800 });
  await expect
    .poll(async () => (await header.getByRole("search").boundingBox()).y)
    .toBeLessThan(30);
  expect((await title.boundingBox()).width).toBeGreaterThan(60);
  expect(await rule()).toBe("0");
});

// One line in both states, or one of its own in both: a window has the same in either.
for (const width of [1000, 1200]) {
  test(`a fold under an open find bar moves only what goes with the card at ${width}px`, async ({
    page,
  }) => {
    await open(page, "/chat/s-hooks-index", width, "m");
    await page.locator("textarea").first().focus();
    await page.keyboard.press("ControlOrMeta+f");
    await expect(page.locator("[data-session-toolbar]").getByRole("search")).toBeVisible();
    // Slowed down, so every machine draws the way there in many frames.
    const devtools = await page.context().newCDPSession(page);
    await devtools.send("Animation.enable");
    await devtools.send("Animation.setPlaybackRate", { playbackRate: 0.1 });
    for (const folded of [true, false]) {
      await page.evaluate(() => {
        const row = document.querySelector("[data-session-toolbar]");
        const box = (selector) => row.querySelector(selector).getBoundingClientRect();
        const card = document.querySelector('[data-slot="shell-card"]');
        window.drawn = [];
        const read = () => {
          window.drawn.push({
            buttons: box('[data-slot="chat-header-actions"]').left,
            low: row.getBoundingClientRect().bottom,
            find: box('[role="search"]').left - card.getBoundingClientRect().left,
          });
          window.reading = requestAnimationFrame(read);
        };
        read();
      });
      await page.keyboard.press("ControlOrMeta+b");
      await expect(page.locator(".ui-shell[data-folding]")).toBeVisible();
      await expect(page.locator(".ui-shell:not([data-folding])")).toBeVisible({ timeout: 20_000 });
      const drawn = await page.evaluate(() => {
        cancelAnimationFrame(window.reading);
        return window.drawn;
      });
      const far = (part) =>
        Math.max(...drawn.map((d) => d[part])) - Math.min(...drawn.map((d) => d[part]));
      expect(drawn.length).toBeGreaterThan(5);
      expect(far("buttons"), `folded: ${folded}`).toBeLessThanOrEqual(0.5);
      expect(far("low"), `folded: ${folded}`).toBeLessThanOrEqual(0.5);
      // The card's edge and the field are a frame apart at times, a few px; a field that hangs on
      // the wrong edge is off by the sidebar's width.
      if (width === 1000) expect(far("find"), `folded: ${folded}`).toBeLessThanOrEqual(8);
    }
  });
}

test("a channel's name keeps its place beside the header's controls", async ({ page }) => {
  await open(page, "/org/demo/docs-team/channels/ch_releases&company=1", 780, "xl");
  const header = page.locator("[data-top-row]");
  await expect(header.locator("h2")).toHaveText("releases");
  const { cut, over } = await header.evaluate((el) => {
    const title = el.querySelector("h2");
    const info = title.nextElementSibling.getBoundingClientRect();
    const actions = el.querySelector('[data-slot="chat-header-actions"]').getBoundingClientRect();
    return { cut: title.scrollWidth - title.clientWidth, over: info.right - actions.left };
  });
  expect(cut).toBeLessThanOrEqual(0);
  expect(over).toBeLessThanOrEqual(0);
});

test("the bottom panel stands still as the find bar opens at the largest text size", async ({
  page,
}) => {
  await open(page, "/chat/s-hooks-index", 1240, "xl");
  const panel = page.locator('[data-testid="dock"][data-position="bottom"]');
  await page.getByTestId("dock-toggle-bottom").first().click();
  await expect(panel).toBeVisible();
  // The message box keeps its whole height here, so nothing is left to give.
  await page.setViewportSize({ width: 820, height: 800 });
  const edge = () => panel.evaluate((el) => Math.round(el.getBoundingClientRect().top));
  let last;
  await expect
    .poll(async () => {
      const [was, now] = [last, (last = await edge())];
      return was === now && now < 600;
    })
    .toBe(true);
  await page.locator("textarea").first().focus();
  await page.keyboard.press("ControlOrMeta+f");
  await expect(page.locator("[data-session-toolbar]").getByRole("search")).toBeVisible();
  await page.waitForTimeout(500);
  expect(await edge()).toBe(last);
});

test("the text stands still as the find bar opens and closes over a panel at its greatest height", async ({
  page,
}) => {
  await open(page, "/chat/s-hooks-index", 1280, "xl");
  await page.setViewportSize({ width: 1280, height: 640 });
  await page.getByTestId("dock-toggle-bottom").first().click();
  const panel = page.locator('[data-testid="dock"][data-position="bottom"]');
  await expect(panel).toBeVisible();
  await page.waitForTimeout(800);
  const region = page.locator('[data-find-region="conversation"]');
  await region.evaluate((el) => {
    el.dispatchEvent(new WheelEvent("wheel", { deltaY: -10 }));
    el.scrollTop = 200;
  });
  await page.waitForTimeout(300);
  const at = () =>
    region.evaluate((el) => {
      const line = el.querySelector("[data-stream-block]").getBoundingClientRect().top;
      const dock = document.querySelector('[data-testid="dock"][data-position="bottom"]');
      return { line, dock: dock.getBoundingClientRect().top };
    });
  const before = await at();
  const search = page.locator("[data-session-toolbar]").getByRole("search");
  for (let i = 0; i < 2; i += 1) {
    await page.locator("textarea").first().focus();
    await page.keyboard.press("ControlOrMeta+f");
    await expect(search).toBeVisible();
    await page.waitForTimeout(400);
    const open = await at();
    expect(Math.abs(open.line - before.line)).toBeLessThanOrEqual(0.5);
    expect(open.dock).toBe(before.dock);
    await page.keyboard.press("Escape");
    await expect(search).toHaveCount(0);
    await page.waitForTimeout(400);
    expect(Math.abs((await at()).line - before.line)).toBeLessThanOrEqual(0.5);
  }
});

test("an employee's card holds its last line at the largest text size", async ({ page }) => {
  await open(page, "/org/demo/docs-team/chart&company=1", 1280, "xl");
  const cards = page.locator("[data-org-person]");
  await expect(cards.first()).toBeVisible();
  // One of them has a ticket under its name and title: the tallest kind of card at rest.
  await expect(cards.locator('[data-slot="meta-line"]').first()).toBeVisible();
  const below = await cards.evaluateAll((els) =>
    els.map((el) => {
      const line = el.querySelector('[data-slot="item-content"]').lastElementChild;
      return Math.round(line.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom);
    }),
  );
  expect(below).toHaveLength(3);
  for (const by of below) expect(by).toBeLessThanOrEqual(-8);
});

test("the bottom panel's start page shows its names whole beside the sidebar", async ({ page }) => {
  await open(page, "/chat/s-hooks-index", 800, "xl");
  await page.getByTestId("dock-toggle-bottom").first().click();
  const names = page.locator("[data-launch-key]");
  await expect(names.first()).toBeVisible();
  expect(await cutOff(names)).toEqual([]);
});

for (const size of ["m", "xl"]) {
  test(`the resting ball keeps its distance from the edge at size ${size}`, async ({ page }) => {
    await open(page, "/chat/s-hooks-index", 1600, size);
    const ball = page.getByTestId("dock-launcher-ball");
    await expect(ball).toBeVisible();
    const gap = () =>
      ball.evaluate((el) => {
        const area = el.closest('[data-slot="floating-ball"]').getBoundingClientRect();
        return Math.round(area.right - el.getBoundingClientRect().right);
      });
    await expect.poll(gap).toBe(16);
  });
}

test("what a sidebar entry says at its end stands at the row's end", async ({ page }) => {
  await open(page, "/apps", 1440, "m");
  const notes = page.locator("[data-nav-count]");
  await expect(notes).toHaveCount(2);
  const gaps = await notes.evaluateAll((all) =>
    all.map(
      (note) =>
        note.closest('[data-sidebar="menu-button"]').getBoundingClientRect().right -
        note.getBoundingClientRect().right,
    ),
  );
  for (const gap of gaps) {
    expect(gap).toBeGreaterThan(4);
    expect(gap).toBeLessThan(12);
  }
});

test("a long name in a sidebar row leaves what follows it on the row", async ({ page }) => {
  await open(page, "/org/demo/docs-team/tickets&company=1", 1440, "m");
  const row = page.locator("[data-icon-cell]", { hasText: "Docs team" });
  await expect(row).toBeVisible();
  const [end, last] = await row.evaluate((el) => [
    el.getBoundingClientRect().right,
    el.querySelector('[data-slot="sidebar-menu-fill"]').lastElementChild.getBoundingClientRect()
      .right,
  ]);
  expect(last).toBeLessThanOrEqual(end);
});

/** Whether the chosen tab is whole, with the room that keeps it out of the fade at either edge. */
const standsClear = (list) =>
  list.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const tab = el.querySelector('[aria-selected="true"]').getBoundingClientRect();
    return tab.left - box.left >= 31 && box.right - tab.right >= 31;
  });

test("the chosen tab comes to rest clear of the list's edges however late the font arrives", async ({
  page,
}) => {
  const list = page.locator('main [data-slot="tabs-list"]').first();
  // Not the same place to the pixel: the page's categories arrive in steps, so its chosen tab may
  // change as it loads, and a tab in view then stays where it is.
  for (const late of [0, 1500]) {
    await page.route(/\.woff2/, async (route) => {
      await new Promise((done) => setTimeout(done, late));
      await route.continue();
    });
    await open(page, "/plugins?tab=ai-app-development", 390, "m");
    await expect(list.getByRole("tab", { selected: true })).toHaveText("AI app development");
    await page.waitForTimeout(300);
    expect(await standsClear(list), `a font ${late} ms late`).toBe(true);
    expect(await list.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await page.unroute(/\.woff2/);
  }
});

test("the chosen tab stands clear of the list's edges when another tab arrives later", async ({
  page,
}) => {
  await open(page, "/plugins?tab=ai-app-development", 390, "m");
  const list = page.locator('main [data-slot="tabs-list"]').first();
  await expect.poll(() => standsClear(list)).toBe(true);
  await list.evaluate((el) => {
    const first = el.querySelector('[role="tab"]');
    const late = first.cloneNode(true);
    late.setAttribute("aria-selected", "false");
    late.textContent = "A category that came later";
    first.before(late);
  });
  await expect.poll(() => standsClear(list)).toBe(true);
});

test("a tab that was chosen stays clear of the list's edges when one before it gets wider", async ({
  page,
}) => {
  await open(page, "/plugins", 390, "m");
  const list = page.locator('main [data-slot="tabs-list"]').first();
  const tab = list.getByRole("tab", { name: "AI app development" });
  await tab.evaluate((el) => el.click());
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => standsClear(list)).toBe(true);
  // The glide has come to its end.
  await page.waitForTimeout(600);
  await list.evaluate((el) => el.querySelector('[role="tab"]').append(" and what came later"));
  await expect.poll(() => standsClear(list)).toBe(true);
});

test("a tab that gets wider on the way does not cut the glide to a chosen one short", async ({
  page,
}) => {
  await open(page, "/plugins", 390, "m");
  const list = page.locator('main [data-slot="tabs-list"]').first();
  await expect(list.getByRole("tab", { name: "AI app development" })).toBeAttached();
  const steps = await list.evaluate(async (el) => {
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    const tabs = [...el.querySelectorAll('[role="tab"]')];
    const seen = [el.scrollLeft];
    tabs.find((tab) => tab.textContent === "AI app development").click();
    const start = performance.now();
    let wider = false;
    while (performance.now() - start < 1500) {
      await frame();
      seen.push(el.scrollLeft);
      // On its way, however long the page took to draw the choice.
      if (!wider && el.scrollLeft - seen[0] > 1) {
        wider = true;
        tabs[0].append(" and what came later");
      }
    }
    return wider ? seen : [];
  });
  expect(steps.length, "the list glided").toBeGreaterThan(0);
  const way = steps.at(-1) - steps[0];
  expect(way).toBeGreaterThan(200);
  const longest = Math.max(...steps.slice(1).map((left, i) => left - steps[i]));
  expect(longest / way, "the longest step, of the whole way").toBeLessThan(0.6);
  expect(await standsClear(list)).toBe(true);
});

for (const choice of [false, true]) {
  const when = choice ? " after a choice" : "";
  test(`tabs that someone has moved${when} stay there when another arrives`, async ({ page }) => {
    await open(page, "/plugins", 390, "m");
    const list = page.locator('main [data-slot="tabs-list"]').first();
    await expect(list).toBeVisible();
    if (choice) {
      const tab = list.getByRole("tab", { name: "AI app development" });
      await tab.evaluate((el) => el.click());
      await expect.poll(() => standsClear(list)).toBe(true);
      await page.waitForTimeout(600);
    }
    const [moved, after] = await list.evaluate(async (el, back) => {
      const drawn = () =>
        new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      await drawn();
      el.scrollLeft = back ? 20 : el.scrollWidth;
      await drawn();
      const moved = el.scrollLeft;
      const late = el.querySelector('[role="tab"]').cloneNode(true);
      late.setAttribute("aria-selected", "false");
      late.textContent = "A category that came later";
      el.querySelector('[role="tab"]').after(late);
      await drawn();
      return [moved, el.scrollLeft];
    }, choice);
    expect(moved).toBeGreaterThan(0);
    expect(after).toBe(moved);
  });
}

test("tabs that someone has moved stay there when one gets wider", async ({ page }) => {
  await open(page, "/plugins", 390, "m");
  const list = page.locator('main [data-slot="tabs-list"]').first();
  await expect(list).toBeVisible();
  const [moved, after] = await list.evaluate(async (el) => {
    const drawn = () =>
      new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    await drawn();
    el.scrollLeft = el.scrollWidth;
    await drawn();
    const moved = el.scrollLeft;
    el.querySelector('[role="tab"]:not([aria-selected="true"])').append(" and more");
    await drawn();
    return [moved, el.scrollLeft];
  });
  expect(moved).toBeGreaterThan(0);
  expect(after).toBe(moved);
});

// Beside the columns of figures it was cut to "Write…" while the name of the app stood whole.
for (const { width, size, lang } of [
  { width: 1440, size: "m", lang: "en" },
  { width: 1440, size: "m", lang: "zh" },
  { width: 1280, size: "m", lang: "en" },
  { width: 1280, size: "xl", lang: "en" },
  { width: 1024, size: "m", lang: "en" },
  { width: 900, size: "m", lang: "zh" },
  { width: 390, size: "m", lang: "en" },
]) {
  test(`what a task is doing is whole at ${width}px, size ${size}, in ${lang}`, async ({
    page,
  }) => {
    await open(page, "/tasks", width, size, lang);
    const doing = page.getByTestId("task-doing");
    await expect(doing).toHaveCount(4);
    expect(await cutOff(doing)).toEqual([]);
    // And nothing stands over the column beside it.
    const facts = page.getByTestId("task-facts");
    expect(
      await facts.evaluateAll((els) =>
        els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
      ),
    ).toEqual([]);
  });
}

for (const width of [1440, 1280, 390]) {
  test(`a row keeps its height whatever its task does at ${width}px`, async ({ page }) => {
    await open(page, "/tasks", width, "m");
    const rows = page.getByTestId("task-session-row");
    await expect(rows).toHaveCount(4);
    // The page reads the tasks every few seconds: a taller row moved every Stop button under it.
    const at = (words) =>
      rows.evaluateAll((els, said) => {
        for (const el of said === null ? [] : els) {
          const text = document.createTreeWalker(
            el.querySelector('[data-testid="task-doing"]'),
            NodeFilter.SHOW_TEXT,
          );
          text.nextNode().data = said;
        }
        return els.map((el) => {
          const { top, height } = el.getBoundingClientRect();
          return [Math.round(top), Math.round(height)];
        });
      }, words);
    const before = await at(null);
    expect(await at("Replying")).toEqual(before);
    expect(
      await at("Run pnpm --filter @prismshadow/penguin-ui-gallery exec playwright test e2e"),
    ).toEqual(before);
  });
}
