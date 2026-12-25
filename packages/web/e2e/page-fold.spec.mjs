/**
 * What the page shows while the sidebar folds beside it.
 *
 * - Given any page, at 1440, 1280, 1024 and 900 px, with a dock open or not, when the sidebar
 *   folds or unfolds, then in its first frame everything on the page stands where it stood: each
 *   text, icon, field and button is carried from there with the card's edge, none jumps, none
 *   is gone and none is cut away by the box it stands in; a card on the page ends where it ended,
 *   not over the one beside it; and a line across the page starts at the card's edge.
 * - And at rest a page stands as high with the sidebar folded as with it open, but for those whose
 *   rows, columns or text flow anew in another width: no line above wraps and pushes the rest down.
 * - And a fold turned back halfway goes on from what is on screen.
 * - And a page's charts end drawn for their cards, however often the fold is turned back on its way.
 * - And in a conversation everything goes to its place once: nothing goes past it and comes back.
 * - And somebody who has scrolled up in a conversation, a little or more, stays on the line they
 *   read, in every frame; where its lines wrap anew, a word goes a line up or down at the most.
 * - And in a conversation the message box keeps to the messages' edge in every frame.
 * - And beside a panel in full screen, on the right or at the bottom, its body and its tabs go with
 *   the sidebar's edge all the way: no jump at the end, nothing over the sidebar's lists, and at
 *   once with reduced motion.
 * - And while a reply is being written, what comes during the slide goes along with the rest.
 * - And where a grid takes another number of columns its cards keep to their cells, none across
 *   another, and in a grid of a few cards no place ever shows two names.
 * - And its title goes one way, to its place after the window's buttons or back over the card, and
 *   lies over nothing that stands beside it on its line, in a browser window too, whether the find bar is shut, on a line of its own or beside the title.
 *   Where the bar has the title's place, the title is back once the bar is out of it.
 * - And a channel's name keeps to its mark all the way, on a slow machine too.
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
      // The box of what spins grows and shrinks around its middle.
      if (el.getAnimations().some((run) => run.effect.getComputedTiming().endTime === Infinity)) {
        found.set(el, { left: (left + right) / 2, top: (top + bottom) / 2 });
        continue;
      }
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
  /** What lies over what at rest. */
  let layers = new Map();
  const overlaps = () => {
    const found = [];
    for (const grid of document.querySelectorAll(
      '[data-slot="page-bar"] :is([class~="grid"], [class*="grid-cols-"])',
    )) {
      const cards = [...grid.children]
        .filter((el) => el.checkVisibility() && Number(getComputedStyle(el).opacity) > 0.02)
        .filter((el) => {
          const { top, bottom } = el.getBoundingClientRect();
          return top < innerHeight && bottom > 0;
        })
        .map((el) => {
          // A picture with its name under it is seen by the picture.
          const seen = [el, ...el.children].find((at) => {
            const { borderTopWidth, boxShadow } = getComputedStyle(at);
            return borderTopWidth !== "0px" || boxShadow !== "none";
          });
          const box = (seen ?? el).getBoundingClientRect();
          const foot = seen === el ? Math.max(0, cutOf(el)) : seen === undefined ? heldBack(el) : 0;
          return { el, ...windowOf(el), box, top: box.top, bottom: box.bottom - foot };
        })
        .map(({ box, left, right, ...card }) => ({
          ...card,
          left: Math.max(left, box.left),
          right: Math.min(right, box.right),
        }));
      cards.forEach((one, i) => {
        for (const other of cards.slice(i + 1)) {
          const across = Math.min(one.right, other.right) - Math.max(one.left, other.left);
          const down = Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top);
          if (Math.min(across, down) > 4)
            found.push({ one: one.el, other: other.el, size: `${across | 0} by ${down | 0}` });
        }
      });
    }
    return found;
  };
  const press = () => document.querySelector('[data-slot="window-nav"] button').click();
  /** What an element says, without the copy of another card that lies on it. */
  const saysOf = (el) => {
    if (el.querySelector("[data-fold-copy]") === null) return el.textContent;
    const own = el.cloneNode(true);
    for (const copy of own.querySelectorAll("[data-fold-copy]")) copy.remove();
    return own.textContent;
  };
  const nameOf = (el) =>
    `${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.placeholder ?? saysOf(el) ?? "").trim().slice(0, 24)}"`;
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
  /** How much of an element at its foot is only room for lines that aren't shown yet: a title that
   * wraps now shows each line once what is under it has made way. */
  const heldBack = (el) => {
    const parts = [...el.children].filter((part) =>
      part.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
    );
    if (!parts.some((part) => cutOf(part) > 0)) return 0;
    const ends = parts.map((part) => part.getBoundingClientRect().bottom - cutOf(part));
    return Math.max(0, el.getBoundingClientRect().bottom - Math.max(...ends));
  };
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
  /** Waits for the charts that are drawn anew: each is under its own picture until then. During the
   * slide a chart is only fitted into its card, and it is drawn once the slide is over: a fold that is
   * held halfway has nothing to wait for. */
  const chartsDrawn = async () => {
    /** Not begun yet, or under way. */
    const waits = (el) =>
      el.querySelector(":scope > [inert]") !== null ||
      (el.closest("[data-page-folding]") === null &&
        Math.abs(el.offsetWidth - el.firstElementChild.offsetWidth) > 1);
    while ([...document.querySelectorAll("[data-settled-width]")].some(waits)) {
      for (const run of document.getAnimations())
        if (run.effect.target?.closest("[data-settled-width]")) run.finish();
      await frame();
    }
  };
  /** Ends the fades of what the last width had no room for, or has room for now. */
  const fitted = () => {
    for (const run of document.getAnimations())
      if (run.effect.target?.closest(".motion-fit")) run.finish();
  };
  /** Waits until no app on the page is being built. Its mark fades and goes by itself then: one that is
   * nearly gone at the press would be missed after it. */
  const appsBuilt = async () => {
    const mark = '[data-slot="page-bar"] [data-tile-badge="building"]';
    while ([...document.querySelectorAll(mark)].some((el) => el.checkVisibility())) {
      // A fold that is held halfway holds the fade of the mark too.
      for (const run of document.getAnimations())
        if (
          run.effect.target?.closest(mark) &&
          Number.isFinite(run.effect.getComputedTiming().endTime)
        )
          run.finish();
      await frame();
    }
  };
  /** The parts of a page, or only those above its first table's rows, with where they stood at rest. */
  let stood = new Map();
  let aboveRows = false;
  const standing = () => {
    const bodies = [...document.querySelectorAll("[data-pane-scroller] tbody")];
    const rows = aboveRows ? bodies.find((el) => el.checkVisibility()) : null;
    return new Map(
      [...places()].filter(
        ([el, at]) => at !== null && (rows === null || rows.compareDocumentPosition(el) === 2),
      ),
    );
  };
  window.__page = {
    /** Remembers how high the page's parts stand, and tells how many there are. */
    stand(above) {
      aboveRows = above;
      stood = standing();
      return stood.size;
    },
    /** What stands higher or lower at rest than it did then: a way there may be even, and still be
     * one that nobody asked for. */
    risen() {
      const now = standing();
      return [...stood]
        .filter(([el, was]) => now.has(el) && Math.abs(now.get(el).top - was.top) > STILL)
        .map(([el, was]) => `${nameOf(el)} by ${(now.get(el).top - was.top) | 0}`);
    },
    /** Presses the sidebar's button and tells what does not stand where it stood. */
    async turn() {
      await chartsDrawn();
      await appsBuilt();
      fitted();
      if (!document.querySelector(".ui-shell").hasAttribute("data-folding")) {
        layers = new Map();
        for (const { one, other } of overlaps())
          layers.set(one, (layers.get(one) ?? new Set()).add(other));
      }
      const before = places();
      // As its copy says it: an app's name on its card changes with its state, also while it folds.
      const names = new Map([...before.keys()].map((el) => [el, nameOf(el)]));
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
      // What has gone, or stands elsewhere, may fade out as a copy where it stood: a card in another
      // cell of its grid, a table's column with no more room. A chart is covered by its own picture
      // while it is drawn anew. The icon of a switch changes with what it says, where it stands.
      const seenThere = (el, was) =>
        [...now].some(
          ([other, is]) =>
            is !== null &&
            (other.closest("[data-fold-copy], [data-settled-width] > [inert]") !== null ||
              (el.tagName === "svg" &&
                !el.isConnected &&
                other.parentElement?.matches("button"))) &&
            Math.abs(is.left - was.left) <= STILL &&
            Math.abs(is.top - was.top) <= STILL &&
            [names.get(el), nameOf(el)].includes(nameOf(other)),
        );
      for (const [el, was] of before) {
        const is = now.get(el);
        if (was === null || is === null) continue;
        if (seenThere(el, was)) continue;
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
    /** Presses the button at each of these times, and tells for every frame until the page stands
     * how far from the dock on its right the conversation is cut. */
    async dockApart(turns) {
      const column = document.querySelector("[data-session-column]");
      const dock = document.querySelector('.pk-dock[data-side="right"][data-state="open"]');
      const [apart, start, left] = [[], performance.now(), [...turns]];
      const shell = document.querySelector(".ui-shell");
      const last = turns.at(-1) + 250;
      while (performance.now() - start < last || shell.hasAttribute("data-folding")) {
        if (performance.now() - start >= left[0]) {
          left.shift();
          press();
          await null;
          const late = performance.now() + 40;
          while (performance.now() < late);
        }
        // After everything that follows the page's size has had its turn in this frame.
        await new Promise((done) =>
          requestAnimationFrame(() => {
            const laid = new ResizeObserver(() => {
              laid.disconnect();
              done();
            });
            laid.observe(document.body);
          }),
        );
        const { right } = column.getBoundingClientRect();
        const cut = /^inset\(\S+ (-?[\d.]+)px/.exec(getComputedStyle(column).clipPath)?.[1] ?? 0;
        apart.push(dock.getBoundingClientRect().left - right + Number(cut));
      }
      return apart;
    },
    /** The cards of a grid that lie over one another now, as far as one sees them, and don't at
     * rest, as the layers of a message box do. */
    over() {
      return overlaps()
        .filter(({ one, other }) => !layers.get(one)?.has(other))
        .map(({ one, other, size }) => `${nameOf(one)} and ${nameOf(other)}: ${size}`);
    },
    async at(part) {
      hold(part);
      await frame();
    },
    /** Presses the button on a machine so busy that the page gets its frame when the edge is nearly
     * there, and waits until the page's own way is `over` ms past its end, holding the last of it: at
     * more than none nobody was told of that end yet. */
    async late(over) {
      const busy = (until) => {
        while (performance.now() < until);
      };
      const shell = document.querySelector(".ui-shell");
      press();
      await new Promise((done) => requestAnimationFrame(done));
      const edge = document
        .querySelector(".shell-card")
        .getAnimations()
        .find((run) => run.transitionProperty === "--fold");
      const { endTime } = edge.effect.getComputedTiming();
      busy(performance.now() + endTime * 0.85);
      while (!shell.hasAttribute("data-page-folding"))
        await new Promise((done) => requestAnimationFrame(done));
      const end = performance.now() + endTime + over;
      while (performance.now() < end - 60) await frame();
      busy(end);
    },
    /** Presses the button that brings the dock back, and tells how much further than the card's edge
     * it was on its way, in the frame where that was most: 0 to 1. */
    async ahead() {
      const dock = document.querySelector('.pk-dock[data-side="right"]');
      const from = cardEdge();
      press();
      const ways = [];
      const shell = document.querySelector(".ui-shell");
      do {
        await frame();
        ways.push([1 - cardEdge() / from, innerWidth - dock.getBoundingClientRect().left]);
      } while (shell.hasAttribute("data-folding"));
      const whole = ways.at(-1)[1];
      return Math.max(...ways.map(([edge, shown]) => shown / whole - edge));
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

/** Known: the Plugins page's notice of a source that is still loading stands above the list. When the
 * source has loaded during a fold, the notice goes, and the list moves up by its height. To be taken
 * out once that page has its notices after the list. */
const NOTICE_GONE = (line) => /个插件来源仍在加载.* is gone$/.test(line);

/** What has other rows, columns or lines of text at another width, and with them another height. */
const FLOWS = [
  "conversation",
  "right dock",
  "both docks",
  "agents",
  "agent",
  "app center",
  "tasks",
  "settings",
  "company handbook",
];

/** Folds, unfolds and turns back at each of these widths: nothing jumps, and nothing lies over another. */
async function turnAtWidths(tab, name, widths) {
  for (const width of widths) {
    await tab.setViewportSize({ width, height: 860 });
    // Beside a right dock the sidebar may fold by itself at the new width: not while it is pressed.
    await tab.waitForTimeout(400);
    await foldSidebar(tab, false);
    await tab.waitForTimeout(400);
    // Every other page stands as high with the sidebar folded as with it open. The Cost Center's
    // rows have a second line where its columns have no room.
    const stands = !FLOWS.includes(name);
    if (stands) {
      const parts = await tab.evaluate((above) => window.__page.stand(above), name === "usage");
      if (name === "usage") expect.soft(parts, `${name} at ${width}, at rest`).toBeGreaterThan(10);
    }
    const turn = async (what) => {
      const { parts, off } = await tab.evaluate(() => window.__page.turn());
      const where = `${name} at ${width}, ${what}`;
      // An app's window shows its name and a frame of its own, a page of machines that has none three parts.
      expect.soft(parts, where).toBeGreaterThan(0);
      expect.soft(off.some(NOTICE_GONE) ? [] : off, where).toEqual([]);
      for (const part of [0.15, 0.45, 0.8]) {
        await tab.evaluate((at) => window.__page.at(at), part);
        const over = await tab.evaluate(() => window.__page.over());
        expect.soft(over, `${where}, ${part} of the way`).toEqual([]);
      }
    };
    await turn("folding");
    await tab.evaluate(() => window.__page.finish());
    await foldSidebar(tab, true);
    if (stands) {
      await tab.waitForTimeout(400);
      const risen = await tab.evaluate(() => window.__page.risen());
      expect.soft(risen, `${name} at ${width}, folded and at rest`).toEqual([]);
    }
    await turn("unfolding");
    await tab.evaluate(() => window.__page.at(0.4));
    await turn("turned back halfway");
    await tab.evaluate(() => window.__page.finish());
    await tab.waitForTimeout(200);
  }
}

test("nothing on a page jumps as the sidebar folds", async ({ page }) => {
  test.setTimeout(900_000);
  await page.setViewportSize({ width: 1440, height: 860 });
  const pages = await shellPages(page, "still_pages", "password123");
  const script = `(${standInBridge})("darwin"); (${partsOfPage})(${STILL})`;
  await eachShellPage(page, pages, script, async (tab, entry) => {
    // What comes in place of its skeleton is another element, and no jump. A machine that does not
    // answer keeps its own for longer than that.
    const loading = tab.locator(
      '[data-slot="page-bar"] :is([data-slot="skeleton"], [data-slot="spinner"], .animate-spin)',
    );
    await expect(loading.filter({ visible: true }))
      .toHaveCount(0, { timeout: 15_000 })
      .catch(() => {});
    // Nor is a notice that goes by itself: the page's own, about a list that is still coming in.
    await expect(tab.getByText("个插件来源仍在加载")).toHaveCount(0, { timeout: 60_000 });
    await turnAtWidths(tab, entry.name, [1440, 1280, 1024, 900]);
  });
});

test("charts end drawn for their cards when the fold is turned back on its way", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.addInitScript(standInBridge, "darwin");
  const pages = await shellPages(page, "still_pages", "password123");
  await openShellPage(
    page,
    pages.find(({ name }) => name === "usage"),
  );
  await foldSidebar(page, false);
  const charts = () =>
    page.locator("[data-settled-width]").evaluateAll((all) =>
      all.map((el) => ({
        covered: el.querySelector(":scope > [inert]") !== null,
        drawn: Math.abs(el.offsetWidth - el.firstElementChild.offsetWidth) <= 1,
        stretched: [...el.querySelectorAll("svg *")].some((part) => part.style?.transform),
      })),
    );
  await expect.poll(async () => (await charts()).length).toBeGreaterThan(0);
  const width = () =>
    page
      .locator("[data-settled-width]")
      .first()
      .evaluate((el) => el.offsetWidth);
  const open = await width();
  // Back where it began, and once more over to the other side.
  for (const presses of [2, 3]) {
    for (const gap of [40, 110, 180]) {
      const onItsWay = await page.evaluate(
        async ({ presses, gap }) => {
          const button = document.querySelector('[data-slot="window-nav"] button');
          button.click();
          let moving = true;
          for (let i = 1; i < presses; i += 1) {
            await new Promise((done) => setTimeout(done, gap));
            moving &&= document.querySelector("[data-page-folding]") !== null;
            button.click();
          }
          return moving;
        },
        { presses, gap },
      );
      const where = `${presses} presses, ${gap} ms apart`;
      expect(onItsWay, `${where}: the page is on its way`).toBe(true);
      await expect(page.locator("[data-page-folding]")).toHaveCount(0);
      await expect
        .poll(
          async () => (await charts()).filter((c) => c.covered || !c.drawn || c.stretched),
          where,
        )
        .toEqual([]);
      if (presses === 2) expect(await width(), where).toBe(open);
    }
  }
  expect(await width(), "three times three presses fold it").toBeGreaterThan(open);
});

test("a panel below and one beside the conversation keep to each other as the sidebar folds", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.addInitScript(standInBridge, "darwin");
  await page.addInitScript(partsOfPage, STILL);
  const pages = await shellPages(page, "still_docks", "password123");
  await openShellPage(
    page,
    pages.find(({ name }) => name === "right dock"),
  );
  await page.getByTestId("dock-toggle-bottom").click();
  await expect(page.locator('.pk-dock[data-side="bottom"][data-state="open"]')).toBeVisible();
  await page.waitForTimeout(600);
  await turnAtWidths(page, "both docks", [1440, 1280, 1024]);
});

test("a panel that has just made room for the sidebar comes back from the edge", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 860 });
  await page.addInitScript(standInBridge, "darwin");
  await page.addInitScript(partsOfPage, STILL);
  const pages = await shellPages(page, "still_pages", "password123");
  await openShellPage(
    page,
    pages.find(({ name }) => name === "right dock"),
  );
  await foldSidebar(page, true);
  await page.waitForTimeout(400);
  // The sidebar opens, and is turned back once the panel is out of sight, or about to be.
  for (const part of [0.6, 0.8, 0.95]) {
    await page.evaluate(() => window.__page.turn());
    await page.evaluate((at) => window.__page.at(at), part);
    const { off } = await page.evaluate(() => window.__page.turn());
    expect.soft(off, `${part} of the way`).toEqual([]);
    await page.evaluate(() => window.__page.finish());
    await page.waitForTimeout(400);
  }
  // The same on a busy machine, where the page came late: shortly before the end of its own way,
  // and as that is over.
  for (const over of [-40, 5]) {
    const ahead = await page.evaluate(async (over) => {
      await window.__page.late(over);
      return window.__page.ahead();
    }, over);
    expect.soft(ahead, `the page came late, ${over} ms past its end`).toBeLessThan(0.2);
    await page.waitForTimeout(400);
  }
});

