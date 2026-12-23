/**
 * What the page shows while the sidebar folds beside it.
 *
 * - Given any page, at 1440, 1280, 1024 and 900 px, with a dock open or not, when the sidebar
 *   folds or unfolds, then in its first frame everything on the page stands where it stood: each
 *   text, icon, field and button is carried from there with the card's edge, none jumps, none
 *   is gone and none is cut away by the box it stands in; a card on the page ends where it ended,
 *   not over the one beside it; and a line across the page starts at the card's edge.
 * - And a fold turned back halfway goes on from what is on screen.
 * - And in a conversation everything goes to its place once: nothing goes past it and comes back.
 * - And in a conversation the message box keeps to the messages' edge in every frame.
 * - And its title goes with the card's edge and ends before what stands beside it on its line, in a
 *   browser window too, whether the find bar is shut, on a line of its own or beside the title.
 *   Where the bar has the title's place, the title is back once the bar is out of it.
 * - And its title bar shows the run's figures by the room it has: as soon beside the folded sidebar
 *   as beside the open one.
 */
import { test, expect } from "@playwright/test";
import {
  eachShellPage,
  foldSidebar,
  openShellPage,
  shellPages,
  standInBridge,
} from "./shell-pages.mjs";

/** Sub-pixel layout, and text that is centred in a box of a fractional width. */
const STILL = 1.5;

