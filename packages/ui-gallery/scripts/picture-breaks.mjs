import { SURFACES } from "../src/app/surfaces.ts";
import { VIEWS } from "./still-picture.mjs";

/**
 * Deliberate faults, each of which the picture check must see on every surface that shows the
 * thing it breaks (e2e/kit-snapshots.spec.mjs puts them on the page it has just drawn). A
 * comparison that lets one through is too loose, whatever it says about an unbroken page.
 *
 * `shows` says where the thing is on screen at least, and the page has to agree: a renamed part must
 * not quietly take its fault out of the check. `parts` finds it, `only` takes a slice of the parts
 * instead of all, `style` breaks what was taken, and `onto` lays it over the first of those parts.
 * `look` is for one that shows in this look only. `swap` gives two parts each other's drawing. `rule` breaks every element of the page and of its
 * iframes at once. A `small` fault changes nothing outside its parts.
 */

/** A plugin's own app fills the page, in an iframe: its title and its icons are none of ours. */
const framed = (surface) => surface.route.startsWith("/apps?app=");
/** The sidebar stands beside the page; Settings puts its own list of categories in its place. */
const sidebar = (surface, view) => view === "desktop" && !surface.signedOut;
/** Not `visibility`, which would take the keyboard from a field and its ring from the page too. */
const HIDDEN = { opacity: "0" };

const PICTURE_BREAKS = [
  { name: "the main column blank", parts: "main > *", style: HIDDEN, shows: () => true },
  {
    name: "no page title",
    parts: 'h1, [data-slot$="header-title"]',
    style: HIDDEN,
    // Storage opens at a card further down, its title scrolled away.
    shows: (surface) => !framed(surface) && surface.id !== "settings-storage",
  },
  {
    name: "no composer",
    parts: '[data-slot="prompt-input"]',
    style: HIDDEN,
    shows: (surface) => surface.group === "conversation" || surface.id === "company-channel",
  },
  {
    name: "a sidebar row half over the one above it",
    parts: '[data-sidebar="menu-item"]',
    only: [2, 3],
    style: { translate: "0 -50%" },
    // On a phone Settings opens on its categories: rows of the sidebar's kind.
    shows: (surface, view) => sidebar(surface, view) || surface.id === "settings",
  },
  {
    name: "the header's buttons under the window's",
    parts: ':root[data-window-controls] [data-slot="page-header-actions"]',
    onto: '[data-slot="window-nav"] button',
    shows: (surface, view) => Boolean(surface.window) && view === "desktop",
  },
  {
    name: "the icons at the sidebar's foot gone",
    // After the user's own: help, archived chats and Settings.
    parts: '[data-sidebar="footer"] button svg',
    only: [1],
    style: HIDDEN,
    shows: (surface, view) => sidebar(surface, view) && !surface.open,
  },
  {
    name: "two icons of the sidebar in each other's place",
    parts: '[data-sidebar="menu-item"] svg',
    only: [1, 3],
    swap: true,
    small: true,
    shows: sidebar,
  },
  {
    name: "one icon gone",
    parts: "main svg",
    only: [0, 1],
    small: true,
    style: HIDDEN,
    shows: (surface) => !framed(surface),
  },
  {
    name: "one icon in another colour",
    parts: "main svg",
    only: [0, 1],
    small: true,
    // The second for an icon with colours of its own.
    style: { color: "#e5484d", filter: "hue-rotate(180deg)" },
    shows: (surface) => !framed(surface),
  },
  {
    name: "one row 2 px lower",
    parts: '[data-sidebar="menu-item"]',
    only: [1, 2],
    style: { translate: "0 2px" },
    shows: (surface, view) => sidebar(surface, view) || surface.id === "settings",
  },
  {
    name: "all text heavier",
    rule: "-webkit-text-stroke: 0.3px currentColor !important",
    shows: () => true,
  },
  {
    name: "the headings no longer bold",
    parts: 'main :is(h1, h2, h3, [data-slot$="title"])',
    style: { "font-weight": "400" },
    // The product's name on an empty chat is in regular weight.
    shows: (surface) => !framed(surface) && surface.id !== "chat-new",
  },
  {
    name: "the quiet text at half its contrast",
    parts: ".text-muted-foreground",
    style: { opacity: "0.5" },
    shows: (surface) => surface.group === "conversation",
  },
  {
    name: "the main column 8 px too far right",
    parts: "main > *",
    style: { translate: "8px 0" },
    shows: () => true,
  },
  {
    name: "no borders",
    // Many an edge is a shadow without blur.
    rule: "border-color: transparent !important; box-shadow: none !important",
    shows: () => true,
  },
  {
    name: "the cards without their hairline and shadow",
    parts: 'main :is([data-slot="card"], [data-slot="entity-card"])',
    style: { "box-shadow": "none" },
    // On a dark page no pixel is more than 16 levels off for it.
    look: "dark-zh",
    shows: (surface) => surface.id === "usage",
  },
];