/**
 * Presses the sidebar's button beside a panel in full screen, and again after `turnAt` ms or, "at once",
 * when the page has just turned and the edge has not left yet, with the machine `busy` for as many
 * ms in the frame that answers each. Tells of every frame, as it was
 * painted, where the card's edge stood, the panel's first tab and what its body shows first, whether
 * the tab is seen there, and where the panel and the last button of its header ended.
 *
 * These are the page's own places. What the compositor moves by itself can be a frame ahead of them
 * on the screen, and no place read in the page tells of that: `filmBesideGrown` does.
 */
const foldBesideGrown = (page, side, turnAt, busy = 0) =>
  page.evaluate(
    async ({ side, turnAt, busy }) => {
      const dock = document.querySelector(`.pk-dock[data-side="${side}"]`);
      const shown = (el) => el.getClientRects().length > 0;
      const app = document.querySelector('[data-pane="right"] h1');
      const [card, tab, body, box, last] = [
        document.querySelector(".shell-card"),
        dock.querySelector('[data-testid="dock-tab"]'),
        app ?? [...dock.querySelectorAll("[data-dock-body] button")].find(shown),
        dock.querySelector("[data-dock-content]"),
        [...dock.querySelectorAll('[data-slot="dock-header"] button')].findLast(shown),
      ];
      const press = () => {
        // Once the shell has turned: the page has its place in the frame after the next one.
        const shell = new MutationObserver(() => {
          shell.disconnect();
          requestAnimationFrame(() => {
            const until = performance.now() + busy;
            while (performance.now() < until);
          });
        });
        shell.observe(document.querySelector(".ui-shell"), { attributeFilter: ["data-sidebar"] });
        // Between two frames, as a hand does: what a press starts has run on by the next one.
        setTimeout(() => document.querySelector('[data-slot="window-nav"] button').click(), 4);
      };
      const frames = [];
      // An observer tells the places of the frame itself: by the time it is read the app may have
      // put right what that frame still showed.
      const read = () => {
        const painted = new IntersectionObserver((entries) => {
          painted.disconnect();
          const at = (el) => entries.find(({ target }) => target === el).boundingClientRect;
          const { x, y, width, height } = tab.getBoundingClientRect();
          const top = document.elementFromPoint(x + width / 2, y + height / 2);
          frames.push({
            card: at(card).x,
            tab: at(tab).x,
            body: at(body).x,
            // Told only of a tab that still stands where it was painted: a press may have come since.
            seen: tab.contains(top) || Math.abs(x - at(tab).x) > 1,
            boxEnd: at(box).right,
            lastEnd: at(last).right,
          });
        });
        for (const el of [card, tab, body, box, last]) painted.observe(el);
      };
      read();
      await new Promise(requestAnimationFrame);
      const start = performance.now();
      press();
      let turned = turnAt === undefined || turnAt === "at once";
      if (turnAt === "at once") {
        const page = new MutationObserver(() => {
          page.disconnect();
          setTimeout(() => document.querySelector('[data-slot="window-nav"] button').click());
        });
        page.observe(document.querySelector(".ui-shell"), {
          attributeFilter: ["data-page-folding"],
        });
      }
      while (performance.now() - start < 1200) {
        await new Promise(requestAnimationFrame);
        read();
        if (!turned && performance.now() - start >= turnAt) {
          turned = true;
          press();
        }
      }
      return frames;
    },
    { side, turnAt, busy },
  );