function partsOfPage(STILL) {
  /** Every text, icon, control and card on screen, with where it stands. */
  const places = () => {
    const found = new Map();
    for (const el of document.querySelectorAll('[data-slot="page-bar"] *')) {
      if (el.closest("svg") !== null && el.tagName !== "svg") continue;
      // The round button at the edge tucks itself away where it would lie over the messages.
      if (el.closest('[data-slot^="floating-ball"]') !== null) continue;
      // A word in a paragraph goes with its line, which may be another one now.
      const line = el.parentElement?.closest('[data-slot="markdown"] :is(p, li)') ?? null;
      if (line !== null && !el.matches("p, li, ul, ol, pre")) continue;
      const text = [...el.childNodes].some((node) => node.nodeType === 3 && node.data.trim());
      // A card is seen by its edge, which can lie over the next one while all in it stands still.
      const card = el.matches('[data-slot="card"], [data-slot="entity-card"]');
      if (!text && !card && !/^(svg|img|input|button|textarea|canvas)$/i.test(el.tagName)) continue;
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      // A word its row has no room for is left to a screen reader, and stands nowhere.
      const box = el.getBoundingClientRect();
      if (box.width <= 1 && box.height <= 1) {
        found.set(el, null);
        continue;
      }
      const range = document.createRange();
      range.selectNodeContents(el);
      const { left, top, right, bottom } = (text ? range : el).getBoundingClientRect();
      if (right - left < 2 || bottom - top < 2) continue;
      if (bottom < 0 || top > innerHeight || right < 0 || left > innerWidth) continue;
      found.set(el, { left, top, ...(card && !text ? { right } : null) });
    }
    return found;
  };
  /** Holds every animation of the shell, but for `kept`, where it is `at` of its way. */
  const hold = (at, kept) => {
    for (const run of document.getAnimations()) {
      if (kept?.has(run)) continue;
      const { endTime } = run.effect.getComputedTiming();
      // What spins has no end, and what goes with a scroller has its own clock.
      if (!Number.isFinite(endTime) || !run.effect.target?.closest(".ui-shell")) continue;
      run.pause();
      run.currentTime = endTime * at;
    }
  };
  const frame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
  const press = () => document.querySelector('[data-slot="window-nav"] button').click();
  const nameOf = (el) =>
    `${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.placeholder ?? el.textContent ?? "").trim().slice(0, 24)}"`;
  /** Whether the title of the conversation on screen ends in "…". */
  const cutShort = () =>
    [...document.querySelectorAll("[data-fold-title] h1, [data-fold-title] h1 *")].some(
      (el) =>
        el.checkVisibility({ visibilityProperty: true }) && el.scrollWidth > el.clientWidth + 1,
    );
  /** How far the title of the conversation on screen reaches under the buttons beside it, in px. */
  const titleOver = () => {
    const title = [...document.querySelectorAll("[data-fold-title] h1")].find((el) =>
      el.checkVisibility({ visibilityProperty: true }),
    );
    if (title === undefined) return 0;
    const buttons = [...title.closest("[data-top-row]").querySelectorAll("button")]
      .filter((el) => !el.closest("[data-fold-title]") && el.checkVisibility())
      .map((el) => el.getBoundingClientRect())
      .filter(({ width }) => width > 0);
    return title.getBoundingClientRect().right - Math.min(...buttons.map(({ left }) => left));
  };
  /** How much of an element is cut off at its foot, in px. */
  const cutOf = (el) =>
    Number(/^inset\(\S+ \S+ ([\d.]+)px/.exec(getComputedStyle(el).clipPath)?.[1] ?? 0);
  /** From where to where one sees what `el` draws, by what cuts it. */
  const windowOf = (el) => {
    let [left, right] = [0, innerWidth];
    for (let at = el; at !== null; at = at.parentElement) {
      const { overflowX, clipPath } = getComputedStyle(at);
      const box = at.getBoundingClientRect();
      if (at !== el && overflowX !== "visible") {
        left = Math.max(left, box.left);
        right = Math.min(right, box.right);
      }
      const [top, end = top, , start = end] =
        /^inset\((.*)\)$/.exec(clipPath)?.[1].split(" ") ?? [];
      if (top !== undefined) left = Math.max(left, box.left + parseFloat(start));
      if (/^-?[\d.]+px$/.test(end)) right = Math.min(right, box.right - parseFloat(end));
    }
    return { left, right };
  };
  /** How much of an element's width one sees. */
  const shownOf = (el) => {
    const box = el.getBoundingClientRect();
    const { left, right } = windowOf(el);
    return Math.min(box.right, right) - Math.max(box.left, left);
  };
  const cardEdge = () => document.querySelector(".shell-card").getBoundingClientRect().left;
  /** The lines on the page: how far from the card's edge each starts, and where it ends. */
  const lines = () => {
    const found = new Map();
    for (const el of document.querySelectorAll('[data-slot="page-bar"] *')) {
      const style = getComputedStyle(el);
      const rule = getComputedStyle(el, "::before");
      if (el.matches("[data-top-row]") && el.checkVisibility() && Number(rule.opacity) > 0) {
        const [box, seen] = [el.getBoundingClientRect(), windowOf(el)];
        found.set(el, {
          start: box.left + parseFloat(rule.left) + parseFloat(rule.marginLeft) - cardEdge(),
          end: Math.min(box.right - parseFloat(rule.right), seen.right),
        });
      }
      const drawn = ["Top", "Bottom"].some(
        (side) =>
          style[`border${side}Width`] !== "0px" &&
          !/(, 0|\/ 0)\)$/.test(style[`border${side}Color`]),
      );
      if (!drawn) continue;
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const [box, seen] = [el.getBoundingClientRect(), windowOf(el)];
      found.set(el, {
        start: Math.max(box.left, seen.left) - cardEdge(),
        end: Math.min(box.right, seen.right),
      });
    }
    return found;
  };
  window.__page = {
    /** Presses the sidebar's button and tells what does not stand where it stood. */
    async turn() {
      const before = places();
      const shown = new Map([...before.keys()].map((el) => [el, shownOf(el)]));
      const ruled = lines();
      const wasCut = cutShort();
      // What is on its way already goes on from where it is held, until the page follows.
      const held = new Set(document.getAnimations());
      press();
      // The state turns once this script yields; held before that, the fold would be back at its start.
      await null;
      // The page follows some frames after the press; until it has, nothing on it moves either.
      for (let i = 0; i < 8; i += 1) {
        hold(0, held);
        await frame();
      }
      hold(0, held);
      const now = places();
      const off = [];
      const away = [];
      for (const [el, was] of before) {
        const is = now.get(el);
        if (was === null || is === null) continue;
        if (is === undefined) off.push(`${nameOf(el)} is gone`);
        else if (Math.abs(is.left - was.left) > STILL || Math.abs(is.top - was.top) > STILL)
          off.push(`${nameOf(el)} by ${(is.left - was.left) | 0}, ${(is.top - was.top) | 0}`);
        else if (Math.abs(is.right - was.right) > STILL)
          off.push(`the end of ${nameOf(el)} by ${(is.right - was.right) | 0}`);
        // What has fewer words now shows all it has left.
        else if (
          shown.get(el) > STILL &&
          shownOf(el) < Math.min(shown.get(el), el.getBoundingClientRect().width) / 2 - STILL
        )
          away.push(el);
      }
      const under = titleOver();
      if (under > STILL) off.push(`the conversation's title lies ${under | 0} px under a button`);
      // A line that starts with the page does so all the way.
      for (const [el, { start, end }] of lines()) {
        const was = ruled.get(el);
        if (was === undefined || Math.abs(was.start) >= 3) continue;
        if (Math.abs(start - was.start) > STILL)
          off.push(`the line of ${nameOf(el)} is ${(start - was.start) | 0} off the card's edge`);
        if (Math.abs(end - was.end) > STILL)
          off.push(`the line of ${nameOf(el)} ends ${(end - was.end) | 0} px off`);
      }
      // What the page shows since then (its lines are fewer now) is on the page, not on the sidebar.
      const edge = cardEdge();
      for (const [el, is] of now)
        if (is !== null && before.get(el) === undefined && is.left < edge - STILL)
          off.push(`${nameOf(el)} lies over the sidebar`);
      if (!wasCut && cutShort()) off.push("the conversation's title is cut short");
      // Lines that wrap to more have no room yet: they are not drawn over what is under them.
      for (const el of document.querySelectorAll('[data-slot="markdown"] > p')) {
        const next = el.nextElementSibling;
        if (next === null || !el.checkVisibility()) continue;
        const end = el.getBoundingClientRect().bottom - cutOf(el);
        const over = end - next.getBoundingClientRect().top;
        if (end > 0 && over > STILL) off.push(`${nameOf(el)} lies ${over | 0} over the next`);
      }
      // What has no room at the end either (a figure of a reply's line) goes at once.
      if (away.length > 0) {
        // Just before its end: a transition that has arrived is gone, and cannot be held again.
        await this.at(0.9999);
        for (const el of away) if (shownOf(el) > STILL) off.push(`${nameOf(el)} is cut away`);
        await this.at(0);
      }
      return { parts: before.size, off };
    },
    async at(part) {
      hold(part);
      await frame();
    },
    finish() {
      for (const run of document.getAnimations())
        if (run.playState === "paused" && run.effect.getComputedTiming().endTime !== Infinity)
          run.finish();
        else if (run.playState === "paused") run.play();
    },
    /**
     * Presses the button, and again after `turnAt` ms if that is given, and tells what went past
     * the place it came to rest at, or back behind the one it set out from, and which text was
     * cut through a line.
     */
    async past(turnAt) {
      const ways = new Map();
      const halved = new Set();
      const note = () => {
        for (const el of document.querySelectorAll('[data-slot="markdown"] > p')) {
          const rest = cutOf(el) % parseFloat(getComputedStyle(el).lineHeight);
          if (rest > STILL && parseFloat(getComputedStyle(el).lineHeight) - rest > STILL)
            halved.add(el);
        }
        for (const [el, at] of places())
          if (at !== null) ways.set(el, [...(ways.get(el) ?? []), at.left]);
      };
      press();
      if (turnAt !== undefined) {
        const until = performance.now() + turnAt;
        while (performance.now() < until) await frame();
        press();
        // Until the turn is drawn, everything goes on the way it went.
        await frame();
        await frame();
      }
      note();
      const until = performance.now() + 1200;
      while (performance.now() < until) {
        await new Promise((done) => requestAnimationFrame(done));
        note();
      }
      const off = [...halved].map((el) => `${nameOf(el)} is cut through a line`);
      for (const [el, way] of ways) {
        const [low, high] = [way[0], way.at(-1)].sort((a, b) => a - b);
        const far = Math.max(low - Math.min(...way), Math.max(...way) - high);
        if (far > STILL) off.push(`${nameOf(el)} by ${far | 0}`);
      }
      return { parts: ways.size, off };
    },
    /** How far the message box starts from the messages, in every frame of a turn. */
    async apart() {
      const seen = [];
      const left = (selector) =>
        [...document.querySelectorAll(selector)].at(-1).getBoundingClientRect().left;
      press();
      const until = performance.now() + 1200;
      while (performance.now() < until) {
        // The lines, not the message's box: of a message taller than the window the fold moves only
        // what is on screen.
        seen.push(left(".pk-prompt-input-group") - left('[data-slot="markdown"] p'));
        await new Promise((done) => requestAnimationFrame(done));
      }
      return seen;
    },
  };
}

