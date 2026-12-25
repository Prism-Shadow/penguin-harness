/**
 * How much of a set of screens is drawn with the component library they belong to, and every place
 * that is not. The rules (./rules) say what is wrong; this counts what is made by hand, right or
 * wrong, so that it can be ported and then only get less.
 */
import type { ClassToken } from "./read/classes.js";
import { attribute, HOLE, type Element } from "./read/markup.js";
import { leftOut, readable, readSource, type Source } from "./read/source.js";
import { rawControl } from "./rules/controls.js";
import { allowances, isReason } from "./scan.js";
import type { ScanContext, ScanFile, Surface } from "./types.js";

/** What is counted, in the order of a report. */
export const HAND_KINDS = {
  "raw-control": "raw button, field or dialog",
  role: "control made from a role",
  svg: "picture drawn in place",
  box: "box made by hand",
  size: "one-off size",
  color: "one-off colour",
  shadow: "one-off shadow",
  width: "own width the layout turns at",
  reach: "reaching into a component's parts",
  forced: "forced class",
  css: "own CSS over a part of the library",
  repeat: "the same composition in several places",
  twin: "own component with a twin in the library",
  frame: "a ground, a line or a shadow put on a part from outside",
  resized: "a part's own height, padding, type or corner changed from outside",
  before: "the library of before: an import of it, its sheet, its classes",
} as const;
export type HandKind = keyof typeof HAND_KINDS;

export interface Hand {
  readonly kind: HandKind;
  readonly path: string;
  readonly line: number;
  /** The code of the place, short. */
  readonly found: string;
  /** What it stands beside: the library's part, or the other places of a composition. */
  readonly beside?: string;
  /** Why it stays: from `ui-allow hand-size: the row's measured height` on the line above, as the UI rules read it. */
  readonly reason?: string;
}

export interface LibraryParts {
  /** The package the screens import: `@prismshadow/penguin-kit`. */
  readonly from: string;
  /** What it exports with a capital: its components. */
  readonly components: ReadonlySet<string>;
  /** The `data-slot` names its own sources give their parts. */
  readonly slots: ReadonlySet<string>;
  /** The package it replaces; what is still drawn with that one is counted. */
  readonly before?: string;
  /** These files are the library: they take its parts from beside themselves, and what makes a part is no finding. */
  readonly inside?: boolean;
}

/** What one file draws. */
export interface Drawn {
  readonly path: string;
  /** Elements that are a component of the library. */
  readonly parts: number;
  /** Host elements that draw something themselves: a ground, a line, a corner, a shadow, text of a look of its own, a control, a picture. */
  readonly byHand: number;
  /** Host elements that only place what is in them, and words that wear nothing. */
  readonly plain: number;
}

export interface KitUse {
  readonly files: readonly Drawn[];
  readonly hands: readonly Hand[];
  /** Excuses for something by hand that excuse nothing: the place is gone, or the kind is misspelt. */
  readonly unused: readonly {
    readonly path: string;
    readonly line: number;
    readonly kind: string;
  }[];
}

const HOST = /^((?:motion|m)\.)?[a-z][\w-]*$/;
/** Inside an `<svg>`: strokes of a picture that is counted once. */
const STROKES =
  /^(motion\.|m\.)?(path|g|circle|rect|line|polyline|polygon|ellipse|defs|stop|text|tspan|mask|use|clipPath|linearGradient|radialGradient|title|filter|fe[A-Z]\w*|pattern|image)$/;
const ROLES: Readonly<Record<string, string>> = {
  progressbar: "Progress",
  meter: "Progress",
  slider: "Slider",
  separator: "Separator",
  tree: "Tree",
  treeitem: "Tree",
  radiogroup: "RadioGroup",
  toolbar: "ButtonGroup",
  alert: "Alert",
};

const bare = (tag: string) => tag.replace(/^(motion|m)\./, "");
/** The value in `w-[12px]`, without what a variable or the theme decides. */
const arbitrary = (utility: string) => /^(-?[a-z][a-z-]*?)-\[(.+)\](?:\/\d+)?$/.exec(utility);
const SIZED =
  /^-?(w|h|size|min-w|max-w|min-h|max-h|p[xytrbles]?|m[xytrbles]?|gap(-[xy])?|space-[xy]|inset(-[xy])?|top|left|right|bottom|start|end|basis|text|leading|tracking|rounded(-[a-z]+)?|border(-[a-z])?|translate-[xy]|indent|scroll-[mp][xytrbl]?|outline-offset|ring|stroke)$/;