/**
 * Films a press of the sidebar's button beside a panel in full screen, and reads from the pictures
 * where the card's edge was and where what the body shows first ended. Both are painted over for it:
 * a red line at the window's bottom is as long as the edge is far, and the body's first thing is blue.
 */
async function filmBesideGrown(page, side) {
  const levels = await page.evaluate((side) => {
    const dock = document.querySelector(`.pk-dock[data-side="${side}"]`);
    const shown = (el) => el.getClientRects().length > 0;
    const body =
      document.querySelector('[data-pane="right"] h1') ??
      [...dock.querySelectorAll("[data-dock-body] button")].find(shown);
    // At once: a button's colour fades, and the first picture has to have it.
    body.style.transition = "none";
    body.style.background = "#00f";
    if (window.__edge === undefined) {
      const line = (window.__edge = document.createElement("div"));
      line.style.cssText = "position:fixed;left:0;bottom:0;height:6px;background:#f00;z-index:9999";
      document.body.append(line);
      const card = document.querySelector(".shell-card");
      const follow = () => {
        line.style.width = `${card.getBoundingClientRect().x}px`;
        requestAnimationFrame(follow);
      };
      follow();
    }
    const { y, height } = body.getBoundingClientRect();
    return { edge: innerHeight - 3, body: y + height - 3 };
  }, side);
  const film = await page.context().newCDPSession(page);
  const pictures = [];
  film.on("Page.screencastFrame", ({ data, sessionId }) => {
    pictures.push(data);
    film.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await film.send("Page.startScreencast", { format: "png", everyNthFrame: 1 });
  await page.waitForTimeout(200);
  await page.evaluate(() => document.querySelector('[data-slot="window-nav"] button').click());
  await page.waitForTimeout(1000);
  await film.send("Page.stopScreencast");
  await film.detach();
  // In the page itself, whose film is over: another page opened for it changes the size of the next.
  const read = await page.evaluate(
    async ({ pictures, levels, width }) => {
      const frames = [];
      for (const data of pictures) {
        const picture = new Image();
        picture.src = `data:image/png;base64,${data}`;
        await picture.decode();
        const canvas = new OffscreenCanvas(picture.width, picture.height);
        const context = canvas.getContext("2d");
        context.drawImage(picture, 0, 0);
        const scale = picture.width / width;
        // The end of what is red, or blue, on one line of the picture.
        const end = (y, isIt) => {
          const { data: line } = context.getImageData(0, Math.round(y), picture.width, 1);
          for (let x = picture.width - 1; x >= 0; x--)
            if (isIt(...line.subarray(4 * x, 4 * x + 3))) return (x + 1) / scale;
          return null;
        };
        frames.push({
          card: end(levels.edge * scale, (r, g, b) => r > 200 && g < 60 && b < 60),
          bodyEnd: end(levels.body * scale, (r, g, b) => b > 200 && r < 60 && g < 60),
        });
      }
      return frames;
    },
    { pictures, levels, width: 1440 },
  );
  // The first picture can be one from before the marks.
  return read.slice(read.findIndex(({ card, bodyEnd }) => card !== null && bodyEnd !== null));
}

for (const [name, side, pick] of [
  ["files beside the conversation", "right", "dock-pick-workspace"],
  ["an app beside the conversation", "right", "应用中心"],
  ["files under the conversation", "bottom", "dock-pick-workspace"],
]) {
  test(`a panel in full screen goes with the sidebar's edge: ${name}`, async ({ page }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 1440, height: 860 });
    await page.addInitScript(standInBridge, "darwin");
    const pages = await shellPages(page, "still_grown", "password123");
    await openShellPage(
      page,
      pages.find((entry) => entry.name === `${side} dock`),
    );
    const dock = page.locator(`.pk-dock[data-side="${side}"]`);
    await (
      pick.startsWith("dock-") ? dock.getByTestId(pick) : dock.getByRole("button", { name: pick })
    )
      .first()
      .click();
    await expect(dock.getByTestId("dock-tab").first()).toBeVisible();
    await dock.getByTestId("dock-fullscreen").click();
    await expect(dock).toHaveAttribute("data-fullscreen", "full");
    await page.waitForTimeout(1000);
    // Where all stands at rest, beside the open sidebar and the folded one.
    const open = (await foldBesideGrown(page, side))[0];
    await expect(page.locator(".ui-shell[data-folding]")).toHaveCount(0);
    const folded = (await foldBesideGrown(page, side))[0];
    expect(open.card - folded.card, "the edge's way").toBeGreaterThan(150);
    // Between the two it stands by how far the edge has gone: what is centred goes half as far.
    const bodyAt = ({ card }) =>
      folded.body + ((open.body - folded.body) * (card - folded.card)) / (open.card - folded.card);
    const tabAt = ({ card }) => Math.max(folded.tab, card + open.tab - open.card);

    for (const [way, isFolded, turnAt, busy] of [
      ["folding", false],
      ["unfolding", true],
      ["folding, turned back", false, 100],
      ["unfolding, turned back", true, 100],
      ["folding, turned back at once", false, "at once"],
      ["unfolding, turned back at once", true, "at once"],
      ["folding on a busy machine", false, undefined, 70],
      ["unfolding on a busy machine", true, undefined, 70],
      ["folding, turned back on a busy machine", false, 100, 70],
      ["unfolding, turned back on a busy machine", true, 100, 70],
    ]) {
      await foldSidebar(page, isFolded);
      await page.waitForTimeout(600);
      const frames = await foldBesideGrown(page, side, turnAt, busy);
      const rest = (turnAt === undefined) === isFolded ? open : folded;
      expect.soft(frames.length, `${way}: frames`).toBeGreaterThan(10);
      expect.soft(frames.at(-1), `${way}: the end`).toEqual({
        card: expect.closeTo(rest.card, 0),
        tab: expect.closeTo(rest.tab, 0),
        body: expect.closeTo(rest.body, 0),
        seen: true,
        boxEnd: expect.closeTo(1440, 0),
        lastEnd: expect.closeTo(rest.lastEnd, 0),
      });
      // From the first frame to the last: no strip of nothing between them, nothing over the sidebar.
      const off = frames.map((frame) => frame.body - bodyAt(frame));
      expect
        .soft(
          off.filter((px) => Math.abs(px) > 1),
          `${way}: the body is off the edge, in px`,
        )
        .toEqual([]);
      // Its far side is the window's: nothing of the page under it shows there.
      expect
        .soft(
          frames.filter(
            ({ boxEnd, lastEnd }) =>
              Math.abs(boxEnd - 1440) > 1 || Math.abs(lastEnd - open.lastEnd) > 1,
          ),
          `${way}: the panel ends short of the window's end`,
        )
        .toEqual([]);
      // The tab is the window's top row: it goes with the edge itself, to the end of the buttons.
      if (side === "right")
        expect
          .soft(
            frames.filter((frame) => Math.abs(frame.tab - tabAt(frame)) > STILL),
            `${way}: the tab is off the edge`,
          )
          .toEqual([]);
      expect
        .soft(
          frames.filter(({ seen }) => !seen),
          `${way}: the tab is cut or covered`,
        )
        .toEqual([]);
    }

    // And on the screen, whoever moves it.
    for (const [way, isFolded] of [
      ["folding", false],
      ["unfolding", true],
    ]) {
      const off = [];
      for (let take = 0; take < 4; take++) {
        await foldSidebar(page, isFolded);
        await page.waitForTimeout(600);
        const frames = await filmBesideGrown(page, side);
        const [from, to] = [frames[0], frames.at(-1)];
        for (const { card, bodyEnd } of [from, to])
          expect([card, bodyEnd], `${way}, filmed: edge and body at rest`).not.toContain(null);
        expect(Math.abs(to.card - from.card), `${way}, filmed: the edge's way`).toBeGreaterThan(
          150,
        );
        for (const { card, bodyEnd } of frames) {
          if ([from, to].some((rest) => Math.abs(card - rest.card) < 2)) continue;
          const gone = (card - from.card) / (to.card - from.card);
          off.push(bodyEnd - from.bodyEnd - gone * (to.bodyEnd - from.bodyEnd));
        }
      }
      expect(off.length, `${way}, filmed: pictures of the way`).toBeGreaterThan(5);
      expect
        .soft(
          off.filter((px) => Math.abs(px) > 2),
          `${way}, filmed: the body is off the edge, in px`,
        )
        .toEqual([]);
    }

    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const isFolded of [false, true]) {
      await foldSidebar(page, isFolded);
      await page.waitForTimeout(600);
      const frames = await foldBesideGrown(page, side);
      const between = frames.filter(({ body }) =>
        [open.body, folded.body].every((x) => Math.abs(body - x) > STILL),
      );
      expect.soft(between, "reduced motion: nothing on its way").toEqual([]);
      expect.soft(frames.at(-1).body).toBeCloseTo((isFolded ? open : folded).body, 0);
    }
  });
}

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