test("nothing on a page jumps as the sidebar folds", async ({ page }) => {
  test.setTimeout(900_000);
  await page.setViewportSize({ width: 1440, height: 860 });
  const pages = await shellPages(page, "still_pages", "password123");
  const script = `(${standInBridge})("darwin"); (${partsOfPage})(${STILL})`;
  await eachShellPage(page, pages, script, async (tab, entry) => {
    for (const width of [1440, 1280, 1024, 900]) {
      await tab.setViewportSize({ width, height: 860 });
      await foldSidebar(tab, false);
      await tab.waitForTimeout(400);
      const turn = async (what) => {
        const { parts, off } = await tab.evaluate(() => window.__page.turn());
        const where = `${entry.name} at ${width}, ${what}`;
        // An app's window shows its name and a frame of its own, a page of machines that has none three parts.
        expect.soft(parts, where).toBeGreaterThan(0);
        expect.soft(off, where).toEqual([]);
      };
      await turn("folding");
      await tab.evaluate(() => window.__page.finish());
      await foldSidebar(tab, true);
      await turn("unfolding");
      await tab.evaluate(() => window.__page.at(0.4));
      await turn("turned back halfway");
      await tab.evaluate(() => window.__page.finish());
      await tab.waitForTimeout(200);
    }
  });
});

