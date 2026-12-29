/** A click on something that is no button. */
import { attribute, type Element } from "../read/markup.js";
import type { Hit, Rule, Surface } from "../types.js";
import { INTERACTIVE, literal } from "./elements.js";

/** A click that is no press of this element: it stops there, moves the focus, or asks what was clicked in it. */
const passes = (code: string) =>
  /^\s*(\(?\s*\w*\s*\)?\s*=>)?\s*\{?\s*([\w$.?!]+\s*\.\s*(stopPropagation|preventDefault|focus|select)\(\)\s*;?\s*)+\}?\s*$/.test(
    code,
  ) || /\.target\b/.test(code);

const CLOSES =
  /\b(on)?(close|hide|dismiss|cancel)\w*\b|\bset\w*\(\s*(false|null)\s*\)|\.(remove|close)\(\)/i;

/** What lies under a dialog and closes it: the dialog's own button and Escape do the same. */
function backdrop(element: Element, code: string): boolean {
  const name = literal(attribute(element, "class")) ?? "";
  if (!/backdrop|overlay|scrim|mask/i.test(`${name} ${code}`)) return false;
  return (
    CLOSES.test(code) ||
    !element.children.some((c) => c.kind === "text" && c.text.trim() !== "") ||
    /backdrop|overlay|scrim|mask/i.test(code)
  );
}

/** Whether something inside is a control of its own: the click is then a larger target for it. */
function holdsControl(element: Element): boolean {
  return element.children.some(
    (child) =>
      child.kind === "element" &&
      (INTERACTIVE.has(child.element.tag) ||
        /(Button|Link|Input|Select|Trigger|Checkbox|Switch)$/.test(child.element.tag) ||
        holdsControl(child.element)),
  );
}

const SHAPES = /^(g|path|rect|circle|ellipse|line|polygon|polyline|use|svg|image|text|tspan)$/;

/** What takes the click instead: a table row, a list item or a shape cannot become a button. */
function pressed(tag: string, surface: Surface): Pick<Hit, "write" | "todo"> {
  const button = surface === "standalone" ? '<button type="button">' : '<Button variant="ghost">';
  if (tag === "tr") return { todo: `keep the row and put a \`${button}\` in its first cell` };
  if (/^(li|td|th|dd|dt)$/.test(tag))
    return { todo: `keep the <${tag}> and put a \`${button}\` inside it` };
  if (SHAPES.test(tag))
    return {
      todo: 'add `role="button" tabindex="0"`, a label, and a key handler for Enter and Space',
    };
  return { write: button };
}

export const clickableBox: Rule = {
  id: "clickable-box",
  level: "problem",
  weight: 80,
  surfaces: ["product", "app-tsx", "standalone"],
  says: "clickable element that is not a button",
  why: "The keyboard cannot reach it and a screen reader does not say it can be pressed.",
  how: "A click handler on a div, span, li or another plain element without a role and tabindex; a backdrop, a click that only moves the focus and a box that holds its own control are left alone.",
  instead: {
    product: '`<Button variant="ghost" onClick={…}>`, or `<Item render={<button />}>` for a row',
    "app-tsx": '`<Button variant="ghost" onClick={…}>`',
    standalone: '`<button type="button">`',
  },
  bad: {
    surface: "standalone",
    path: "index.html",
    text: '<div\n  class="tile"\n  onclick="openTile()"\n>Reports</div>\n',
  },
  good: {
    surface: "standalone",
    path: "index.html",
    text: '<button type="button" class="tile" onclick="openTile()">Reports</button>\n',
  },
  *find(source, { surface }) {
    for (const element of source.elements) {
      const click = attribute(element, "onclick");
      if (click === undefined || click.value === true) continue;
      const code = source.text.slice(click.range.at, click.range.end);
      const missing = lacks(element, code);
      if (missing === "tabindex")
        yield {
          at: element.at,
          found: `role="${literal(attribute(element, "role"))}" the keyboard cannot reach`,
          todo: `use \`${pressed("div", surface).write}\` in its place, or add \`tabindex="0"\` and a key handler for Enter and Space`,
        };
      else if (missing === "button")
        yield {
          at: element.at,
          found: `<${element.tag}> with a click handler`,
          ...pressed(plainTag(element.tag), surface),
        };
    }
  },
};

/** The kit's table, whose parts are the plain elements and no more. */
const KIT: Readonly<Record<string, string>> = { TableRow: "tr", TableCell: "td", TableHead: "th" };
/** `<motion.div>` is a div that moves. */
const plainTag = (tag: string) => KIT[tag] ?? tag.replace(/^(motion|m|animated)\./, "");

/** What an element with a click handler lacks to be pressed from the keyboard, or null. */
function lacks(element: Element, code: string): "button" | "tabindex" | null {
  const tag = plainTag(element.tag);
  // A link without an address is a word: Tab passes it by.
  const link = tag === "a" && attribute(element, "href") === undefined;
  if (!/^[a-z][a-z0-9]*$/.test(tag) || (INTERACTIVE.has(tag) && !link)) return null;
  if (element.spread || attribute(element, "contenteditable") !== undefined) return null;
  const role = attribute(element, "role");
  if (role !== undefined)
    return /^(button|link|checkbox|switch)$/.test(String(role.value)) &&
      attribute(element, "tabindex") === undefined
      ? "tabindex"
      : null;
  if (
    attribute(element, "aria-hidden")?.value !== undefined &&
    literal(attribute(element, "aria-hidden")) !== "false"
  )
    return null;
  return passes(code) || holdsControl(element) || backdrop(element, code) ? null : "button";
}