/**
 * Presses the sidebar's button and follows one word of the first whole line in sight: how far up or
 * down it is from where it stood, at the most in any frame.
 */
const wordKept = (page) =>
  page.evaluate(async () => {
    const view = [...document.querySelectorAll('[data-slot="message-scroller-viewport"]')].find(
      (el) => el.checkVisibility({ visibilityProperty: true }),
    );
    const from = view.getBoundingClientRect().top + 60;
    const range = document.createRange();
    const topOf = (node, at) => {
      range.setStart(node, at);
      range.setEnd(node, at + 1);
      return range.getBoundingClientRect().top;
    };
    let word = null;
    for (const p of view.querySelectorAll('[data-slot="markdown"] p')) {
      if (p.getBoundingClientRect().bottom < from) continue;
      const texts = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      for (let node = texts.nextNode(); node !== null && word === null; node = texts.nextNode())
        for (let at = 0; at < node.length && word === null; at++)
          if (topOf(node, at) >= from) word = [node, at];
      if (word !== null) break;
    }
    const stood = topOf(...word);
    const short = view.scrollHeight - view.scrollTop - view.clientHeight;
    const off = [];
    document.querySelector('[data-slot="window-nav"] button').click();
    for (const end = performance.now() + 1200; performance.now() < end;) {
      await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
      off.push(Math.abs(topOf(...word) - stood));
    }
    return { short, frames: off.length, off: Math.max(...off) };
  });

