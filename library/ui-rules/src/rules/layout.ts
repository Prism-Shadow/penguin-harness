/** Layout: what is on top, how wide a page may insist on being, and what lies under it. */
import { ancestors, attribute, type Element } from "../read/markup.js";
import { componentAt, type Declaration, type Source } from "../read/source.js";
import type { Rule, ScanContext } from "../types.js";
import { lengthsIn, widthLimits } from "./values.js";

export const rawLayer: Rule = {
  id: "raw-z-index",
  level: "problem",
  weight: 68,
  surfaces: ["product", "app-tsx", "app-plain"],
  says: "z-index picked as a number",
  why: "A number is right against the surfaces its author looked at; a menu or a dialog opened later ends up under it.",
  how: "A number in a z-index, a zIndex or a z-… class. In an app page, below 10 is fine: that orders things inside one box.",
  instead: {
    product:
      "a layer by what it is for: `z-sticky`, `z-raised`, `z-menu`; a dialog or menu component brings its own",
    "app-tsx":
      "`<Modal>`, `<Menu>` or `<Tooltip>`, which open on top by themselves; `z-index: 1` inside a page's own box",
    "app-plain":
      "`<dialog>` with `showModal()`, or the `popover` attribute: both open on top with no number; `z-index: 1` inside a page's own box",
  },
  bad: {
    surface: "app-plain",
    path: "ui/style.css",
    text: ".menu {\n  position: absolute;\n  z-index: 9999;\n}\n",
  },
  good: {
    surface: "app-plain",
    path: "ui/style.css",
    text: ".sheet {\n  isolation: isolate;\n}\n.sheet header {\n  position: sticky;\n  z-index: 1;\n}\n",
  },
  *find(source, { surface }) {
    const allowed = (n: number) => surface !== "product" && Math.abs(n) < 10;
    for (const d of source.declarations) {
      if (d.property !== "z-index" && !/^--(.*z-?index|(z|layer)-)/.test(d.property)) continue;
      const number = /^-?\d+$/.exec(d.value.replace(/\s*!important$/, ""));
      if (number !== null && !allowed(Number(number[0])))
        yield { at: d.valueAt, found: `z-index: ${number[0]}` };
    }
    for (const { classes } of source.classes)
      for (const c of classes) {
        const number = /^-?z-(?:\[)?(-?\d+)\]?$|^\[z-index:(-?\d+)\]$/.exec(c.utility);
        const n = number === null ? null : Number(number[1] ?? number[2]);
        if (n !== null ? !allowed(n) : /^-?z-\[(?!var|--)/.test(c.utility))
          yield { at: c.at, found: c.token };
      }
  },
};

/** What is laid over the app, or is the app's own frame: its room is the window. */
const OVERLAY = /(Dialog|Sheet|Drawer|Modal|Popover|Lightbox|Menu|Toast|Command|Palette)\w*$/;
const WINDOWED =
  /(dialog|sheet|drawer|modal|popover|lightbox|palette)[\w-]*\.\w+$|(^|\/)(web-app|rescue|pages)\/|(^|\/)window-/;
/** Whether the file draws one overlay, or a page with a window of its own. */
const windowed = ({ path, text, elements }: Source) =>
  WINDOWED.test(path) ||
  /\b(min-)?h-(screen|dvh|\[100[ds]?vh\])/.test(text) ||
  (elements.some((e) => /^(Dialog|Sheet|Drawer)Content$/.test(e.tag)) &&
    (text.match(/^export (default )?(async )?(function|const) [A-Z][a-z]/gm) ?? []).length === 1);
/** Classes that change where things go; a wider gap, padding or cap in a wide window harms nobody. */
const PLACES =
  /^-?(grid|flex|inline|block|hidden|table|contents|col|row|order|basis|w|min-w|size|float|absolute|fixed|static|relative|sticky|justify|items|self|place)\b/;

export const windowWidth: Rule = {
  id: "window-width",
  level: "advice",
  weight: 20,
  surfaces: ["product", "app-tsx"],
  says: "laid out by the window's width, not by the room it has",
  why: "A panel beside the chat is narrow in a wide window: the layout meant for a wide one squeezes into it.",
  how: "A sm:… to 2xl: variant, on a class that places things, a width media query, or a script that compares the window's width. A workbench page is a frame, whose window is the page itself, so only what is drawn in the app's own document (`src/web/`) is asked; an overlay and the app's own frame are sized by the window.",
  instead: {
    product: "`@container` on the parent and `@md:` in place of `md:`",
    "app-tsx": "`container-type: inline-size` on the parent and `@container (min-width: 40rem)`",
  },
  bad: {
    surface: "product",
    path: "panel.tsx",
    text: 'export const Panel = () => <div className="grid gap-4 md:grid-cols-2" />;\n',
  },
  good: {
    surface: "product",
    path: "panel.tsx",
    text: 'export const Panel = () => <div className="@container"><div className="grid gap-4 @md:grid-cols-2" /></div>;\n',
  },
  *find(source, { surface }) {
    if (surface !== "product" && !/(^|\/)src\/web\//.test(source.path)) return;
    if (windowed(source)) return;
    for (const { classes, element } of source.classes) {
      const c = classes.find(
        (x) =>
          PLACES.test(x.utility) &&
          x.variants.some((v) => /^(max-)?(sm|md|lg|xl|2xl)$|^(min|max)-\[/.test(v)),
      );
      if (c === undefined) continue;
      if (
        element !== null &&
        [element, ...ancestors(element)].some(
          // `side`: a popup, placed beside what opened it.
          (e) => OVERLAY.test(e.tag) || attribute(e, "side") !== undefined,
        )
      )
        continue;
      if (OVERLAY.test(componentAt(source, c.at))) continue;
      yield { at: c.at, found: c.token };
    }
    let media = "";
    for (const rule of source.rules) {
      const query = rule.atRules.find((a) => /^@media\b/.test(a) && /width/.test(a));
      if (query !== undefined && query !== media) yield { at: rule.at, found: query };
      media = query ?? "";
    }
    for (const part of source.code) {
      for (const m of part.code.matchAll(/\bwindow\.innerWidth\s*[<>]=?\s*\d+/g))
        yield { at: part.base + m.index, found: m[0] };
    }
  },
};

const WIDEST = 320;
/** The widths Tailwind's steps from 80 up stand for, in pixels. */
const step = (utility: string): number | null => {
  const m = /^(?:min-)?w-(?:\[([\d.]+)(px|rem)\]|(\d+(?:\.5)?))$/.exec(utility);
  if (m === null) return null;
  return m[3] === undefined ? Number(m[1]) * (m[2] === "px" ? 1 : 16) : Number(m[3]) * 4;
};

/** The least width of a grid's columns: a flexible one counts as nothing, a repeated one as often as it is. */
function columns(value: string): number {
  let sum = 0;
  const single = value.replace(
    /repeat\(\s*([\w-]+)\s*,((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g,
    (_, times: string, list: string) => {
      sum += columns(list) * (/^\d+$/.test(times) ? Number(times) : 1);
      return " ";
    },
  );
  for (const m of single.matchAll(
    /minmax\(\s*([\d.]+)(px|rem)|(?<![\w.]|[(,]\s*)([\d.]+)(px|rem)/g,
  ))
    sum += Number(m[1] ?? m[3]) * ((m[2] ?? m[4]) === "px" ? 1 : 16);
  return sum;
}

/** Whether a rule for the same thing lifts the width in a narrow page, or caps it in any. */
function gives(source: Source, d: Declaration, width: number): boolean {
  const own = d.rule!;
  if (widthLimits(own.atRules, "min").some((least) => least >= Math.min(width, 480))) return true;
  if (own.atRules.some((a) => /^@(media print|keyframes|font-face)/.test(a))) return true;
  return source.rules.some((rule) => {
    if (!rule.selectors.some((s) => own.selectors.includes(s))) return false;
    const capped = rule.declarations.some(
      (x) =>
        (x.property === "max-width" &&
          !(d.property === "min-width") &&
          /%|v[wi]|min\(|fit-content|stretch/.test(x.value)) ||
        (x.property === "overflow-x" &&
          rule === own &&
          /auto|scroll/.test(x.value) &&
          d.property === "grid-template-columns"),
    );
    if (capped && widthLimits(rule.atRules, "min").length === 0) return true;
    return (
      widthLimits(rule.atRules, "max").some((most) => most >= WIDEST) &&
      rule.declarations.some(
        (x) =>
          (x.property === d.property && x.value !== d.value) ||
          (x.property === "display" && x.value === "none"),
      )
    );
  });
}

export const fixedWidth: Rule = {
  id: "fixed-width",
  level: "problem",
  weight: 72,
  surfaces: ["product", "app-tsx", "app-plain", "standalone"],
  says: "width that cannot shrink to a 320px panel or phone",
  why: "The page is cut off or scrolls sideways when it is opened beside the chat or on a phone.",
  how: "A width, min-width or column set above 320px with nothing that lifts it for a narrow page; wide content in its own scroller is left alone.",
  instead: {
    product: "`w-full max-w-md`; a wide table or board inside its own `overflow-x-auto` box",
    "app-tsx": "`width: min(480px, 100%)`",
    "app-plain":
      "`width: min(480px, 100%)`; columns: `grid-template-columns: repeat(auto-fit, minmax(min(16rem, 100%), 1fr))`",
    standalone:
      "`width: min(480px, 100%)`; columns: `grid-template-columns: repeat(auto-fit, minmax(min(16rem, 100%), 1fr))`",
  },
  bad: { surface: "app-plain", path: "ui/style.css", text: ".form {\n  width: 480px;\n}\n" },
  good: {
    surface: "app-plain",
    path: "ui/style.css",
    text: ".form {\n  width: 480px;\n  max-width: 100%;\n}\n@media (min-width: 800px) {\n  .side {\n    width: 400px;\n  }\n}\n",
  },
  *find(source) {
    const scroller = source.rules.some((r) =>
      r.declarations.some((d) => /^overflow(-x)?$/.test(d.property) && /auto|scroll/.test(d.value)),
    );
    for (const d of source.declarations) {
      if (!/^(min-)?(width|inline-size)$|^grid-template-columns$|^flex(-basis)?$/.test(d.property))
        continue;
      let width: number | null = null;
      if (d.property === "grid-template-columns") width = columns(d.value);
      else if (/^flex/.test(d.property))
        width = /^0\s+0\s/.test(d.value) ? (lengthsIn(d.value)[0]?.px ?? null) : null;
      else if (/^[\d.]+(px|rem|pt)(\s*!important)?$/.test(d.value))
        width = lengthsIn(d.value)[0]?.px ?? null;
      if (width === null || width <= WIDEST) continue;
      if (d.rule !== null ? gives(source, d, width) : d.element === null || inline(source, d))
        continue;
      if (d.property.startsWith("min-") && scroller) continue;
      yield {
        at: d.valueAt,
        found: `${d.property}: ${d.value}`,
        write: d.property === "width" ? `width: min(${d.value}, 100%)` : undefined,
      };
    }
    for (const { classes, element, handed } of source.classes)
      for (const c of classes) {
        const grid = /^grid-cols-\[(.+)\]$/.exec(c.utility)?.[1];
        const width = grid === undefined ? step(c.utility) : columns(grid.replaceAll("_", " "));
        if (
          width === null ||
          width <= WIDEST ||
          c.variants.some((v) => /^@?(sm|md|lg|xl|\d?xl|min-)|^group|^data|^print/.test(v))
        )
          continue;
        const least = c.utility.startsWith("min-");
        if (
          !least &&
          classes.some((x) => /^max-w-/.test(x.utility) && !/^max-w-none$/.test(x.utility))
        )
          continue;
        if (
          least &&
          (scrolls(source, element) || (handed !== undefined && SCROLLER.test(handed.tag)))
        )
          continue;
        // A constant's class string may meet its cap where it is used, and a component may bring one.
        if (handed === undefined && (element === null || (!/^[a-z]/.test(element.tag) && !least)))
          continue;
        yield {
          at: c.at,
          found: c.token,
          write: least || grid !== undefined ? undefined : `w-full max-${c.utility}`,
        };
      }
  },
};

function inline(source: Source, d: Declaration): boolean {
  return (
    source.declarations.some(
      (x) => x.element === d.element && x !== d && x.property === "max-width",
    ) ||
    /^(canvas|svg|img|video|col|iframe)$/.test(d.element!.tag) ||
    (d.property === "min-width" && (d.element === null || scrolls(source, d.element)))
  );
}

/** Components that bring their own sideways scroller. */
const SCROLLER = /^(Table|ScrollArea|PageFrameBleed)/;

function scrolls(source: Source, element: Declaration["element"]): boolean {
  for (let up = element?.parent ?? null; up !== null; up = up.parent) {
    const list = attribute(up, "class");
    if (SCROLLER.test(up.tag)) return true;
    if (
      list !== undefined &&
      /overflow(-x)?-(auto|scroll)|scroll/.test(source.text.slice(list.range.at, list.range.end))
    )
      return true;
    const style = attribute(up, "style");
    if (style !== undefined && /overflow/.test(source.text.slice(style.range.at, style.range.end)))
      return true;
  }
  return false;
}

/** The first real element a component returns: only context providers and fragments around it. */
function outermost(element: Element | null): boolean {
  for (let up = element?.parent; up !== null; up = up.parent)
    if (
      up === undefined ||
      !/^$|Provider$|Context$|^(React\.)?(Fragment|Suspense|StrictMode)$/.test(up.tag)
    )
      return false;
  return true;
}

const CLEAR = /^(transparent|none|inherit|initial|unset|revert|0(\s|$))/;
const ROOT = /^(html|body|:root|#root|#app|\.app)$/;

/** `var(--bg)` as what `--bg` is declared to be, one step. */
function resolved(value: string, context: ScanContext): string {
  const name = /^var\(\s*(--[\w-]+)\s*\)$/.exec(value)?.[1];
  if (name === undefined || !context.declared.has(name)) return value;
  for (const source of context.sources)
    for (const d of source.declarations) if (d.property === name) return d.value;
  return value;
}

export const pageBackground: Rule = {
  id: "page-background",
  level: "problem",
  weight: 66,
  surfaces: ["product", "app-tsx", "app-plain"],
  says: "page paints its own background over the app's",
  why: "The person's wallpaper and the theme's page colour show behind every other page and vanish on this one.",
  how: "A background on html, body, the root element or a box as tall as the window. The app's opaque page colour, asked for by its name, is allowed on body.",
  instead: {
    product:
      '`data-wallpaper-surface="canvas"` on the element that carries `bg-background`, or no background',
    "app-tsx":
      "no background on the page; for a solid sheet `body { background: var(--ui-canvas); }`",
    "app-plain":
      "no background on the page; for a solid sheet `body { background: var(--wb-canvas); }`",
  },
  bad: {
    surface: "app-plain",
    path: "ui/style.css",
    text: "body {\n  margin: 0;\n  background: var(--wb-surface);\n}\n",
  },
  good: {
    surface: "app-plain",
    path: "ui/style.css",
    text: "body {\n  background: var(--wb-canvas);\n}\n.card {\n  background: var(--wb-surface);\n}\n",
  },
  *find(source, context) {
    const { surface } = context;
    const canvas = (value: string) =>
      /^var\(\s*--(wb|ui)-canvas\b[^;]*\)$/.test(resolved(value, context));
    if (surface !== "product")
      for (const rule of source.rules) {
        if (rule.atRules.some((a) => /^@media print\b/.test(a))) continue;
        const paint = rule.declarations.find(
          (d) =>
            /^background(-color|-image)?$/.test(d.property) &&
            !CLEAR.test(d.value) &&
            !canvas(d.value),
        );
        if (paint === undefined) continue;
        const roots = rule.selectors.filter(
          (s) =>
            ROOT.test(s.replace(/(\[[^\]]*\]|\.(dark|light)|:not\([^)]*\))+$/, "")) ||
            /^(:root|html)\S*\s+body$/.test(s),
        );
        const tall = rule.declarations.some(
          (d) => /^(min-)?(height|block-size)$/.test(d.property) && /^100[ds]?vh$/.test(d.value),
        );
        const over = rule.declarations.some(
          (d) => d.property === "position" && /fixed|absolute/.test(d.value),
        );
        if (
          roots.length > 0 ||
          (tall &&
            !over &&
            !rule.selectors.some((s) => /side|nav|rail|drawer|modal|dialog/i.test(s)))
        )
          yield {
            at: paint.at,
            found: `${roots[0] ?? rule.selector} { ${paint.property}: ${paint.value.slice(0, 40)} }`,
          };
      }
    for (const part of source.code)
      for (const m of part.code.matchAll(
        /\bdocument\.(body|documentElement)\.style\.background(Color)?\s*=(?!=)\s*(.*)/g,
      ))
        if (!/^["'`]\s*["'`]/.test(m[3]!))
          yield { at: part.base + m.index, found: `${m[1]}.style.background` };
    // The same on an element's own style: `minHeight: "100vh"` with a background.
    const styled = new Map<Element, Declaration[]>();
    for (const d of source.declarations)
      if (d.element !== null) styled.set(d.element, [...(styled.get(d.element) ?? []), d]);
    for (const own of styled.values()) {
      const paint = own.find(
        (d) =>
          /^background(-color|-image)?$/.test(d.property) &&
          !CLEAR.test(d.value) &&
          !canvas(d.value),
      );
      const tall = own.some(
        (d) => /^(min-)?(height|block-size)$/.test(d.property) && /^100[ds]?vh$/.test(d.value),
      );
      const over = own.some((d) => d.property === "position" && /fixed|absolute/.test(d.value));
      const root = surface !== "product" && /^(html|body)$/.test(paint?.element?.tag ?? "");
      if (paint !== undefined && ((tall && !over) || root))
        yield {
          at: paint.at,
          found: `${paint.property}: ${paint.value.slice(0, 40)} on ${root ? "the page" : "a full-height box"}`,
        };
    }
    for (const { classes, element } of source.classes) {
      const paint = classes.find(
        (c) =>
          c.variants.length === 0 &&
          (/^bg-(background|canvas|surface|white|black|card|muted)$/.test(c.utility) ||
            /^bg-[a-z]+-\d{2,3}$/.test(c.utility)),
      );
      if (paint === undefined) continue;
      const has = (pattern: RegExp) =>
        classes.some((c) => c.variants.length === 0 && pattern.test(c.utility));
      const window = has(/^(min-)?h-(screen|dvh|svh|\[100[ds]?vh\])$/);
      const whole =
        surface === "product" &&
        has(/^(min-)?h-full$/) &&
        (has(/^w-full$/) || outermost(element)) &&
        !has(/^(absolute|fixed)$/);
      if (!window && !whole) continue;
      // A frame's fill is the paper of the document inside it.
      if (element?.tag === "iframe") continue;
      if (
        element !== null &&
        (element.spread ||
          element.tag === "WallpaperSurface" ||
          attribute(element, "data-wallpaper-surface") !== undefined)
      )
        continue;
      yield { at: paint.at, found: `${paint.token} on a full-height box` };
    }
  },
};