test("what a conversation shows goes to its place once, with no way back", async ({ page }) => {
  test.setTimeout(600_000);
  await page.addInitScript(standInBridge, "darwin");
  await page.addInitScript(partsOfPage, STILL);
  const pages = await shellPages(page, "still_talk", "password123");
  const named = (name) => pages.find((entry) => entry.name === name);
  // At 900 a reply's figures have no room beside the open sidebar, at 780 the bar's have none. A
  // dock takes its width after the page, and leaves the row under the message box less of it.
  for (const [talk, width] of [
    [named("conversation"), 1280],
    [named("conversation"), 900],
    [named("conversation"), 780],
    [named("right dock"), 1440],
    [named("right dock"), 1280],
  ]) {
    await page.setViewportSize({ width, height: 860 });
    await openShellPage(page, talk);
    if (talk.name === "conversation")
      await expect(page.locator('[data-slot="message-footer"]').last()).toBeVisible();
    for (const [way, folded, turnAt] of [
      ["folding", false],
      ["unfolding", true],
      ["folding, turned back", false, 90],
      ["unfolding, turned back", true, 90],
    ]) {
      await foldSidebar(page, folded);
      await page.waitForTimeout(600);
      const { parts, off } = await page.evaluate((at) => window.__page.past(at), turnAt);
      expect.soft(parts, `${talk.name} at ${width}, ${way}`).toBeGreaterThan(10);
      expect.soft(off, `${talk.name} at ${width}, ${way}`).toEqual([]);
    }
  }
});

test("the message box keeps to the messages' edge in every frame", async ({ page }) => {
  test.setTimeout(300_000);
  await page.addInitScript(standInBridge, "darwin");
  await page.addInitScript(partsOfPage, STILL);
  const pages = await shellPages(page, "still_talk", "password123");
  const talk = pages.find(({ name }) => name === "conversation");
  for (const width of [1440, 900]) {
    await page.setViewportSize({ width, height: 860 });
    await openShellPage(page, talk);
    await expect(page.locator('[data-slot="markdown"] p').last()).toBeVisible();
    for (const way of ["folding", "unfolding"]) {
      const apart = await page.evaluate(() => window.__page.apart());
      expect(apart.length, "frames").toBeGreaterThan(20);
      expect(Math.max(...apart) - Math.min(...apart), `${way} at ${width}`).toBeLessThan(1);
    }
  }
});