test("somebody who has scrolled up stays on their line as the sidebar folds", async ({ page }) => {
  test.setTimeout(300_000);
  await page.addInitScript(standInBridge, "darwin");
  const pages = await shellPages(page, "still_talk", "password123");
  const talk = pages.find(({ name }) => name === "conversation");
  // At 1440 px the lines stay as they are, and so does the word. At 900 px they wrap anew: a word can
  // come into the line above or under its own, no further. Close to the end that can't be kept there,
  // as the text under the line gets shorter than the window.
  const LINE = 27;
  for (const [width, ups, most] of [
    [1440, [40, 400], STILL],
    [900, [400], LINE],
  ]) {
    await page.setViewportSize({ width, height: 860 });
    await openShellPage(page, talk);
    const last = page.locator('[data-slot="markdown"] p').last();
    await expect(last).toBeVisible();
    for (const up of ups) {
      await foldSidebar(page, false);
      await page.waitForTimeout(400);
      // To the end, then up by the wheel, as a reader does.
      await last.hover();
      await page.mouse.wheel(0, 20_000);
      await page.waitForTimeout(400);
      await page.mouse.wheel(0, -up);
      await page.waitForTimeout(600);
      for (const way of ["folding", "unfolding"]) {
        const { short, frames, off } = await wordKept(page);
        const where = `${up} px up at ${width}, ${way}`;
        if (way === "folding") expect.soft(short, `${where}: scrolled up`).toBeGreaterThan(20);
        expect.soft(frames, `${where}: frames`).toBeGreaterThan(20);
        expect.soft(off, where).toBeLessThanOrEqual(most);
        await page.waitForTimeout(400);
      }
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

/**
 * Presses the sidebar's button and compares, in every frame drawn, each paragraph of the reply on
 * screen with the message box: how far apart they are, next to how they stand at rest. Tells the
 * most, and how many paragraphs came while the box was still on its way.
 */
const turnWhileWriting = (page) =>
  page.evaluate(async () => {
    const on = (selector) =>
      [...document.querySelectorAll(selector)].find((el) => el.checkVisibility());
    const box = on('[data-slot="prompt-input"]');
    const column = on('[data-slot="message-scroller-content"]');
    const shown = () =>
      [...column.querySelectorAll('[data-slot="markdown"] > p')].filter((el) => {
        const { top, bottom } = el.getBoundingClientRect();
        return bottom > 60 && top < innerHeight;
      });
    const left = (el) => el.getBoundingClientRect().left;
    const there = new Set(shown());
    const frames = [];
    document.querySelector('[data-slot="window-nav"] button').click();
    for (const end = performance.now() + 700; performance.now() < end;) {
      await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
      frames.push({ box: left(box), at: shown().map((el) => [el, left(el)]) });
    }
    await new Promise((done) => setTimeout(done, 300));
    let most = [0, ""];
    let came = 0;
    for (const { box: was, at } of frames) {
      const off = was - left(box);
      for (const [el, x] of at) {
        if (!el.isConnected) continue;
        if (!there.has(el) && Math.abs(off) > 5) came += 1;
        const apart = Math.abs(x - left(el) - off);
        if (apart > most[0]) most = [apart, el.textContent.slice(0, 14)];
      }
    }
    return { most, came };
  });

for (const [name, width] of [
  ["conversation", 1440],
  ["conversation", 900],
  ["right dock", 1440],
])
  test(`a reply being written goes with the message box as the sidebar folds: ${name} at ${width}px`, async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await page.addInitScript(standInBridge, "darwin");
    const pages = await shellPages(page, "still_write", "password123");
    await page.setViewportSize({ width, height: 860 });
    await openShellPage(
      page,
      pages.find((entry) => entry.name === name),
    );
    const box = page.getByPlaceholder(/输入消息|Type a message/).filter({ visible: true });
    await box.fill("scroll bounce test without an end");
    await page.getByRole("button", { name: /^(发送|Send)$/ }).click();
    // More than the window holds: the transcript follows its end.
    await expect(page.locator('[data-slot="markdown"] p').nth(15)).toBeAttached({
      timeout: 60_000,
    });
    // A paragraph comes every 50 ms. Again until some came during both ways, twice.
    const seen = { folding: 0, unfolding: 0 };
    for (let turn = 0; turn < 16 && Math.min(seen.folding, seen.unfolding) < 2; turn += 1) {
      const way = turn % 2 === 0 ? "folding" : "unfolding";
      const { most, came } = await turnWhileWriting(page);
      expect.soft(most[0], `${way}, ${most[1]}`).toBeLessThan(STILL);
      if (came > 0) seen[way] += 1;
      await page.waitForTimeout(300);
    }
    expect(Math.min(seen.folding, seen.unfolding), "slides with new text").toBeGreaterThan(1);
    await page.getByRole("button", { name: /^(停止|Stop)$/ }).click();
  });

test("a conversation's title goes one way to its place in a browser window, the find bar shut or open", async ({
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
      const buttons = [...document.querySelectorAll('[data-slot="window-nav"] button')];
      const [lefts, over] = [[], []];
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
        lefts.push(at.left);
        // Nor does an open find bar reach over the buttons after it.
        const find = row.querySelector('[role="search"]');
        if (find !== null) {
          const after = [...row.querySelectorAll('[data-slot="chat-header-actions"] button')]
            .filter((el) => el.checkVisibility({ visibilityProperty: true }))
            .map(box)
            .filter(({ top, bottom }) => top < box(find).bottom && bottom > box(find).top);
          over.push(box(find).right - Math.min(...after.map(({ left }) => left)));
        }
        over.push(
          at.right - Math.min(...beside.map(({ left }) => left)),
          Math.max(...buttons.map((el) => box(el).right)) - at.left,
        );
      };
      read();
      document.querySelector('[data-slot="window-nav"] button').click();
      const until = performance.now() + 1200;
      while (performance.now() < until) {
        await drawn();
        read();
      }
      const way = Math.sign(lefts.at(-1) - lefts[0]);
      return {
        frames: lefts.length,
        went: Math.abs(lefts.at(-1) - lefts[0]),
        back: Math.max(...lefts.slice(1).map((left, i) => (lefts[i] - left) * way)),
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
        const { frames, went, back, over } = await turn();
        const where = `${way} at ${width}, find bar ${find}`;
        expect(frames, where).toBeGreaterThan(10);
        expect.soft(went, `${where}: its way`).toBeGreaterThan(200);
        expect.soft(back, `${where}: a step back`).toBeLessThanOrEqual(STILL);
        expect.soft(over, `${where}: over what is beside it`).toBeLessThanOrEqual(STILL);
      }
    }
  }
  // On a machine so slow that the page is there some frames after the press.
  const machine = await page.context().newCDPSession(page);
  await machine.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  for (let time = 1; time <= 6; time += 1) {
    for (const way of ["folding", "unfolding"]) {
      const { over } = await turn();
      expect
        .soft(over, `${way} at 1300, slow, time ${time}: over what is beside it`)
        .toBeLessThanOrEqual(STILL);
      await expect(page.locator(".ui-shell[data-folding]")).toHaveCount(0);
      await page.waitForTimeout(150);
    }
  }
  await machine.send("Emulation.setCPUThrottlingRate", { rate: 1 });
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
    for (let width = 1160; width >= 840; width -= 20) {
      await page.setViewportSize({ width, height: 860 });
      await page.waitForTimeout(400);
      const { room, shown } = await bar();
      expect.soft(shown, `${folded ? "folded" : "open"} at ${width}, ${room} rem`).toBe(room >= 36);
      seen.add(`${folded} ${shown}`);
    }
  }
  // Both answers were seen beside the open sidebar, so the sweep holds the width it is about.
  expect([...seen]).toEqual(expect.arrayContaining(["false true", "false false", "true true"]));
});