const LENGTH = /^-?(\d*\.)?\d+(px|r?em|ch|vh|vw|dvh|svh|%)$|^(calc|min|max|clamp)\(/;
/** A share of the letters or the line beside it: it follows the text, which is on the scale. (`1lh` is no length above.) */
const BY_TEXT =
  /^-?(\d*\.)?\d+em$|^calc\((?=.*\dlh)(?:[-+*/() _]|(?:\d*\.)?\d+(?![\d.])(?:lh|em|%)?)+\)$/;
const COLOR = /#[\da-f]{3,8}\b|\b(rgb|hsl|oklch|oklab|color-mix|lab|lch)a?\(/i;
/** Read from the theme, the library or the element itself: the size is somebody's rule, not this line's. */
const NAMED = /var\(--|--spacing\(|^--/;

const SHAPED = /^rounded(?!-none)(-|$)/;
const GROUND =
  /^(bg-(?!transparent|none|clip|origin|cover|center|no-repeat|\[length)|shadow(-|$)|ring(-|$)|border(-[trblxyse])?(-\d)?$|border-(border|input|line|muted|primary))/;
/** A line, a ring or a shadow all around: a box, also where its corners are square. */
const FRAMED = /^(border(-[1-9])?|ring(-[1-9])?|shadow(-(?!none)\w+)?)$/;
const FILLED = /^bg-(?!transparent|none|clip|origin|cover|center|no-repeat|\[length)/;
/** As thin as a bar, a line, a mark or a dot. */
const THIN = /^(h|w|size)-(px|[0-6](\.\d+)?|\[(\d{0,2}(\.\d+)?px|[01]?(\.\d+)?r?em)\])$/;
/** The ground a row gets under the pointer. */
const ROW_LIGHT = /^bg-(muted|secondary)(\/|$)/;
/** What a part has from the library: a line, a shadow, a ground. How round it is, the screen may say. */
const FRAME =
  /^(border(-[trblxy])?(-[1-9])?|border-dashed|ring(-[1-9])?|shadow(-(?!none)\w+)?|bg-(?!transparent|none|clip|origin|cover|center|no-repeat|\[length)\S+)$/;
/** Parts that come in sizes: how tall, how wide inside, in which type and how round is theirs to say. */
const SIZES =
  /^(Button|Badge|Input|SearchInput|Textarea|SelectTrigger|NativeSelect|Toggle|ToggleGroupItem|SegmentedItem|TabsTrigger|Checkbox|Switch|Kbd|Card)$/;
const RESIZE =
  /^((h|size|p[xytrblse]?)-(?!full|auto|fit|px$)\S+|text-(xs|sm|base|lg|13|\d?xl)|rounded(-\S+)?)$/;
const LOOK =
  /^(bg-(?!transparent|clip|origin)|border(-|$)|ring(-|$)|shadow(-|$)|rounded(-|$)|divide-|outline-|text-(xs|sm|base|lg|\d?xl|muted|foreground|primary|destructive|success|warning|info|secondary|accent|card|\[)|font-(medium|semibold|bold|mono)|fill-|stroke-|animate-|backdrop-|line-through|uppercase|underline$)/;

const short = (text: string, most = 90) => {
  const one = text.replace(/\s+/g, " ").replaceAll(HOLE, "·").trim();
  return one.length > most ? `${one.slice(0, most)}…` : one;
};

/**
 * What is made by hand wherever a library is made: its controls, their boxes and pictures, its own
 * sheet, and a part that places what is inside it.
 */
export const MAKES_A_PART: ReadonlySet<HandKind> = new Set([
  "raw-control",
  "role",
  "svg",
  "box",
  "css",
  "twin",
  "frame",
  "reach",
]);

/**
 * A part without round corners: a frame all around, a bar or a mark in a colour of its own, a row
 * that lights up. The ground of a whole page or of one side of it is no part.
 */
function square(own: readonly ClassToken[], tag: string): boolean {
  // Of the element itself: not of its text, of what is in it or of what it draws before a word.
  const itself = (c: ClassToken) =>
    !reaches(c) && !c.variants.some((v) => /^(before|after|placeholder|selection|marker)$/.test(v));
  const has = (pattern: RegExp, still = false) =>
    own.some((c) => pattern.test(c.utility) && itself(c) && (!still || c.variants.length === 0));
  if (has(FRAMED, true) && !has(/^(border|ring|shadow)-transparent$/, true)) return true;
  if (has(/^bg-accent(-|\/|$)/)) return true;
  if (own.some((c) => c.variants.includes("hover") && ROW_LIGHT.test(c.utility) && itself(c)))
    return true;
  // Nothing in it, no ground, and a line on one side: it is there to be that line.
  if (/\/>$/.test(tag) && !has(FILLED) && has(/^border-[trblxyse](-[1-9])?$/, true)) return true;
  const painted = /\bstyle=\{\{[^]*?\bbackground(Color)?\b/.test(tag);
  return (has(FILLED) && has(THIN)) || (painted && (has(THIN) || has(SHAPED)));
}

/** The part a box by hand most looks like, from its tag and what it wears. */
function nearest(tag: string, own: readonly ClassToken[]): string {
  const wears = (pattern: RegExp) => own.some((c) => pattern.test(c.utility));
  if (tag === "iframe") return "HtmlPreview";
  if (tag === "video") return "Video";
  if (tag === "img") return "Image";
  if (tag === "pre") return "CodeBlock";
  if (wears(/^border-dashed$/)) return wears(/^absolute$/) ? "FileUploadOverlay" : "Empty";
  if (/^(ul|ol)$/.test(tag) || wears(/^divide-y/)) return "ItemGroup";
  if (wears(/^overflow-(y-)?auto$/)) return "ScrollArea";
  if (wears(/^rounded-full$/))
    return wears(/^(size|h)-(px|[0-2](\.5)?|\[.*\])$/) ? "StatusDot" : "Badge";
  if (wears(/^size-/) && wears(/^(items-center|place-content-center)$/)) return "ItemMedia";
  return tag === "span" ? "Badge" : "Card";
}

/** What each file calls the library's components: `Row` for `import { Item as Row }`. */
function imported(
  text: string,
  { from, components, inside }: Partial<LibraryParts> & { readonly from: string },
): { names: Map<string, string>; all: Set<string> } {
  const names = new Map<string, string>();
  const all = new Set<string>();
  for (const m of text.matchAll(
    /\bimport\s+(?!type\b)(?:\*\s*as\s+([\w$]+)|\{([^}]*)\})\s*from\s*["']([^"']+)["']/g,
  )) {
    const beside = inside === true && m[3]!.startsWith(".");
    if (m[3] !== from && !m[3]!.startsWith(`${from}/`) && !beside) continue;
    if (m[1] !== undefined) all.add(m[1]);
    for (const one of m[2]?.replace(/\/\*.*?\*\/|\/\/.*$/gms, "").split(",") ?? []) {
      const [name, as] = one.trim().split(/\s+as\s+/);
      if (name === undefined || !/^[A-Z]/.test(name)) continue;
      if (!beside || components?.has(name) === true) names.set(as ?? name, name);
    }
  }
  return { names, all };
}

const groupsOf = (source: Source) => {
  const by = new Map<Element, ClassToken[]>();
  for (const { element, classes, handed } of source.classes) {
    if (element === null || handed !== undefined) continue;
    by.set(element, [...(by.get(element) ?? []), ...classes]);
  }
  return by;
};

/** Written with `!`, so that it wins over the part's own class. */
const isForced = (c: ClassToken): boolean =>
  /^(!|.*!$)/.test(c.token.slice(c.token.lastIndexOf(":") + 1));

/** Reaches from an element into what a component drew inside it. */
function reaches(token: ClassToken): boolean {
  // `*://*/api/*` is an address.
  if (token.utility.startsWith("/")) return false;
  return token.variants.some((v) => {
    if (/^\*{1,2}$/.test(v)) return true;
    const selector = /^\[(.*)\]$/.exec(v)?.[1];
    if (selector === undefined || !selector.includes("&")) return false;
    // `[.dark_&]` and `[&:hover]` speak of the element itself.
    return /&[^,]*?(_|>|\+|~)/.test(selector.replace(/\([^)]*\)|\[[^\]]*\]/g, ""));
  });
}

const WORDS: Readonly<Record<string, string>> = {
  Chip: "Badge",
  Pill: "Badge",
  Tag: "Badge",
  Loader: "Spinner",
  Loading: "Spinner",
  Modal: "Dialog",
  Tip: "Tooltip",
  Hint: "Tooltip",
  EmptyState: "Empty",
  Notice: "Alert",
  Banner: "Alert",
  Callout: "Alert",
  Callouts: "Alert",
  Meter: "Progress",
  Ring: "Progress",
  Tile: "Card",
  Segments: "Segmented",
  Copy: "CopyButton",
  Stats: "Stat",
  Figures: "Stat",
  Gauge: "Progress",
  Dot: "StatusDot",
  Collapse: "Collapsible",
};

/** Words for a place on a screen, not for a part: `SecurityPolicySection` need not be a Section. */
const PLACES = /(Section|Table|Item|Rows?|Bar|Toolbar|Select|Field|Status|Icon|Label|Input|Tree)$/;

const longest = (names: ReadonlySet<string>, name: string) =>
  [...names].filter((n) => n.length > 3 && name.endsWith(n)).sort((a, b) => b.length - a.length)[0];

/** Every import of the library of before, its stylesheet for plain pages and each `wb-*` class. */
function ofBefore(source: Source, before: string | undefined) {
  const old = before !== undefined && source.text.includes(before);
  if (before === undefined || (!old && !/wb-|workbench-ui\.css/.test(source.text))) return [];
  const spoken = (at: number) => source.comments.some((c) => c.at <= at && at < c.end);
  const package_ = before.replace(/[/.]/g, "\\$&");
  const taken = new RegExp(
    `(?:\\b(?:import|export)\\s+(?:type\\s+)?([\\w$*{][^;"'\`]*?)\\s*from\\s*|\\bimport\\s*\\(\\s*|@import\\s+(?:url\\()?|\\bimport\\s+)["']${package_}(?:/[\\w./-]*)?["']|(?:href=|@import\\s+)["'][^"']*workbench-ui\\.css["']`,
    "g",
  );
  return [
    ...[...source.text.matchAll(taken)].map((m) => ({
      at: m.index,
      found: m[0],
      names: (m[1] ?? "").match(/\b[A-Z][a-z]\w*/g) ?? [],
    })),
    ...source.classes.flatMap(({ classes }) =>
      classes
        .filter((c) => /^wb-/.test(c.utility))
        .map((c) => ({ at: c.at, found: c.token, names: [] as string[] })),
    ),
  ].filter(({ at }) => !spoken(at));
}

/** Every component a file declares, with where. */
function declared(source: Source): { name: string; at: number }[] {
  return source.code.flatMap((part) =>
    [
      ...part.code.matchAll(
        /^(?:export\s+)?(?:default\s+)?(?:function\s+([A-Z]\w*)|const\s+([A-Z][a-z]\w*)\s*(?::[^=\n]*)?=\s*(?:memo|forwardRef|React\.memo|\(|function|<))/gm,
      ),
    ].map((m) => ({ name: (m[1] ?? m[2])!, at: part.base + m.index })),
  );
}

/**
 * The classes that stand on a part of the library, in its `className` or in a constant named there
 * (`className={cn(SIDEBAR_ROW, …)}`), with the part: a rule of ours on one of them restyles the part.
 */
function wornByParts(sources: readonly Source[], library: LibraryParts): Map<string, string> {
  const constants = new Map<string, string[]>();
  for (const { text } of sources)
    for (const m of text.matchAll(/\bconst\s+([A-Z][A-Z\d_]+)\s*=\s*(["'`])([^"'`$]*)\2/g))
      constants.set(m[1]!, [...(constants.get(m[1]!) ?? []), ...m[3]!.split(/\s+/)]);
  const on = new Map<string, string>();
  for (const source of sources) {
    const { names } = imported(source.text, library);
    if (names.size === 0) continue;
    const wears = worn(source);
    for (const element of source.elements) {
      const part = names.get(element.tag);
      if (part === undefined) continue;
      const tag = source.text.slice(element.at, element.open);
      const from = tag.indexOf("className");
      const named = from < 0 ? [] : (tag.slice(from).match(/\b[A-Z][A-Z\d_]+\b/g) ?? []);
      for (const name of [
        ...(wears.get(element) ?? []).filter((c) => c.variants.length === 0).map((c) => c.utility),
        ...named.flatMap((n) => constants.get(n) ?? []),
      ])
        // The window's own frame holds every page, and a rule about all that scrolls is about no part.
        if (!/^$|^ui-shell$|^overflow-/.test(name)) on.set(name, part);
    }
  }
  return on;
}

export function kitUse(
  files: readonly ScanFile[],
  library: LibraryParts,
  surface: Surface = "product",
): KitUse {
  const sources = files
    .filter((file) => readable(file.path) && leftOut(file) === null)
    .map((file) => readSource(file));
  const context: ScanContext = { surface, sources, declared: new Set() };
  const hands: Hand[] = [];
  const made = new Map<string, { source: Source; at: number; size: number }[]>();
  const read: Drawn[] = [];
  const onParts = sources.some((s) => s.rules.length > 0)
    ? wornByParts(sources, library)
    : new Map<string, string>();

  for (const source of sources) {
    let parts = 0;
    let plain = 0;
    const put = (kind: HandKind, at: number, found: string, beside?: string) => {
      if (library.inside === true && MAKES_A_PART.has(kind)) return;
      hands.push({
        kind,
        path: source.path,
        line: source.line(at),
        found: short(found),
        ...(beside === undefined ? {} : { beside }),
      });
    };
    const { names, all } = imported(source.text, library);
    const ofLibrary = (tag: string) => {
      const [first, rest] = tag.split(".") as [string, string?];
      return rest === undefined ? names.has(first) : all.has(first) || names.has(first);
    };
    const wears = worn(source);
    /** The host elements that draw something. */
    const drawn: Element[] = [];
    /** Those of them that are a box, a control or a picture: what a part is made of. */
    const shaped: Element[] = [];

    for (const hit of rawControl.find(source, context))
      put(hit.found.startsWith("role") ? "role" : "raw-control", hit.at, hit.found, hit.write);
    for (const element of source.elements) {
      if (element.tag === "") continue;
      if (!HOST.test(element.tag)) {
        if (!ofLibrary(element.tag)) continue;
        parts++;
        const dress = (wears.get(element) ?? []).filter(
          // Also only under the pointer or in the dark; what reaches further in is counted as that.
          (c) => FRAME.test(c.utility) && !reaches(c),
        );
        if (dress.length > 0)
          put("frame", element.at, `<${element.tag}> ${dress.map((c) => c.token).join(" ")}`);
        const own = names.get(element.tag) ?? "";
        const cut = (wears.get(element) ?? []).filter(
          (c) =>
            RESIZE.test(c.utility) &&
            SIZES.test(own) &&
            !isForced(c) &&
            !reaches(c) &&
            // How tall a card or a text box stands is the room its place gives it.
            !(/^(Card|Textarea)$/.test(own) && c.utility.startsWith("h-")),
        );
        if (cut.length > 0)
          put("resized", element.at, `<${element.tag}> ${cut.map((c) => c.token).join(" ")}`);
        continue;
      }
      const tag = bare(element.tag);
      if (STROKES.test(tag) && element.parent !== null) continue;
      const role = attribute(element, "role")?.value;
      const own = wears.get(element) ?? [];
      const looks = own.some((c) => LOOK.test(c.utility));
      const still = own.filter((c) => c.variants.length === 0);
      const box =
        (still.some((c) => SHAPED.test(c.utility)) && own.some((c) => GROUND.test(c.utility))) ||
        square(own, source.text.slice(element.at, element.open));
      // A `role="alert"` that is no box only speaks: the text says how it looks.
      if (typeof role === "string" && Object.hasOwn(ROLES, role) && (role !== "alert" || box))
        put("role", element.at, `role="${role}"`, ROLES[role]);
      // `<svg ...` stands in a sentence about pictures.
      if (tag === "svg" && !source.text.startsWith("<svg ...", element.at))
        put("svg", element.at, source.text.slice(element.at, element.open));
      if (box || /^(svg|button|input|select|textarea|dialog|progress)$/.test(tag))
        shaped.push(element);
      if (box) {
        const near = nearest(tag, own);
        const words = own.map((c) => c.token).join(" ");
        const known = library.components.has(near) ? near : undefined;
        put("box", element.at, `<${element.tag}> ${words}`, known);
      }
      if (
        looks ||
        /^(svg|button|input|select|textarea|dialog|table|img|video|hr|kbd|code|pre|progress)$/.test(
          tag,
        )
      )
        drawn.push(element);
      else plain++;
      if (own.length > 0) shape(element, source);
    }

    read.push({ path: source.path, parts, byHand: drawn.length, plain });

    // A box kept in a constant, or handed to a part for something inside it.
    for (const { classes, element } of source.classes) {
      const still = classes.filter((c) => c.variants.length === 0);
      if (element !== null || source.kind === "style") continue;
      const round = still.some((c) => SHAPED.test(c.utility));
      // One or two words may be anything: `"ring"` is also the name of a chart.
      const sure = classes.length > 2 || classes.some((c) => c.variants.length > 0);
      const edged = sure && square(classes, "");
      if (!(round && classes.some((c) => GROUND.test(c.utility))) && !edged) continue;
      const near = nearest("div", classes);
      const known = library.components.has(near) ? near : undefined;
      put("box", classes[0]!.at, classes.map((c) => c.token).join(" "), known);
    }
    for (const { classes } of source.classes)
      for (const c of classes) {
        // `!assets/*` and `!/package.json` are files left out, not classes.
        if (isForced(c) && !/^\/|\*/.test(c.utility)) put("forced", c.at, c.token);
        if (c.variants.some((v) => /^@?(min|max)-(w-)?\[/.test(v))) put("width", c.at, c.token);
        if (reaches(c)) put("reach", c.at, c.token);
        const [, name = "", value = ""] = arbitrary(c.utility) ?? [];
        if (value === "") continue;
        const plainValue = value.replace(/^(length|color):/, "");
        if (/^(shadow|drop-shadow)/.test(name)) {
          if (!/^var\([^,]*\)$/.test(plainValue)) put("shadow", c.at, c.token);
        } else if (COLOR.test(plainValue)) put("color", c.at, c.token);
        else if (SIZED.test(name) && LENGTH.test(plainValue) && !NAMED.test(plainValue))
          if (name === "text" || !BY_TEXT.test(plainValue)) put("size", c.at, c.token);
      }
    // The same in a `style`: what is written there as it stands, not what is computed.
    for (const d of source.declarations) {
      if (d.element === null || d.property.startsWith("--") || d.value.includes(HOLE)) continue;
      if (/shadow/.test(d.property)) put("shadow", d.at, `${d.property}: ${d.value}`);
      else if (COLOR.test(d.value)) put("color", d.at, `${d.property}: ${d.value}`);
      else if (
        /^(width|height|(min|max)-|padding|margin|gap|font-size|border-radius|inset|top|left)/.test(
          d.property,
        ) &&
        LENGTH.test(d.value) &&
        !/^(100%|0(px)?)$/.test(d.value) &&
        !NAMED.test(d.value)
      )
        put("size", d.at, `${d.property}: ${d.value}`);
    }
    for (const rule of source.rules) {
      const slot = [...rule.selector.matchAll(/\[data-slot[*^$|~]?=["']?([\w-]+)/g)].find((m) =>
        library.slots.has(m[1]!),
      );
      const mine = /\.(pk-[\w-]+|ui-(?!shell)[\w-]+)/.exec(rule.selector);
      // A Workbench page has the library's sheet: every rule of its own is one the library lacks.
      // So is one a script or a page of ours carries in itself.
      const own = surface !== "product" || source.kind !== "style";
      if (own && rule.declarations.length > 0) put("css", rule.at, rule.selector);
      else if (rule.declarations.length > 0) {
        const ours = [...rule.selector.matchAll(/\.([a-z][\w-]*)/gi)].find((m) =>
          onParts.has(m[1]!),
        );
        const part = slot?.[1] ?? mine?.[1] ?? (ours && onParts.get(ours[1]!));
        if (part !== undefined) put("css", rule.at, rule.selector, part);
      }
    }
    for (const { at, found, names: taken } of ofBefore(source, library.before))
      put(
        "before",
        at,
        found,
        taken.filter((n) => library.components.has(n)).join(", ") || undefined,
      );
    // Only one that draws by hand and takes no part of the library: a card of ours is made of theirs, and a
    // box it draws beside them is counted as a box.
    const own_ = declared(source);
    own_.forEach(({ name, at }, i) => {
      const last = /[A-Z][a-z]+$/.exec(name)?.[0] ?? name;
      const twin = library.components.has(name)
        ? name
        : PLACES.test(name)
          ? undefined
          : (longest(library.components, name) ?? WORDS[name] ?? WORDS[last]);
      if (twin === undefined) return;
      const end = own_[i + 1]?.at ?? source.text.length;
      const within = source.elements.filter((e) => e.at >= at && e.at < end);
      const drawsIt = shaped.some((e) => e.at >= at && e.at < end);
      if (drawsIt && !within.some((e) => names.has(e.tag))) put("twin", at, name, twin);
    });
  }

  /** Known by its tags and what each wears, three elements or more, or one that wears a look of eight words. */
  function shape(element: Element, source: Source): void {
    const wears = worn(source);
    let size = 0;
    let words = 0;
    const write = (e: Element): string => {
      size++;
      const own = (wears.get(e) ?? [])
        .filter((c) => c.sometimes !== true)
        .map((c) => c.token)
        .sort();
      words += own.length;
      return `<${e.tag} ${own.join(" ")}>${e.children.map((c) => (c.kind === "element" ? write(c.element) : c.kind === "code" ? "{}" : "·")).join("")}</>`;
    };
    const key = write(element);
    if (words < 6 || (size < 2 && words < 8)) return;
    made.set(key, [...(made.get(key) ?? []), { source, at: element.at, size }]);
  }

  const inside = new Set<string>();
  for (const [key, places] of [...made].sort((a, b) => b[0].length - a[0].length)) {
    if (places.length < 2) continue;
    const id = places.map((p) => `${p.source.path}:${p.source.line(p.at)}`);
    // What repeats because what holds it repeats is one finding, the outer one.
    if ([...inside].some((outer) => outer.includes(key))) continue;
    inside.add(key);
    places.forEach((p, i) =>
      hands.push({
        kind: "repeat",
        path: p.source.path,
        line: p.source.line(p.at),
        found: short(p.source.text.slice(p.at, p.at + 200)),
        beside: id.filter((_, k) => k !== i).join(", "),
      }),
    );
  }
  const allowed = new Map(sources.map((s) => [s.path, allowances(s)]));
  const met = new Set<string>();
  const judged = hands.map((hand) => {
    const own = `hand-${hand.kind}`;
    const names = /^(raw-control|role)$/.test(hand.kind) ? [own, "raw-control"] : [own];
    const allowance = allowed
      .get(hand.path)!
      .find(
        (a) => hand.line >= a.from && hand.line <= a.to && a.rules.some((r) => names.includes(r)),
      );
    if (allowance === undefined) return hand;
    met.add(`${hand.path} ${allowance.line} ${own}`);
    return isReason(allowance.reason) ? { ...hand, reason: allowance.reason } : hand;
  });
  return {
    files: read,
    hands: judged,
    unused: [...allowed].flatMap(([path, own]) =>
      own.flatMap(({ rules, line }) =>
        rules
          .filter((kind) => kind.startsWith("hand-") && !met.has(`${path} ${line} ${kind}`))
          .map((kind) => ({ path, line, kind })),
      ),
    ),
  };
}

const cached = new WeakMap<Source, Map<Element, ClassToken[]>>();
function worn(source: Source): Map<Element, ClassToken[]> {
  let by = cached.get(source);
  if (by === undefined) cached.set(source, (by = groupsOf(source)));
  return by;
}