test("a conversation's title goes with the card's edge in a browser window, the find bar shut or open", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const pages = await shellPages(page, "still_title", "password123");
  const talk = pages.find(({ name }) => name === "conversation");
  const title = "Letters to the lighthouse keeper about the lamp that was replaced last winter";
  const renamed = await page.request.patch(
    `${process.env.BASE_URL}${talk.path.replace("/chat/", "/api/sessions/")}`,
    { data: { title } },
  );
  expect(renamed.ok()).toBe(true);
  await openShellPage(page, talk);
  /** Presses the sidebar's button and reads, in every frame drawn, where the title stands. */
  const turn = () =>
    page.evaluate(async () => {
      const row = [...document.querySelectorAll("[data-session-toolbar]")].find((el) =>
        el.checkVisibility({ visibilityProperty: true }),
      );
      const box = (el) => el.getBoundingClientRect();
      const edge = document.querySelector(".shell-card");
      const [from, over] = [[], []];
      const drawn = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
      const read = () => {
        const block = row.querySelector("[data-fold-title]");
        if (!block.checkVisibility() || Number(getComputedStyle(block).opacity) < 0.01) return;
        const at = box(row.querySelector("h1"));
        const beside = [
          ...row.querySelectorAll('[data-slot="chat-header-actions"] button, [role="search"]'),
        ]
          .filter((el) => el.checkVisibility({ visibilityProperty: true }))
          .map(box)
          .filter(({ width, top, bottom }) => width > 0 && top < at.bottom && bottom > at.top);
        from.push(at.left - box(edge).left);
        over.push(at.right - Math.min(...beside.map(({ left }) => left)));
      };
      read();
      document.querySelector('[data-slot="window-nav"] button').click();
      const until = performance.now() + 1200;
      while (performance.now() < until) {
        await drawn();
        read();
      }
      return {
        frames: from.length,
        off: Math.max(...from) - Math.min(...from),
        over: Math.max(...over),
      };
    });
  for (const find of ["shut", "open"]) {
    if (find === "open") {
      await page.getByPlaceholder(/输入消息|Message/).focus();
      await page.keyboard.press("ControlOrMeta+f");
      await expect(page.getByRole("search")).toBeVisible();
    }
    for (const width of [820, 1000, 1300]) {
      await page.setViewportSize({ width, height: 860 });
      await foldSidebar(page, false);
      await page.waitForTimeout(400);
      for (const way of ["folding", "unfolding"]) {
        const { frames, off, over } = await turn();
        const where = `${way} at ${width}, find bar ${find}`;
        expect(frames, where).toBeGreaterThan(10);
        expect.soft(off, `${where}: off the card's edge`).toBeLessThanOrEqual(STILL);
        expect.soft(over, `${where}: over what is beside it`).toBeLessThanOrEqual(STILL);
      }
    }
  }
  // Here the open bar has the title's place beside the open sidebar: the title is back when that is free.
  await page.setViewportSize({ width: 1240, height: 860 });
  await foldSidebar(page, false);
  const block = page.locator("[data-session-toolbar] [data-fold-title]");
  await expect.poll(() => block.evaluate((el) => el.checkVisibility())).toBe(false);
  const { frames, over } = await turn();
  expect(frames, "frames with the title at 1240").toBeGreaterThan(1);
  expect.soft(over, "folding at 1240: over the find bar").toBeLessThanOrEqual(STILL);
});