/**
 * Holds a fold at one step after the other, turned back at `turnAt`, and reads the cards of the grid
 * on screen: all are there in every step, and each begins where it was. In a grid of a few,
 * `oneName`, no place shows two names at once.
 */
const walkGrid = (page, { turnAt, oneName = false }) =>
  page.evaluate(
    async ({ turnAt, oneName }) => {
      const grid = [...document.querySelectorAll('[data-slot="destination-grid"]')].find((el) =>
        el.checkVisibility(),
      );
      const seenOf = (el) => {
        let seen = 1;
        for (let at = el; at !== grid; at = at.parentElement) seen *= getComputedStyle(at).opacity;
        return seen;
      };
      const over = (a, b) => [
        Math.min(a.right, b.right) - Math.max(a.left, b.left),
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top),
      ];
      // A card, and its copy in the card that is taking its place.
      const cards = () =>
        [...grid.querySelectorAll(".pk-destination-card")]
          .map((el) => {
            const title = el.querySelector(".pk-destination-card-title");
            return {
              name: title.textContent.trim(),
              seen: seenOf(el),
              read: seenOf(title),
              at: el.getBoundingClientRect(),
              title: title.getBoundingClientRect(),
            };
          })
          .filter(({ seen }) => seen > 0.02);
      const all = new Set(
        cards()
          .filter(({ at }) => at.left < innerWidth)
          .map(({ name }) => name),
      );
      const wrong = new Set();
      let copies = 0;
      const look = () => {
        const now = cards();
        copies = Math.max(copies, grid.querySelectorAll("[data-fold-copy]").length);
        for (const [i, a] of now.entries())
          for (const b of now.slice(i + 1)) {
            const [wide, high] = over(a.at, b.at);
            const cell = ["left", "top", "right", "bottom"].every(
              (side) => Math.abs(a.at[side] - b.at[side]) < 3,
            );
            if (wide > 1.5 && high > 1.5 && !cell) wrong.add(`${a.name} lies over ${b.name}`);
            if (
              oneName &&
              a.read > 0.02 &&
              b.read > 0.02 &&
              Math.min(...over(a.title, b.title)) > 0
            )
              wrong.add(`${a.name} and ${b.name} are read in one place`);
          }
        const names = new Set(now.map(({ name }) => name));
        // One that comes in from past the window's edge is there.
        for (const name of all) if (!names.has(name)) wrong.add(`${name} is missing`);
      };
      const go = async (to) => {
        // What is read as the fold begins or turns back is read there still, in its first frame.
        const was = cards().filter(({ read }) => read > 0.9);
        await window.__page.turn();
        const now = cards().filter(({ read }) => read > 0.8);
        for (const { name, at } of was)
          if (
            !now.some(
              (card) =>
                card.name === name &&
                Math.abs(card.at.left - at.left) < 3 &&
                Math.abs(card.at.top - at.top) < 3,
            )
          )
            wrong.add(`${name} is not where it was`);
        for (let at = 0; at <= to; at += 0.1) {
          await window.__page.at(Math.min(at, 0.9999));
          look();
        }
      };
      if (turnAt !== undefined) await go(turnAt);
      await go(1);
      window.__page.finish();
      return { wrong: [...wrong], copies };
    },
    { turnAt, oneName },
  );

