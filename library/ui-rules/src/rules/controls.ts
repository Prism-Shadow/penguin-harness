/** Controls: the ones that exist are used, and every one can be reached, seen and named. */
import type { CssRule } from "../read/css.js";
import { attribute, type Attribute, type Element } from "../read/markup.js";
import { closing, stringsIn, type CodePart, type Source } from "../read/source.js";
import type { Hit, Rule, ScanContext, Surface } from "../types.js";

type Library = "product" | "app-tsx";

/** The component for a raw element, by its `type` where that decides. Tests hold each name to its package. */
export const COMPONENTS: Record<Library, Record<string, string>> = {
  product: {
    button: "Button",
    input: "Input",
    "input:checkbox": "Checkbox",
    "input:radio": "RadioGroup",
    "input:range": "Slider",
    "input:number": "NumberInput",
    "input:password": "PasswordInput",
    "input:search": "SearchInput",
    "input:file": "FileUpload",
    "input:color": "ColorPicker",
    select: "Select",
    textarea: "Textarea",
    dialog: "Dialog",
  },
  "app-tsx": {
    button: "Button",
    input: "Input",
    "input:checkbox": "Checkbox",
    "input:radio": "Radio",
    "input:range": "Slider",
    "input:number": "NumberInput",
    "input:password": "PasswordInput",
    "input:search": "SearchInput",
    "input:file": "HiddenFileInput",
    select: "Select",
    textarea: "Textarea",
    dialog: "Modal",
  },
};

/** The component for a widget built by hand out of a role. */
export const WIDGETS: Record<Library, Record<string, string>> = {
  product: {
    option: "Select",
    listbox: "Select",
    combobox: "Combobox",
    menu: "DropdownMenu",
    menuitem: "DropdownMenu",
    menuitemradio: "DropdownMenu",
    menuitemcheckbox: "DropdownMenu",
    dialog: "Dialog",
    alertdialog: "AlertDialog",
    tab: "Tabs",
    tablist: "Tabs",
    switch: "Switch",
    checkbox: "Checkbox",
    radio: "RadioGroup",
    tooltip: "Tooltip",
  },
  "app-tsx": {
    option: "Select",
    listbox: "Select",
    combobox: "Select",
    menu: "Menu",
    menuitem: "Menu",
    menuitemradio: "Menu",
    menuitemcheckbox: "Menu",
    dialog: "Modal",
    alertdialog: "ConfirmModal",
    tab: "Tabs",
    tablist: "Tabs",
    switch: "Switch",
    checkbox: "Checkbox",
    radio: "Radio",
    tooltip: "Tooltip",
  },
};

const literal = (a: Attribute | undefined) => (typeof a?.value === "string" ? a.value : undefined);

