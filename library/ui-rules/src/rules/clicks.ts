/** A click on something that is no button, however the handler got there. */
import { attribute, type Element } from "../read/markup.js";
import { matches, parseSelector } from "../read/selector.js";
import {
  closing,
  expressionEnd,
  propertiesOf,
  scope,
  stringsIn,
  type CodePart,
  type Source,
} from "../read/source.js";
import type { Hit, Rule, ScanContext, Surface } from "../types.js";
import { INTERACTIVE, literal, named } from "./elements.js";

/** Elements that show something and do nothing by themselves. */
const PLAIN = /^(div|span|li|p|td|tr|img|svg|section|article|figure|h[1-6]|ul|ol)$/;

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
  const button =
    surface === "product" || surface === "app-tsx"
      ? '<Button variant="ghost">'
      : '<button type="button">';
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
  surfaces: ["product", "app-tsx", "app-plain", "standalone"],
  says: "clickable element that is not a button",
  why: "The keyboard cannot reach it and a screen reader does not say it can be pressed.",
  how: "A click handler on a div, span, li or another plain element without a role and tabindex, in markup or given by a script; a backdrop, a list that looks up what was clicked, a click that only moves the focus and a box that holds its own control are left alone.",
  instead: {
    product: '`<Button variant="ghost" onClick={…}>`, or `<Item render={<button />}>` for a row',
    "app-tsx": '`<Button variant="ghost" onClick={…}>`',
    "app-plain": '`<button type="button">`; `document.createElement("button")` in a script',
    standalone: '`<button type="button">`; `document.createElement("button")` in a script',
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
  *find(source, context) {
    const { surface } = context;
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
    for (const part of source.code) {
      yield* given(part, context);
      yield* made(part, surface);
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

/** `.onclick = go` or `.addEventListener("click", go)` on what `name` stands for, with the handler's code. */
function clickOn(
  part: CodePart,
  from: number,
  to: number,
  name: string,
): { at: number; code: string } | null {
  const calls = new RegExp(
    `${name}\\??\\.(onclick\\s*=(?!=)|addEventListener\\(\\s*(["'])\\s{5}\\2\\s*,)`,
    "g",
  );
  for (const m of part.code.slice(from, to).matchAll(calls)) {
    const at = from + m.index;
    const open = at + m[0].length;
    if (m[2] !== undefined) {
      const [event] = stringsIn(part, { at: part.base + at, end: part.base + open });
      if (event?.text !== "click") continue;
    }
    return { at: part.base + at, code: part.code.slice(open, expressionEnd(part.code, open)) };
  }
  return null;
}

const escaped = (name: string) => `(?<![\\w$.])${name.replaceAll("$", "\\$")}`;

/** Handlers a script gives to elements it finds in the page. */
function* given(part: CodePart, context: ScanContext): Iterable<Hit> {
  const finds =
    /(?:\b(?:const|let|var)\s+([\w$]+)\s*=\s*)?\b(querySelector(?:All)?|getElementById)(?:<[^>()]*>)?\(\s*(?=["'`])/g;
  for (const m of part.code.matchAll(finds)) {
    const [string] = stringsIn(part, {
      at: part.base + m.index + m[0].length,
      end: part.base + m.index + m[0].length + 2,
    });
    if (string === undefined) continue;
    const after = part.code.indexOf(")", string.end - part.base) + 1;
    const each = /^\s*!?\??\s*\.forEach\(\s*\(?\s*([\w$]+)\s*(?::[^)=]*)?\)?\s*=>/.exec(
      part.code.slice(after, after + 120),
    );
    const click =
      each !== null
        ? clickOn(part, after, closing(part.code, part.code.indexOf("(", after)), escaped(each[1]!))
        : m[1] !== undefined
          ? clickOn(part, after, after + scope(part, after).length, escaped(m[1]))
          : /^\s*!?\s*\??\.\s*(onclick|addEventListener)/.test(part.code.slice(after, after + 60))
            ? clickOn(part, after, expressionEnd(part.code, after) + 1, "")
            : null;
    if (click === null) continue;
    const selector = parseSelector(m[2] === "getElementById" ? `#${string.text}` : string.text);
    const box = named(context, selector)
      .filter((element) => matches(element, selector))
      // A list the script fills may hold its own buttons.
      .find((e) => e.children.length > 0 && lacks(e, click.code) === "button");
    if (box !== undefined)
      yield {
        at: click.at,
        found: `click handler on <${box.tag}>`,
        ...pressed(box.tag, context.surface),
      };
  }
}

/** Handlers on elements a script makes, by the DOM's own call or by a helper: `el("div", "row")`. */
function* made(part: CodePart, surface: Surface): Iterable<Hit> {
  const calls =
    /(?:\b(?:const|let|var)\s+([\w$]+)\s*=\s*)?(?<![\w$])((?:document|React)\.createElement|[a-zA-Z_][\w]*)\(\s*(?=["'])/g;
  for (const m of part.code.matchAll(calls)) {
    if (/^(querySelector|getElement|closest|matches|qs|t|tr|require|import)/.test(m[2]!)) continue;
    const open = m.index + m[0].length;
    const [tag] = stringsIn(part, { at: part.base + open, end: part.base + open + 2 });
    if (tag === undefined || !PLAIN.test(tag.text)) continue;
    const own = pressed(tag.text, surface);
    const answer =
      own.todo !== undefined || m[2] === "React.createElement"
        ? own
        : { write: `${m[2]}("button"${m[2] === "document.createElement" ? ")" : ", …)"}` };
    const second = part.code.indexOf(",", tag.end - part.base);
    const given =
      m[2] !== "document.createElement" && /^,\s*\{/.test(part.code.slice(second, second + 40))
        ? propertiesOf(part, part.code.indexOf("{", second))
        : [];
    const press = given.find((p) => /^on-?click$/i.test(p.key));
    if (press !== undefined) {
      if (
        !given.some((p) => /^(role|tabindex)$/i.test(p.key)) &&
        !passes(part.code.slice(press.value, press.end))
      )
        yield { at: part.base + press.at, found: `<${tag.text}> with a click handler`, ...answer };
      continue;
    }
    if (m[1] === undefined) continue;
    const reach = m.index + scope(part, m.index).length;
    const name = escaped(m[1]);
    const click = clickOn(part, open, reach, name);
    if (click === null || passes(click.code)) continue;
    const code = part.code.slice(m.index, reach);
    const reached =
      given.some((p) => /^(role|tabindex)$/i.test(p.key)) ||
      new RegExp(`${name}\\.(role\\s*=|tabIndex\\s*=)`).test(code) ||
      setsAttribute(part, name, m.index, "role");
    if (!reached) yield { at: click.at, found: `<${tag.text}> with a click handler`, ...answer };
  }
}

/** Whether the code after `from` gives what `name` matches this attribute. */
export function setsAttribute(part: CodePart, name: string, from: number, wanted: string): boolean {
  const calls = new RegExp(`${name}\\.setAttribute\\(\\s*(?=["'])`, "g");
  for (const m of scope(part, from).matchAll(calls)) {
    const at = part.base + from + m.index + m[0].length;
    if (stringsIn(part, { at, end: at + 3 })[0]?.text === wanted) return true;
  }
  return false;
}