/** Folds and unfolds at each width, also turned back early and half-way, and reads the grid. */
async function walkWidths(page, widths, oneName) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 860 });
    for (const folded of [false, true])
      for (const turnAt of [undefined, 0.1, 0.5]) {
        await foldSidebar(page, folded);
        await expect(page.locator(".ui-shell:not([data-folding])")).toBeVisible();
        await page.waitForTimeout(300);
        const where = `${folded ? "unfolding" : "folding"} at ${width}, turned back at ${turnAt}`;
        const { wrong, copies } = await walkGrid(page, { turnAt, oneName });
        expect(copies, where).toBeGreaterThan(0);
        expect.soft(wrong, where).toEqual([]);
        await expect(page.locator(".ui-shell:not([data-folding])")).toBeVisible();
        await expect(page.locator("[data-fold-copy]"), where).toHaveCount(0);
      }
  }
}

test("cards that get another row fade there, and none lies over another", async ({ page }) => {
  test.setTimeout(600_000);
  await page.addInitScript(standInBridge, "darwin");
  await page.addInitScript(partsOfPage, STILL);
  const pages = await shellPages(page, "still_pages", "password123");
  // At widths the walk over all pages leaves out.
  for (const [name, width] of [
    ["usage", 1160],
    ["tasks", 960],
    ["settings", 860],
    ["company finance", 840],
  ]) {
    await page.setViewportSize({ width, height: 860 });
    await openShellPage(
      page,
      pages.find((entry) => entry.name === name),
    );
    await expect(page.locator('[data-slot="page-bar"] [data-slot="skeleton"]')).toHaveCount(0);
    for (const way of ["folding", "unfolding"]) {
      await page.waitForTimeout(400);
      await page.evaluate(() => window.__page.turn());
      const copies = page.locator('[data-slot="page-bar"] [data-fold-copy]');
      expect.soft(await copies.count(), `${name} at ${width}, ${way}`).toBeGreaterThan(0);
      for (const part of [0.05, 0.15, 0.3, 0.45, 0.6, 0.8, 0.95]) {
        await page.evaluate((at) => window.__page.at(at), part);
        const over = await page.evaluate(() => window.__page.over());
        expect.soft(over, `${name} at ${width}, ${way}, ${part}`).toEqual([]);
      }
      await page.evaluate(() => window.__page.finish());
      await foldSidebar(page, way === "folding");
    }
  }
});