/** The tag a component is told to be, as `<Item render={<button type="button" />}>`: it wears the component. */
function rendered(source: Source, element: Element): boolean {
  const { parent } = element;
  // A tooltip's or a popover's trigger has no look to lend: the tag inside stays a bare one.
  if (
    parent !== null &&
    /^(Tooltip|Popover|HoverCard|Dialog|AlertDialog|Drawer|DropdownMenu|ContextMenu|Collapsible)Trigger$/.test(
      parent.tag,
    )
  )
    return false;
  if (
    parent?.attributes.some(
      (a) => a.name === "render" && a.range.at <= element.at && element.at < a.range.end,
    )
  )
    return true;
  return /\brender\s*:\s*\(?\s*$/.test(source.text.slice(Math.max(0, element.at - 40), element.at));
}

export const rawControl: Rule = {
  id: "raw-control",
  level: "problem",
  weight: 65,
  surfaces: ["product", "app-tsx"],
  says: "control built by hand where a component exists",
  why: "It misses the theme, the focus ring, the sizes and the keyboard handling every other control has.",
  how: "A raw button, input, select, textarea or dialog tag, or an element given a widget's role, in JSX; a tag handed to a component's `render` is the component, unless that is a bare trigger.",
  instead: {
    product: '`import { Button, Input, Select, Textarea, Dialog } from "@prismshadow/penguin-kit"`',
    "app-tsx": '`import { Button, Input, Select, Textarea, Modal } from "@prismshadow/penguin-ui"`',
  },
  bad: {
    surface: "app-tsx",
    path: "ui/app.tsx",
    text: 'export const Save = () => (\n  <button\n    type="button"\n    onClick={save}\n  >\n    Save\n  </button>\n);\n',
  },
  good: {
    surface: "app-tsx",
    path: "ui/app.tsx",
    text: 'import { Button } from "@prismshadow/penguin-ui";\n// A <button> by hand would miss the theme.\nexport const Save = () => <Button onClick={save}>Save</Button>;\n',
  },
  *find(source, { surface }) {
    if (surface !== "product" && surface !== "app-tsx") return;
    for (const element of source.elements) {
      if (element.language !== "jsx") continue;
      const type = literal(attribute(element, "type"));
      if (element.tag === "input" && type === "hidden") continue;
      if (rendered(source, element)) continue;
      const component =
        COMPONENTS[surface][`${element.tag}:${type}`] ?? COMPONENTS[surface][element.tag];
      if (component !== undefined) {
        yield { at: element.at, found: `<${element.tag}>`, write: `<${component}>` };
        continue;
      }
      const role = attribute(element, "role");
      const widgets =
        role === undefined
          ? []
          : role.value === null
            ? [
                ...source.text.slice(role.range.at, role.range.end).matchAll(/["'`]([a-z]+)["'`]/g),
              ].map((m) => m[1]!)
            : [String(role.value)];
      const widget = widgets.find((w) => Object.hasOwn(WIDGETS[surface], w));
      if (widget !== undefined)
        yield { at: role!.at, found: `role="${widget}"`, write: `<${WIDGETS[surface][widget]}>` };
    }
    for (const part of source.code)
      for (const m of part.code.matchAll(/\bReact\.createElement\(\s*(?=["'])/g)) {
        const at = part.base + m.index + m[0].length;
        const tag = stringsIn(part, { at, end: at + 3 })[0]?.text ?? "";
        const component = Object.hasOwn(COMPONENTS[surface], tag) && COMPONENTS[surface][tag];
        if (component)
          yield {
            at: part.base + m.index,
            found: `createElement("${tag}")`,
            write: `<${component}>`,
          };
      }
  },
};

export const kitClass: Rule = {
  id: "kit-class",
  level: "problem",
  weight: 40,
  surfaces: ["product"],
  says: "class that belongs to the kit's own stylesheet",
  why: "The kit renames these freely, and the screen loses its look without an error.",
  how: "A `pk-…` class in a class string outside the kit.",
  instead: {
    product: "the component that wears the class, imported from `@prismshadow/penguin-kit`",
  },
  bad: {
    surface: "product",
    path: "panel.tsx",
    text: 'export const Panel = () => <div className="pk-card p-4" />;\n',
  },
  good: {
    surface: "product",
    path: "panel.tsx",
    text: 'export const Panel = () => <Card className="p-4" />;\n',
  },
  *find(source) {
    for (const { classes } of source.classes)
      for (const c of classes) if (/^pk-[a-z]/.test(c.utility)) yield { at: c.at, found: c.token };
  },
};

/** Elements that are a target already, or that a click on is expected to reach. */
const INTERACTIVE = new Set(
  "a button input select textarea option label summary details dialog form audio video iframe embed object area html body".split(
    " ",
  ),
);

/** A handler that only stops the event, so the element is no control. */
const only = (code: string) =>
  /^\s*(\(?\s*\w*\s*\)?\s*=>)?\s*\{?\s*(\w+\s*\.\s*(stopPropagation|preventDefault)\(\)\s*;?\s*)+\}?\s*$/.test(
    code,
  );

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
  how: "A click handler on a div, span, li or another plain element without a role and tabindex; a backdrop beside a dialog and a box that holds its own control are left alone.",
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
  *find(source, { surface }) {
    for (const element of source.elements) {
      // A link without an address is a word: Tab passes it by.
      const link = element.tag === "a" && attribute(element, "href") === undefined;
      if (!/^[a-z][a-z0-9]*$/.test(element.tag) || (INTERACTIVE.has(element.tag) && !link))
        continue;
      const click = attribute(element, "onclick");
      if (click === undefined || click.value === true || element.spread) continue;
      if (
        attribute(element, "role") !== undefined ||
        attribute(element, "contenteditable") !== undefined
      )
        continue;
      if (
        attribute(element, "aria-hidden")?.value !== undefined &&
        literal(attribute(element, "aria-hidden")) !== "false"
      )
        continue;
      if (only(source.text.slice(click.range.at, click.range.end)) || holdsControl(element))
        continue;
      const label = `${literal(attribute(element, "class")) ?? ""} ${source.text.slice(click.range.at, click.range.end)}`;
      if (/backdrop|overlay|scrim/i.test(label)) continue;
      yield {
        at: element.at,
        found: `<${element.tag}> with a click handler`,
        ...pressed(element.tag, surface),
      };
    }
    for (const part of source.code) {
      const made = /\b(?:const|let|var)\s+([\w$]+)\s*=\s*document\.createElement\(\s*(?=["'])/g;
      for (const m of part.code.matchAll(made)) {
        const [tag] = stringsIn(part, {
          at: part.base + m.index + m[0].length,
          end: part.base + m.index + m[0].length + 3,
        });
        if (
          tag === undefined ||
          !/^(div|span|li|p|td|tr|img|svg|section|article|figure)$/.test(tag.text)
        )
          continue;
        const name = m[1]!.replaceAll("$", "\\$");
        const reach = scope(part, m.index);
        const click = new RegExp(
          `(?<![\\w$.])${name}\\.(onclick\\s*=(?!=)|addEventListener\\(\\s*(["'])\\s{5}\\2)`,
        ).exec(reach);
        if (click === null) continue;
        const at = m.index + click.index;
        if (click[2] !== undefined) {
          const open = part.base + at + click[0].length;
          const [event] = stringsIn(part, { at: open - 8, end: open });
          if (event?.text !== "click") continue;
        }
        const attributes =
          new RegExp(`(?<![\\w$.])${name}\\.(role\\s*=|tabIndex\\s*=)`).test(reach) ||
          hasSetAttribute(part, name, m.index, "role");
        if (!attributes)
          yield {
            at: part.base + at,
            found: `<${tag.text}> with a click handler`,
            ...(tag.text === "li" || tag.text === "tr" || tag.text === "td"
              ? pressed(tag.text, surface)
              : { write: 'document.createElement("button")' }),
          };
      }
    }
  },
};

/** The code from `from` to the end of the block it is in, positions kept from `from`. */
function scope(part: CodePart, from: number): string {
  let depth = 0;
  for (let i = from; i < part.code.length; i++) {
    const c = part.code[i];
    if (c === "{") depth++;
    else if (c === "}" && depth-- === 0) return part.code.slice(from, i);
  }
  return part.code.slice(from);
}

function hasSetAttribute(part: CodePart, name: string, from: number, wanted: string): boolean {
  const calls = new RegExp(`(?<![\\w$.])${name}\\.setAttribute\\(\\s*(?=["'])`, "g");
  for (const m of scope(part, from).matchAll(calls)) {
    const at = part.base + from + m.index + m[0].length;
    if (stringsIn(part, { at, end: at + 3 })[0]?.text === wanted) return true;
  }
  return false;
}

export const imageText: Rule = {
  id: "image-alt",
  level: "problem",
  weight: 55,
  surfaces: ["product", "app-tsx", "app-plain", "standalone"],
  says: "image without a description",
  why: "A screen reader reads the file name aloud, and a picture that fails to load leaves nothing.",
  how: "An img tag, or one made in a script, with no alt, or with a placeholder for one; attributes that come in through a spread are trusted.",
  instead: {
    product:
      '`alt="…"` (what the picture shows), or `alt=""` when the text beside it says the same',
    "app-tsx":
      '`alt="…"` (what the picture shows), or `alt=""` when the text beside it says the same',
    "app-plain":
      '`alt="…"` (what the picture shows), or `alt=""` when the text beside it says the same',
    standalone:
      '`alt="…"` (what the picture shows), or `alt=""` when the text beside it says the same',
  },
  bad: {
    surface: "standalone",
    path: "index.html",
    text: '<img\n  src="team.jpg"\n  width="640"\n/>\n',
  },
  good: {
    surface: "standalone",
    path: "index.html",
    text: '<img\n  src="team.jpg"\n  alt="The team at the 2026 meetup"\n/>\n<img src="line.svg" alt="" />\n',
  },
  *find(source) {
    for (const element of source.elements) {
      if (element.tag !== "img" || element.spread) continue;
      const alt = attribute(element, "alt");
      if (alt !== undefined) {
        // The place for a description, not one.
        if (/^\s*(…|\.{3}|<.*>|\[.*\]|image|img|picture|photo)\s*$/i.test(literal(alt) ?? ""))
          yield { at: alt.at, found: `alt="${literal(alt)}"` };
        continue;
      }
      if (
        literal(attribute(element, "aria-hidden")) === "true" ||
        /^(none|presentation)$/.test(literal(attribute(element, "role")) ?? "")
      )
        continue;
      yield { at: element.at, found: "<img> without alt" };
    }
    for (const part of source.code)
      for (const m of part.code.matchAll(
        /\b(?:const|let|var)\s+([\w$]+)\s*=\s*document\.createElement\(\s*(?=["'])/g,
      )) {
        const at = part.base + m.index + m[0].length;
        if (stringsIn(part, { at, end: at + 3 })[0]?.text !== "img") continue;
        const name = m[1]!.replaceAll("$", "\\$");
        const reach = scope(part, m.index);
        if (
          new RegExp(`(?<![\\w$.])${name}\\.alt\\s*=`).test(reach) ||
          hasSetAttribute(part, name, m.index, "alt")
        )
          continue;
        if (new RegExp(`assign\\(\\s*${name}\\s*,[^;]*\\balt\\b`).test(reach)) continue;
        yield { at: part.base + m.index, found: 'createElement("img") without alt' };
      }
  },
};

export const browserDialog: Rule = {
  id: "browser-dialog",
  level: "problem",
  weight: 85,
  surfaces: ["product", "app-tsx", "app-plain"],
  says: "browser's own alert, confirm or prompt",
  why: "It stops the whole app, ignores the theme and the language, and the desktop app may not show it at all.",
  how: "A call to alert(), confirm() or prompt() that is not a function of the file's own.",
  instead: {
    product:
      "`AlertDialog` to confirm, `toast.error(…)` to report, both from `@prismshadow/penguin-kit`",
    "app-tsx":
      '`<ConfirmModal>` or `<Modal>` from "@prismshadow/penguin-ui", or `<Notice>` in the page',
    "app-plain": '`<dialog>` with `dialog.showModal()`, or `<p role="alert">` in the page',
  },
  bad: {
    surface: "app-plain",
    path: "ui/app.js",
    text: 'remove.onclick = () => {\n  if (confirm("Delete this ticket?")) removeTicket();\n};\n',
  },
  good: {
    surface: "app-plain",
    path: "ui/app.js",
    text: '// confirm() would stop the app.\nremove.onclick = () => $("confirm-remove").showModal();\n',
  },
  *find(source) {
    for (const part of source.code) {
      for (const m of part.code.matchAll(
        /(?<![\w$.])((?:window|globalThis|self)\s*\.\s*)?(alert|confirm|prompt)\s*\(/g,
      )) {
        const name = m[2]!;
        if (m[1] === undefined) {
          const own = new RegExp(
            `\\b(?:function|const|let|var|async|get|set)\\s+${name}\\b|[{,(]\\s*(?:\\w+\\s+as\\s+|\\w+\\s*:\\s*)?${name}\\s*[,}=:)]|\\bimport\\s+${name}\\b`,
          );
          if (own.test(part.code)) continue;
          const close = closing(part.code, m.index + m[0].length - 1);
          if (/^\s*(:[^={;]+)?\{/.test(part.code.slice(close + 1, close + 80))) continue;
        }
        yield { at: part.base + m.index, found: `${name}()` };
      }
    }
    for (const element of source.elements)
      for (const a of element.attributes)
        if (a.code && element.language === "html" && typeof a.value === "string") {
          const call = /(?<![\w$.])(?:window\.)?(alert|confirm|prompt)\s*\(/.exec(a.value);
          if (call !== null) yield { at: a.range.at + call.index, found: `${call[1]}()` };
        }
  },
};

const FOCUS = /:focus(-visible|-within)?(?![\w-])/;
/** Whether a declaration can show where the focus is. */
const shows = (property: string, value: string) =>
  (/^outline(-style|-width|-color)?$/.test(property) &&
    !/^(none|0(px)?|transparent)\b/.test(value)) ||
  (/^(box-shadow|border(-.+)?|background(-color)?|text-decoration(-.+)?)$/.test(property) &&
    !/^(none|0(px)?|inherit|initial|unset)$/.test(value));

/** Id, class and tag counts of a selector, as one comparable number. */
function specificity(selector: string): number {
  const bare = selector.replace(/:where\([^)]*\)/g, "").replace(/:(is|not|has)\(/g, " ");
  const ids = bare.match(/#[\w-]+/g)?.length ?? 0;
  const classes = bare.match(/\.[\w-]+|\[[^\]]*\]|(?<!:):(?!:)[\w-]+/g)?.length ?? 0;
  const tags = bare.match(/(?<![\w.#:[="-])[a-z][\w-]*|::[\w-]+/gi)?.length ?? 0;
  return ids * 10_000 + classes * 100 + tags;
}

/** The selector without its focus states: what the rule is about. */
const subject = (selector: string) =>
  selector
    .replace(/:not\(:focus-visible\)/g, "")
    .replace(/:focus(-visible|-within)?(?![\w-])/g, "")
    .trim();

/** `/workbench-ui.css`, first in a plain page's head, rings these when the keyboard is on them: `button:focus-visible`. */
const PLAIN_RING = 101;
const RINGED = /^(button|input|select|textarea)$/;

/** Whether everything the selector names in the page's markup is a control the base stylesheet rings. */
function ringed(selector: string, context: ScanContext): boolean {
  const last = selector.split(/[\s>+~]+/).pop()!;
  const tag = /^[a-z][\w-]*/.exec(last)?.[0];
  if (tag !== undefined) return RINGED.test(tag);
  const mark = /[.#]([\w-]+)/.exec(last);
  if (mark === null) return false;
  const named = context.sources
    .flatMap((s) => s.elements)
    .filter((e) =>
      (literal(attribute(e, mark[0][0] === "#" ? "id" : "class")) ?? "")
        .split(/\s+/)
        .includes(mark[1]!),
    );
  return named.every((e) => RINGED.test(e.tag));
}

function replaced(rule: CssRule, selector: string, context: ScanContext): boolean {
  const about = subject(selector);
  const weight = specificity(selector);
  if (context.surface === "app-plain" && weight < PLAIN_RING && ringed(about, context)) return true;
  for (const source of context.sources)
    for (const other of source.rules) {
      if (!other.declarations.some((d) => shows(d.property, d.value))) continue;
      for (const s of other.selectors) {
        if (!FOCUS.test(s) || /:not\(:focus/.test(s)) continue;
        const theirs = subject(s);
        // A ring on the box around a field counts for the field in it.
        if (/:focus-within/.test(s)) {
          if (
            /input|textarea|field|search|composer|editor|contenteditable/i.test(
              `${about} ${theirs}`,
            )
          )
            return true;
          continue;
        }
        const covers =
          theirs === about || theirs === "" || theirs === "*" || about.endsWith(theirs);
        const wins = specificity(s) > weight || (specificity(s) === weight && other.at >= rule.at);
        if (covers && wins) return true;
      }
    }
  return false;
}

/**
 * Whether a class under a focus variant draws something once `outline-none` is on: that one sets
 * the outline's style to none, so a width or a colour alone brings nothing back.
 */
function ringing(utility: string, off: string): boolean {
  if (/^-?outline-/.test(utility))
    return (
      /^outline-(solid|dashed|dotted|double|\(--|\[.*(solid|var\())/.test(utility) ||
      (off !== "outline-none" && /^outline(-\d|-\[)/.test(utility))
    );
  return utility === "outline" ? off !== "outline-none" : !/^(opacity|z|cursor)-/.test(utility);
}

/** Whether the keyboard can land on the element at all. */
function focusable(element: Element): boolean {
  const tab = attribute(element, "tabindex");
  if (tab !== undefined) return tab.value === null ? true : !/^-/.test(String(tab.value));
  return INTERACTIVE.has(element.tag) || attribute(element, "contenteditable") !== undefined;
}

const tabbable = (source: Source, element: Element) => {
  const tab = attribute(element, "tabindex");
  const value = tab === undefined ? "" : source.text.slice(tab.range.at, tab.range.end);
  // `tabIndex={covered ? -1 : undefined}`: only a script ever focuses it.
  if (/-\d/.test(value) && !/(?<![-\w])\d/.test(value)) return false;
  return focusable(element);
};

const APPS: Partial<Record<Surface, string>> = {
  product: "`outline-none focus-visible:ring-2 focus-visible:ring-ring`",
  "app-tsx": "`:focus-visible { outline: var(--ui-focus-ring); outline-offset: 2px; }`",
  "app-plain":
    "no such line, the page rings its controls already; on another element `:focus-visible { outline: 2px solid var(--wb-accent); }`",
  standalone: "`:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }`",
};

export const focusHidden: Rule = {
  id: "focus-hidden",
  level: "problem",
  weight: 78,
  surfaces: ["product", "app-tsx", "app-plain", "standalone"],
  says: "keyboard focus ring removed with nothing in its place",
  why: "Someone using the keyboard cannot see which control Enter will press.",
  how: "`outline: none` or `outline-none` where no focus style wins over it; an element the Tab key never reaches may drop its ring.",
  instead: APPS,
  bad: { surface: "standalone", path: "style.css", text: "button:focus {\n  outline: none;\n}\n" },
  good: {
    surface: "standalone",
    path: "style.css",
    text: "button {\n  outline: none;\n}\nbutton:focus-visible {\n  outline: 2px solid currentColor;\n}\n",
  },
  *find(source, context) {
    for (const rule of source.rules) {
      const off = rule.declarations.find(
        (d) =>
          (/^outline(-width|-style)?$/.test(d.property) &&
            /^(none|0(px)?)\b(?!.*\d(px|rem))/.test(d.value)) ||
          (/^outline(-color)?$/.test(d.property) && /^transparent\b/.test(d.value)),
      );
      if (off === undefined || rule.atRules.some((a) => /^@media print\b/.test(a))) continue;
      if (
        rule.selectors.some((s) => FOCUS.test(s)) &&
        rule.declarations.some((d) => d !== off && shows(d.property, d.value))
      )
        continue;
      const bare = rule.selectors.find(
        (s) =>
          !/:not\(:focus-visible\)|tabindex=["']?-1|::-moz-focus|:(active|hover)\b/.test(s) &&
          // Only a script moves focus to a landmark or a heading, to start reading there.
          !/(^|[\s>+~])(main|section|article|h[1-6])(:focus(-visible)?)?$/.test(s) &&
          !replaced(
            rule,
            rule.parents.length > 0 ? s.replace("&", rule.parents[rule.parents.length - 1]!) : s,
            context,
          ),
      );
      if (bare !== undefined)
        yield { at: off.at, found: `${off.property}: ${off.value} on ${bare}` };
    }
    for (const { classes, element } of source.classes) {
      const off = classes.find((c) => /^outline-(none|hidden|0)$/.test(c.utility));
      if (
        off === undefined ||
        element === null ||
        !/^[a-z]/.test(element.tag) ||
        element.spread ||
        !tabbable(source, element)
      )
        continue;
      if (
        classes.some(
          (c) => c !== off && /focus/.test(c.variants.join(":")) && ringing(c.utility, off.utility),
        )
      )
        continue;
      yield { at: off.at, found: `${off.token} on <${element.tag}>` };
    }
    for (const d of source.declarations) {
      if (
        d.rule !== null ||
        !/^outline(-style|-width)?$/.test(d.property) ||
        !/^(none|0(px)?)$/.test(d.value)
      )
        continue;
      if (d.element !== null && (d.element.spread || !tabbable(source, d.element))) continue;
      if (d.element === null && !/tabIndex/.test(source.text))
        yield { at: d.valueAt, found: `outline: ${d.value}` };
      else if (
        d.element !== null &&
        !source.classes.some(
          (g) =>
            g.element === d.element && g.classes.some((c) => /focus/.test(c.variants.join(":"))),
        )
      )
        yield { at: d.valueAt, found: `outline: ${d.value} on <${d.element.tag}>` };
    }
  },
};

export type { Hit };