/** A fault shows alike in every language: two looks put it on a surface light and dark. */
const FAULT_LOOKS = ["light-en", "dark-zh"];

/**
 * The faults to put on a picture. Each fault goes on one of all the pictures, which keeps the check
 * from going blind unnoticed. With `every` it goes on all surfaces: for a change to the comparison
 * or its limits (Kit Checks sets `GALLERY_FAULTS=all` when these files are not the line's).
 */
export function faultsFor(surface, view, look, every) {
  if (!FAULT_LOOKS.includes(look)) return [];
  if (every) return PICTURE_BREAKS.filter((fault) => (fault.look ?? look) === look);
  return PICTURE_BREAKS.filter((fault, i) => {
    if (look !== (fault.look ?? FAULT_LOOKS[i % 2])) return false;
    const shown = Object.keys(VIEWS).flatMap((window) =>
      SURFACES.filter((page) => fault.shows(page, window)).map(({ id }) => `${window} ${id}`),
    );
    // Seven apart, so that the faults meet different surfaces and both windows.
    return shown[(i * 7) % shown.length] === `${view} ${surface.id}`;
  });
}

/**
 * Puts a fault on the page and returns how many of its `parts` are on screen, and the `box` round
 * them, `[x, y, width, height]`; `mendPage` undoes it.
 */
export async function breakPage(page, { parts, only, style = {}, onto, swap, rule }) {
  if (rule) {
    const counts = await Promise.all(page.frames().map((frame) => frame.evaluate(breakAll, rule)));
    return { parts: counts.reduce((sum, count) => sum + count, 0) };
  }
  return page.evaluate(
    ({ parts, only, style, onto, swap }) => {
      const shown = (selector) =>
        [...document.querySelectorAll(selector)].filter((el) => {
          const box = el.getBoundingClientRect();
          return (
            el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
            Math.min(box.width, box.height) > 2 &&
            box.bottom > 0 &&
            box.right > 0 &&
            box.top < innerHeight &&
            box.left < innerWidth
          );
        });
      // One that looks so already is not broken by it.
      const already = (el) =>
        Object.entries(style).some(
          ([name, is]) => getComputedStyle(el).getPropertyValue(name) === is,
        );
      const taken = shown(parts)
        .filter((el) => !already(el))
        .slice(...(only ?? []));
      const at = onto && shown(onto)[0]?.getBoundingClientRect();
      const from = taken[0]?.getBoundingClientRect();
      if (at && from) style = { translate: `${at.x - from.x}px ${at.y - from.y}px` };
      const boxes = taken.map((el) => el.getBoundingClientRect());
      const [x, y] = ["left", "top"].map((side) => Math.min(...boxes.map((box) => box[side])));
      const [right, bottom] = ["right", "bottom"].map((side) =>
        Math.max(...boxes.map((box) => box[side])),
      );
      const box = [x, y, right - x, bottom - y];
      if (swap) {
        const drawings = taken.map((el) => [el.getAttribute("viewBox"), [...el.childNodes]]);
        const draw = (order) =>
          order.forEach(([viewBox, nodes], i) => {
            taken[i].setAttribute("viewBox", viewBox);
            taken[i].append(...nodes);
          });
        draw(drawings.toReversed());
        globalThis.mendPicture = [() => draw(drawings)];
        return { parts: taken.length === 2 ? 2 : 0, box };
      }
      globalThis.mendPicture = taken.map((el) => {
        const was = el.style.cssText;
        const put = (styles) => {
          for (const [name, value] of Object.entries(styles))
            el.style.setProperty(name, value, "important");
        };
        put({ transition: "none", ...style });
        return () => {
          el.style.cssText = was;
          put({ transition: "none" });
          // Laid out once without a transition, the part is back at once and does not glide there.
          el.getBoundingClientRect();
          el.style.cssText = was;
        };
      });
      return { parts: Object.keys(style).length > 0 ? taken.length : 0, box };
    },
    { parts, only, style, onto, swap },
  );
}

/** Runs in the page. */
function breakAll(rule) {
  const sheet = document.createElement("style");
  const put = (rule) => {
    sheet.textContent = `* { transition: none !important; ${rule} }`;
    document.body.getBoundingClientRect();
  };
  document.head.append(sheet);
  put(rule);
  globalThis.mendPicture = [() => (put(""), sheet.remove())];
  return document.querySelectorAll("body *").length;
}

export async function mendPage(page) {
  const mend = () => {
    globalThis.mendPicture?.forEach((mend) => mend());
    globalThis.mendPicture = undefined;
  };
  await Promise.all(page.frames().map((frame) => frame.evaluate(mend)));
}
