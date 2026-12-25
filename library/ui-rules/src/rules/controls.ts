/** Controls: the ones that exist are used, and every one can be reached, seen and named. */
import type { ClassToken } from "../read/classes.js";
import { splitTop, type CssRule } from "../read/css.js";
import { ancestors, attribute, type Element } from "../read/markup.js";
import { parseSelector, specificity } from "../read/selector.js";
import { closing, expressionEnd, opening, scope, stringsIn, type Source } from "../read/source.js";
import type { Hit, Rule, ScanContext, Surface } from "../types.js";
import { setsAttribute } from "./clicks.js";
import { literal, named, reachable, tabbable } from "./elements.js";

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

/** A bar, a cell or a mark of a figure: how high or how far in it is follows the data. */
function plotted(source: Source, element: Element): boolean {
  const style = attribute(element, "style");
  if (
    style !== undefined &&
    /\b(height|width|top|bottom|left|right|insetInlineStart)\s*:\s*`[^`]*\$\{[^`]*%/.test(
      source.text.slice(style.range.at, style.range.end),
    )
  )
    return true;
  return element.children.some((c) => c.kind === "element" && plotted(source, c.element));
}

/** What a raw button is when it is more than a button: a choice, a page's tab, a row to press. */
function pressed(element: Element): string | undefined {
  if (element.tag !== "button") return undefined;
  if (attribute(element, "aria-pressed") !== undefined)
    return "<ToggleGroup>, or <Toggle> for one alone";
  if (attribute(element, "aria-current") !== undefined)
    return "<Tabs>, or <SidebarMenuButton isActive> in a side list";
  const within = element.children.filter(
    (c) => c.kind === "element" && /^(span|div|p|strong|small|h\d)$/.test(c.element.tag),
  );
  if (within.length < 2) return undefined;
  // One of several like it: a list's rows look the same in the code as the steps of a rating.
  return attribute(element, "key") === undefined
    ? "<Item>"
    : "<ToggleGroup> or <Rating> for a choice among equals, or <Item> for a row of a list";
}

/** A file field nobody sees: the kit's button beside it opens the picker. */
const unseen = (element: Element) =>
  attribute(element, "hidden") !== undefined ||
  /(^|\s)(hidden|sr-only)(\s|$)/.test(literal(attribute(element, "class")) ?? "");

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
      if (surface === "product" && type === "file" && unseen(element)) continue;
      if (rendered(source, element)) continue;
      // The kit's InputGroup takes any field that wears its slot.
      if (attribute(element, "data-slot")?.value === "input-group-control") continue;
      if (surface === "product" && element.tag === "button" && plotted(source, element)) continue;
      const more = surface === "product" ? pressed(element) : undefined;
      if (more !== undefined) {
        yield { at: element.at, found: "<button>", write: more };
        continue;
      }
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
      // Rows a person marks several of are a list on the page, not a menu that opens.
      if (attribute(element, "aria-multiselectable") !== undefined) continue;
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

const RING = /var\(\s*--ui-focus-ring\s*[,)]/;
/** The properties that take a whole line. */
const LINE = /^(?:outline|border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?)$/;

export const ringLine: Rule = {
  id: "focus-ring-line",
  level: "problem",
  weight: 77,
  surfaces: ["product", "app-tsx", "app-plain"],
  says: "`--ui-focus-ring` used as a colour",
  why: "It holds a whole outline, such as `2px solid blue`. With anything beside it the browser drops the line, and the control shows no ring at all.",
  how: "`var(--ui-focus-ring)` beside a width, a style or a colour, or in a property that takes no whole line, such as `outline-color` or `box-shadow`.",
  instead: {
    product: "`outline: var(--ui-focus-ring)`",
    "app-tsx": "`outline: var(--ui-focus-ring)`",
    "app-plain": "`outline: var(--ui-focus-ring)`",
  },
  bad: {
    surface: "app-tsx",
    path: "style.css",
    text: ".tab:focus-visible {\n  outline: 2px solid var(--ui-focus-ring);\n}\n",
  },
  good: {
    surface: "app-tsx",
    path: "style.css",
    text: ".tab:focus-visible {\n  outline: var(--ui-focus-ring);\n  outline-offset: 2px;\n}\n",
  },
  *find(source) {
    for (const d of source.declarations) {
      if (!RING.test(d.value) || d.property.startsWith("--")) continue;
      const value = d.value.replace(/\s*!\s*important\s*$/i, "");
      const alone = LINE.test(d.property) && splitTop(value, " ").length === 1;
      if (!alone) yield { at: d.at, found: `${d.property}: ${d.value}` };
    }
  },
};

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
          setsAttribute(part, `(?<![\\w$.])${name}`, m.index, "alt")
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
          if (declares(part.code, name, m.index)) continue;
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

/** Whether `name` at `at` is the file's own: imported, declared, or a parameter of a function around it. */
function declares(code: string, name: string, at: number): boolean {
  const own = new RegExp(
    `\\b(?:function|const|let|var|async|get|set)\\s+${name}\\b|` +
      `\\bimport\\b[^;=]*\\b${name}\\b(?!\\s+as\\b)[^;=]*\\bfrom\\b|` +
      `\\b(?:const|let|var)\\s*[{[][^=;]*\\b${name}\\b(?!\\s*:)[^=;]*[}\\]]\\s*(?::[^=;]+)?=`,
  );
  if (own.test(code)) return true;
  for (const m of code.matchAll(
    new RegExp(`[{,(]\\s*(?:\\w+\\s*:\\s*)?(${name})\\s*\\??\\s*[,}=:)]`, "g"),
  )) {
    let open = m.index + m[0].indexOf(name);
    for (let hops = 0; hops < 4 && code[open] !== "("; hops++) {
      const next = opening(code, open);
      if (next === 0 && code[0] !== "(") break;
      open = next;
    }
    if (
      code[open] !== "(" ||
      /\b(if|while|for|switch|catch|return)\s*$/.test(code.slice(Math.max(0, open - 9), open))
    )
      continue;
    const close = closing(code, open);
    const body = /^\s*(?::[^={;]+)?\s*(=>\s*)?(\{|[^\s,;)])/.exec(
      code.slice(close + 1, close + 200),
    );
    if (body === null || (body[1] === undefined && body[2] !== "{")) continue;
    const from = close + body[0].length;
    const end = body[2] === "{" ? closing(code, from) : expressionEnd(code, from);
    if (at > from && at < end) return true;
  }
  return false;
}

const FOCUS = /:focus(-visible|-within)?(?![\w-])/;
/** Whether a declaration can show where the focus is. */
const shows = (property: string, value: string) =>
  (/^outline(-style|-width|-color)?$/.test(property) &&
    !/^(none|0(px)?|transparent)\b/.test(value)) ||
  (/^(box-shadow|border(-.+)?|background(-color)?|text-decoration(-.+)?)$/.test(property) &&
    !/^(none|0(px)?|inherit|initial|unset)$/.test(value));

/** The selector without its focus states: what the rule is about. */
const subject = (selector: string) =>
  selector
    .replace(/:not\(:focus-visible\)/g, "")
    .replace(/:focus(-visible|-within)?(?![\w-])/g, "")
    .trim();

/** `/workbench-ui.css`, first in a plain page's head, rings these when the keyboard is on them: `button:focus-visible`. */
const PLAIN_RING = 101;
const RINGED = /^(button|input|select|textarea)$/;
/** What Tab passes by unless it is given a `tabindex`. */
const STILL = /^(div|span|p|li|ul|ol|img|svg|section|article|main|header|footer|h[1-6])$/;

interface Ring {
  /** The selector without its focus states. */
  readonly about: string;
  readonly weight: number;
  readonly at: number;
}

/** Every rule of the page that shows where the focus is, by the last word of what it is about. */
interface Rings {
  readonly by: ReadonlyMap<string, readonly Ring[]>;
  /** For `:focus-within`, what the boxes are called. */
  readonly within: readonly string[];
  /** Every class whose rule shows the focus of what wears it. */
  readonly worn: ReadonlySet<string>;
}

const lastWord = (selector: string) => /[\w-]+(?=[^\w-]*$)/.exec(selector)?.[0] ?? "";

const rings = new WeakMap<ScanContext, Rings>();
function ringsOf(context: ScanContext): Rings {
  const known = rings.get(context);
  if (known !== undefined) return known;
  const by = new Map<string, Ring[]>();
  const within: string[] = [];
  const worn = new Set<string>();
  for (const source of context.sources)
    for (const rule of source.rules) {
      // `@apply focus-visible:ring-2`, in the rule for a component's class.
      const applied = rule.applied
        .flatMap((list) => list.text.split(/\s+/))
        .filter(
          (c) =>
            (/(^|:)(group-)?(focus|has-\[.*focus)/.test(c) && !/:outline-none$/.test(c)) ||
            // A field that is there only while it is typed in wears its ring all the time.
            /^ring-ring(\/|$)/.test(c),
        );
      for (const c of applied) {
        const group = /group-focus(?:-visible|-within)?(\/[\w-]+)?:/.exec(c);
        if (group !== null) worn.add(`.group${group[1] ?? ""}`);
      }
      // `.box:has(> .field:focus)`: the box shows it for the field.
      if (applied.length > 0 || rule.declarations.some((d) => shows(d.property, d.value)))
        for (const s of rule.selectors)
          for (const inner of s.matchAll(/:has\(\s*>?\s*([^()]*):focus/g))
            for (const mark of parseSelector(inner[1]!).subject.marks) worn.add(mark);
      if (applied.length > 0)
        for (const s of rule.selectors) {
          for (const mark of parseSelector(s).subject.marks) worn.add(mark);
          if (applied.some((c) => /focus-within|has-/.test(c))) within.push(s);
        }
      if (!rule.declarations.some((d) => shows(d.property, d.value))) continue;
      for (const s of rule.selectors) {
        if (!FOCUS.test(s) || /:not\(:focus/.test(s)) continue;
        const about = subject(s);
        if (/:focus-within/.test(s)) {
          within.push(about);
          continue;
        }
        for (const mark of parseSelector(about).subject.marks) worn.add(mark);
        const word = about === "*" ? "" : lastWord(about);
        const ring = { about, weight: specificity(s), at: rule.at };
        by.set(word, [...(by.get(word) ?? []), ring]);
      }
    }
  const all = { by, within, worn };
  rings.set(context, all);
  return all;
}

const FIELD = /input|textarea|field|search|composer|editor|contenteditable/i;

/** Whether the element a selector names keeps a sign of the focus, or can never hold it. */
function replaced(rule: CssRule, selector: string, context: ScanContext): boolean {
  const about = subject(selector);
  const weight = specificity(selector);
  const known = named(context, parseSelector(about));
  const tag = /^[a-z][\w-]*/.exec(about.split(/[\s>+~]+/).pop()!)?.[0];
  if (known.length > 0 ? !known.some(reachable) : tag !== undefined && STILL.test(tag)) return true;
  if (
    context.surface === "app-plain" &&
    weight < PLAIN_RING &&
    (tag !== undefined
      ? RINGED.test(tag)
      : /[.#][\w-]+/.test(about) && known.every((e) => RINGED.test(e.tag)))
  )
    return true;
  const { by, within } = ringsOf(context);
  // A ring on the box around a field counts for the field in it.
  if (within.length > 0 && (FIELD.test(about) || within.some((w) => FIELD.test(w)))) return true;
  return [...(by.get("") ?? []), ...(by.get(lastWord(about)) ?? [])].some(
    (ring) =>
      (ring.about === "" || ring.about === "*" || about.endsWith(ring.about)) &&
      (ring.weight > weight || (ring.weight === weight && ring.at >= rule.at)),
  );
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

const APPS: Partial<Record<Surface, string>> = {
  product: "`outline-none focus-visible:ring-2 focus-visible:ring-ring`",
  "app-tsx": "`:focus-visible { outline: var(--ui-focus-ring); outline-offset: 2px; }`",
  "app-plain":
    "no such line, the page rings its controls already; on another element `:focus-visible { outline: 2px solid var(--wb-accent); }`",
  standalone: "`:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }`",
};

/** In a kit box that shows the focus of what is in it: `<Card interactive>`, `<InputGroup>`. */
const framed = (element: Element): boolean =>
  attribute(element, "data-slot")?.value === "input-group-control" ||
  [...ancestors(element)].some(
    (up) => /^[A-Z]/.test(up.tag) && attribute(up, "interactive") !== undefined,
  );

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
          (/^outline(-color)?$/.test(d.property) && /^transparent\b/.test(d.value)) ||
          // It takes the ring along; only where it says what it resets is that a control.
          (d.property === "all" &&
            /^(unset|initial)\b/.test(d.value) &&
            rule.selectors.some((s) =>
              parseSelector(s).subject.marks.some((m) =>
                /^(button|input|select|textarea|a|summary)$/.test(m),
              ),
            )),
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
          !replaced(
            rule,
            rule.parents.length > 0 ? s.replace("&", rule.parents[rule.parents.length - 1]!) : s,
            context,
          ),
      );
      if (bare !== undefined)
        yield { at: off.at, found: `${off.property}: ${off.value} on ${bare}` };
    }
    const { worn } = ringsOf(context);
    const ringed = (element: Element, classes: readonly ClassToken[]) => {
      const slot = attribute(element, "data-slot")?.value;
      return (
        worn.has(`[data-slot="${String(slot)}"]`) ||
        classes.some(
          (c) =>
            worn.has(`.${c.utility}`) ||
            // `group/wheel`: a row inside shows it, by `group-focus-visible/wheel:…`.
            (/^group(\/|$)/.test(c.utility) &&
              new RegExp(`group-focus(-visible|-within)?${c.utility.slice(5)}:`).test(source.text)),
        )
      );
    };
    for (const { classes, element } of source.classes) {
      const off = classes.find((c) => /^outline-(none|hidden|0)$/.test(c.utility));
      if (
        off === undefined ||
        element === null ||
        !/^[a-z]/.test(element.tag) ||
        element.spread ||
        !tabbable(source, element) ||
        framed(element)
      )
        continue;
      if (
        ringed(element, classes) ||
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