test("the title bar shows the run's figures wherever they have the room", async ({ page }) => {
  test.setTimeout(300_000);
  await page.addInitScript(standInBridge, "darwin");
  const pages = await shellPages(page, "still_talk", "password123");
  await openShellPage(
    page,
    pages.find(({ name }) => name === "conversation"),
  );
  /** The room from the title to the bar's end, in rem, and whether the figures are shown. */
  const bar = () =>
    page.evaluate(() => {
      const el = [...document.querySelectorAll("[data-session-toolbar]")].find((e) =>
        e.checkVisibility({ visibilityProperty: true }),
      );
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      const end =
        el.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(el).paddingRight);
      const title = el.querySelector("[data-fold-title]").getBoundingClientRect().left;
      const figures = el.querySelector('[data-slot="popover-trigger"] > span:first-child');
      return { room: (end - title) / rem, shown: figures.checkVisibility() };
    });
  const seen = new Set();
  for (const folded of [false, true]) {
    await foldSidebar(page, folded);
    for (let width = 1000; width >= 776; width -= 16) {
      await page.setViewportSize({ width, height: 860 });
      await page.waitForTimeout(400);
      const { room, shown } = await bar();
      expect.soft(shown, `${folded ? "folded" : "open"} at ${width}, ${room} rem`).toBe(room >= 32);
      seen.add(`${folded} ${shown}`);
    }
  }
  // Both answers were seen beside the open sidebar, so the sweep holds the width it is about.
  expect([...seen]).toEqual(expect.arrayContaining(["false true", "false false", "true true"]));
});

test("a card turns into the next one where the grid gets another column, and none crosses another", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await page.addInitScript(standInBridge, "darwin");
  const pages = await shellPages(page, "still_pages", "password123");
  await openShellPage(
    page,
    pages.find(({ name }) => name === "app center"),
  );
  await page.setViewportSize({ width: 900, height: 860 });
  /** Presses the sidebar's button, and again after `turnAt` ms, and reads the cards in every frame. */
  const past = (turnAt) =>
    page.evaluate(async (turnAt) => {
      const press = () => document.querySelector('[data-slot="window-nav"] button').click();
      const grid = document.querySelector('[data-slot="destination-grid"]');
      const cards = () =>
        [...grid.querySelectorAll("li")]
          .map((el) => ({
            name: el.textContent.trim(),
            seen: Number(getComputedStyle(el).opacity),
            at: el.firstElementChild.getBoundingClientRect(),
          }))
          .filter(({ seen, at }) => seen > 0.02 && at.left < innerWidth);
      const rows = () => new Set(cards().map(({ at }) => Math.round(at.top))).size;
      const all = new Set(cards().map(({ name }) => name));
      const [wasRows, crossed, missing] = [rows(), new Set(), new Set()];
      const frame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
      press();
      const start = performance.now();
      let turned = turnAt === undefined;
      let copies = 0;
      while (performance.now() < start + 1200) {
        await frame();
        if (!turned && performance.now() > start + turnAt) {
          turned = true;
          press();
        }
        copies = Math.max(copies, grid.querySelectorAll("[data-fold-copy]").length);
        const now = cards();
        for (const [i, a] of now.entries())
          for (const b of now.slice(i + 1)) {
            const wide = Math.min(a.at.right, b.at.right) - Math.max(a.at.left, b.at.left);
            const high = Math.min(a.at.bottom, b.at.bottom) - Math.max(a.at.top, b.at.top);
            const cell = Math.abs(a.at.left - b.at.left) < 8 && Math.abs(a.at.top - b.at.top) < 8;
            if (wide > 8 && high > 8 && !cell) crossed.add(`${a.name} over ${b.name}`);
          }
        const names = new Set(now.map(({ name }) => name));
        for (const name of all) if (!names.has(name)) missing.add(name);
      }
      const left = grid.querySelectorAll("[data-fold-copy]").length;
      return {
        crossed: [...crossed],
        missing: [...missing],
        copies,
        left,
        rows: [wasRows, rows()],
      };
    }, turnAt);
  for (const [way, folded, turnAt] of [
    ["folding", false],
    ["unfolding", true],
    ["folding, turned back", false, 90],
    ["unfolding, turned back", true, 90],
  ]) {
    await foldSidebar(page, folded);
    await page.waitForTimeout(600);
    const seen = await past(turnAt);
    // Beside the open sidebar the cards take a row more, so the walk holds what it is about.
    if (turnAt === undefined) expect(new Set(seen.rows).size, way).toBe(2);
    expect(seen.copies, way).toBeGreaterThan(0);
    expect.soft(seen, way).toMatchObject({ crossed: [], missing: [], left: 0 });
  }
});