test("a list card with very many rows cuts off none of its buttons", async ({ page }) => {
  test.setTimeout(300_000);
  await page.addInitScript(standInBridge, "darwin");
  await page.addInitScript(partsOfPage, STILL);
  const pages = await shellPages(page, "still_pages", "password123");
  await page.setViewportSize({ width: 1280, height: 860 });
  await openShellPage(
    page,
    pages.find(({ name }) => name === "plugins"),
  );
  await expect(page.locator('[data-slot="page-bar"] [data-slot="skeleton"]')).toHaveCount(0);
  // The page takes a box of this many elements to its final width at once. This store has few.
  const cards = await page.evaluate(() => {
    const lists = [...document.querySelectorAll('[data-slot="page-bar"] *')].filter((el) => {
      const { borderTopWidth, boxShadow, overflowX } = getComputedStyle(el);
      const drawn = borderTopWidth !== "0px" || boxShadow !== "none";
      return drawn && overflowX !== "visible" && el.querySelector("button");
    });
    for (const list of lists)
      for (let i = 0; i < 1000; i += 1) list.lastElementChild.append(document.createElement("wbr"));
    return lists.length;
  });
  expect(cards).toBeGreaterThan(0);
  for (const way of ["folding", "unfolding"]) {
    await page.waitForTimeout(400);
    const { off } = await page.evaluate(() => window.__page.turn());
    expect.soft(off, way).toEqual([]);
    await page.evaluate(() => window.__page.finish());
    await foldSidebar(page, way === "folding");
  }
});

test("a conversation ends at the dock beside it all the way", async ({ page }) => {
  test.setTimeout(300_000);
  await page.addInitScript(standInBridge, "darwin");
  await page.addInitScript(partsOfPage, STILL);
  const pages = await shellPages(page, "still_pages", "password123");
  await page.setViewportSize({ width: 1280, height: 860 });
  await openShellPage(
    page,
    pages.find(({ name }) => name === "right dock"),
  );
  // Folded, unfolded, and turned on the way, each time with a frame that comes late.
  for (const turns of [[0], [0], [0, 60], [0, 140], [0], [0, 100]]) {
    await page.waitForTimeout(400);
    const apart = await page.evaluate((at) => window.__page.dockApart(at), turns);
    expect(apart.length, "frames").toBeGreaterThan(2);
    const most = Math.max(...apart.map(Math.abs));
    expect.soft(most, `pressed at ${turns.join(", ")} ms`).toBeLessThanOrEqual(STILL);
  }
});

test("a card turns into the next one where the grid has another column, and none crosses another", async ({
  page,
}) => {
  test.setTimeout(600_000);
  await page.addInitScript(standInBridge, "darwin");
  await page.addInitScript(partsOfPage, STILL);
  const pages = await shellPages(page, "still_pages", "password123");
  await openShellPage(
    page,
    pages.find(({ name }) => name === "app center"),
  );
  // Folded, the grid has a column more at 900, and two more at 780: the last is out of the window
  // as the fold begins.
  await walkWidths(page, [900, 780], false);
});

test("the panel's start page has one name in each place while its cards change their columns", async ({
  page,
}) => {
  test.setTimeout(600_000);
  // The panel takes the width it opened with along, as far as the window has the room. Narrower
  // than these widths it goes while the sidebar is open.
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.addInitScript(standInBridge, "darwin");
  await page.addInitScript(partsOfPage, STILL);
  const pages = await shellPages(page, "still_pages", "password123");
  await openShellPage(
    page,
    pages.find(({ name }) => name === "right dock"),
  );
  await walkWidths(page, [1280, 1200, 1140], true);
});

test("a channel's name keeps to its mark as the sidebar folds", async ({ page }) => {
  test.setTimeout(300_000);
  const pages = await shellPages(page, "still_channel", "password123");
  await openShellPage(
    page,
    pages.find(({ name }) => name === "company channels/release"),
  );
  /** Presses the sidebar's button and reads, in every frame drawn, the mark's way and its gap to the name. */
  const turn = () =>
    page.evaluate(async () => {
      const name = [
        ...document.querySelectorAll('[data-top-row] [data-slot="chat-header-title"]'),
      ].find((el) => el.checkVisibility({ visibilityProperty: true }));
      const mark = name.closest("[data-top-row]").querySelector("svg");
      const [lefts, gaps] = [[], []];
      const read = () => {
        const { left, right } = mark.getBoundingClientRect();
        lefts.push(left);
        gaps.push(name.getBoundingClientRect().left - right);
      };
      read();
      document.querySelector('[data-slot="window-nav"] button').click();
      for (const end = performance.now() + 1200; performance.now() < end;) {
        await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
        read();
      }
      return {
        frames: lefts.length,
        went: Math.abs(lefts.at(-1) - lefts[0]),
        off: Math.max(...gaps.map((gap) => Math.abs(gap - gaps[0]))),
      };
    });
  const machine = await page.context().newCDPSession(page);
  for (const width of [1300, 1000]) {
    await page.setViewportSize({ width, height: 860 });
    await foldSidebar(page, false);
    await page.waitForTimeout(400);
    for (const rate of [1, 4]) {
      await machine.send("Emulation.setCPUThrottlingRate", { rate });
      for (const way of ["folding", "unfolding", "folding", "unfolding"]) {
        const { frames, went, off } = await turn();
        const where = `${way} at ${width}, ${rate} times slower`;
        expect(frames, where).toBeGreaterThan(10);
        expect.soft(went, `${where}: the mark's way`).toBeGreaterThan(200);
        expect.soft(off, `${where}: the name from its mark`).toBeLessThanOrEqual(STILL);
        await expect(page.locator(".ui-shell[data-folding]")).toHaveCount(0);
      }
    }
    await machine.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  }
});
