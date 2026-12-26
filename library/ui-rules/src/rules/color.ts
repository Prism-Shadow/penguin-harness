/** Colours come from the theme, so the look follows the person's theme, mode and accent. */
import { dropFallbacks, splitTop } from "../read/css.js";
import type { ClassToken } from "../read/classes.js";
import { ancestors, attribute, type Element } from "../read/markup.js";
import { componentAt, type ClassGroup, type Declaration, type Source } from "../read/source.js";
import type { Hit, Rule, ScanContext } from "../types.js";
import { isDark, Painter } from "./paint.js";
import { wrongPairs, type PairHit } from "./pairs.js";
import { Showing } from "./shown.js";
import { colorClass, isMask, TEXT_COLOUR, type ColorClass } from "./palette.js";
import {
  background,
  belongs,
  fillOf,
  fillOfToken,
  isNeutral,
  isStrong,
  lineFor,
  NAMES,
  textOn,
  type Fill,
  type Themed,
} from "./theme.js";
import { statePair } from "./states.js";
import { fullHeight, pagePaint, wholePage } from "./page.js";
import { brief, colorsIn, type Color, type Ink, closed } from "./values.js";

/** Every `--wb-*` variable `/workbench-ui.css` sets; a test holds the list to that file. */
export const WB_VARIABLES: ReadonlySet<string> = new Set(
  [
    ...[
      "bg",
      "canvas",
      "surface",
      "fg",
      "muted",
      "border",
      "hover",
      "accent",
      "accent-fg",
      "radius",
      "font",
      "mono",
    ],
    ...["success", "attention", "danger", "done", "neutral", "info"].flatMap((tone) =>
      ["fg", "bg", "line"].map((part) => `tone-${tone}-${part}`),
    ),
  ].map((name) => `--wb-${name}`),
);

/** Whether something sets this custom property on a page of this surface. */
function isSet(name: string, { surface, declared }: ScanContext): boolean {
  if (surface === "product" || declared.has(name)) return true;
  return name.startsWith("--ui-") || (surface === "app-plain" && WB_VARIABLES.has(name));
}

const COLOURED =
  /^--|color$|^background(-image)?$|^border(-(top|right|bottom|left|block|inline)(-(start|end))?)?$|^outline$|^column-rule$|^text-decoration$|^fill$|^stroke$|shadow$|filter$|^font$|^canvas-paint$/;
const LINE = /^(border|outline|column-rule|stroke)/;

/** The colours a part of the component kit takes by name (`<Badge color="violet">`): the theme's, not CSS's. */
export const KIT_COLORS: ReadonlySet<string> = new Set(
  "blue orange teal violet olive pink green".split(" "),
);
/** A component that is given a `color`. An icon draws CSS's own. */
const takesColor = (element: Element) =>
  element.language === "jsx" &&
  /^[A-Z]/.test(element.tag) &&
  !/Icon$/.test(element.tag) &&
  attribute(element, "color") !== undefined;
/** `color="violet"` on a part, or in a table such a part is coloured from. */
const isKitColor = (d: Declaration, source: Source) =>
  d.property === "color" &&
  d.rule === null &&
  KIT_COLORS.has(d.value) &&
  (d.element === null ? source.elements.some(takesColor) : takesColor(d.element));

const painters = new WeakMap<ScanContext, Painter>();
function painterOf(context: ScanContext, surface: Themed): Painter {
  let painter = painters.get(context);
  if (painter === undefined) {
    painters.set(context, (painter = new Painter(context, surface)));
    painter.classFill = (classes) => fillOfClasses(classes, surface);
  }
  return painter;
}

/** What a hit says to write, or what to do where nothing can be copied. */
type Answer = Pick<Hit, "write" | "todo"> & { readonly found?: string };

const THEMES_SWITCH =
  "remove the rule for dark mode: the theme’s variables switch between light and dark by themselves";

const SET_BY_APP = (name: string) =>
  `remove \`${name}\` here: the app sets it to the person’s own theme`;

/** What to look at first, where the source does not show what a text lies on. */
function lookFirst(property: string, ink: Ink, surface: Themed, asClass = false): string {
  const names = NAMES[surface];
  const say = (value: string) =>
    asClass ? `\`${classFor("text", value)}\`` : `\`${property}: ${value}\``;
  const page =
    isNeutral(ink) && ink.light > 0.85
      ? ""
      : `on the page or a card ${say(textOn("page", ink, surface))}, `;
  return (
    `check the background behind it first: ${page}` +
    `on ${asClass ? "`bg-primary`" : `\`var(${names.accent})\``} ${say(textOn("accent", null, surface))}, ` +
    `on a tone’s background that tone’s own text`
  );
}

/** What to write for a text that lies on these fills, or what to do when they ask for several. */
function textAnswer(
  property: string,
  ink: Ink,
  fills: readonly Fill[] | null,
  surface: Themed,
): Answer {
  if (fills === null) return { todo: lookFirst(property, ink, surface) };
  const byText = new Map<string, Fill>();
  for (const fill of fills) byText.set(textOn(fill, ink, surface), fill);
  // The plainest text serves the page and every quiet fill, coloured or not.
  const texts = [...byText.keys()];
  const plain = `var(${NAMES[surface].text})`;
  if (!fills.some(isStrong)) return { write: texts.length === 1 ? texts[0]! : plain };
  if (texts.length === 1) return { write: texts[0]! };
  return {
    todo: `it lies on several backgrounds, so give each its own text: ${[...byText]
      .slice(0, 3)
      .map(([text, fill]) => `\`${text}\` on \`${background(fill, surface)}\``)
      .join(", ")}`,
  };
}

/** A shadow in the theme's terms: a ring stays a ring, an edge an edge, and a lift is the theme's. */
function shadow(value: string, surface: Themed): string {
  const names = NAMES[surface];
  const layers = splitTop(value, ",").map((part) => part.text);
  let blurs = 0;
  let lifts = false;
  for (const layer of layers) {
    if (/\binset\b/.test(layer)) continue;
    const bare = colorsIn(layer).reduceRight(
      (text, c) => text.slice(0, c.at) + text.slice(c.at + c.text.length),
      layer,
    );
    const [x = 0, y = 0, blur = 0] = (bare.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    if (x === 0 && y === 0 && blur <= 1) continue;
    lifts = true;
    blurs = Math.max(blurs, blur);
  }
  if (lifts) return `var(${blurs <= 6 ? names.raised : names.overlay})`;
  return colorsIn(value).reduceRight((text, { at, text: old, ink }) => {
    const color =
      isNeutral(ink) || /\binset\b/.test(value)
        ? lineFor({ ...ink, alpha: 1 }, surface)
        : `color-mix(in srgb, var(${names.accent}) ${ink.alpha < 1 ? Math.max(10, Math.round(ink.alpha * 100)) : 100}%, transparent)`;
    return text.slice(0, at) + color + text.slice(at + old.length);
  }, value);
}

function* inStyles(source: Source, context: ScanContext, surface: Themed): Iterable<Hit> {
  for (const d of source.declarations) {
    if (!COLOURED.test(d.property) || isKitColor(d, source)) continue;
    const around = d.rule?.atRules ?? [];
    if (around.some((rule) => /^@media print\b/.test(rule))) continue;
    // A theme's own token definitions are where a colour is written once.
    if (
      surface === "product" &&
      d.property.startsWith("--") &&
      d.rule !== null &&
      (around.some((rule) => /^@theme\b/.test(rule)) ||
        /\[data-(theme|accent)/.test(d.rule.selector))
    )
      continue;
    if (isMask(d.property, d.value)) continue;
    // The workbench's own variables are there to be set: `:root { --wb-accent: #b45309 }`.
    if (surface === "app-plain" && WB_VARIABLES.has(d.property)) continue;
    const value = dropFallbacks(d.value, (name) => isSet(name, context));
    // A word in a custom property is a colour only when it is the whole value.
    const literal = colorsIn(value).find(
      (c) =>
        !(c.grey && /color-mix\(/.test(value) && /var\(/.test(value)) &&
        !(d.property.startsWith("--") && /^[a-z]+$/i.test(c.text) && c.text !== value.trim()),
    );
    if (literal === undefined) {
      if (/^(color|background(-color)?)$/.test(d.property))
        yield* misplaced(d, painterOf(context, surface), surface);
      continue;
    }
    if (isPicture(d.element)) continue;
    // `page-background` asks for a page's own background to go; there is no other one to name.
    if (surface !== "product" && /^background/.test(d.property))
      if (d.rule === null ? fullHeight(painterOf(context, surface).block(d)) : wholePage(d.rule))
        continue;
    // A phone reads a code by its black and white.
    if (d.element !== null && /QR|Barcode/i.test(componentAt(source, d.element.at))) continue;
    const answer = answerFor(d, value, literal, painterOf(context, surface), surface);
    const name = d.property === "canvas-paint" ? "fillStyle" : d.property;
    // `light-dark(#fff, #111)`, a gradient: the whole value goes, not the first colour in it.
    const whole =
      value.trim() !== literal.text &&
      answer.write !== undefined &&
      (name.startsWith("--") || /^light-dark\(/.test(value));
    yield {
      at: d.valueAt + literal.at,
      found: `${name}: ${whole || /^(box-shadow|background)/.test(name) ? brief(value) : literal.text}`,
      ...answer,
      ...(whole && !/^-{0,2}[a-z][\w-]*: /.test(answer.write!)
        ? { write: `${name}: ${answer.write!}` }
        : {}),
    };
  }
}

const THIN = /^[0-3](\.\d+)?px$/;

/**
 * A place that reads one of the page's own colour variables and needs another colour than the one
 * the variable stands for: `--white` is a card's background, and here the text on a button.
 */
function* misplaced(d: Declaration, painter: Painter, surface: Themed): Iterable<Hit> {
  const name = /^var\(\s*(--[\w-]+)\s*\)$/.exec(d.value)?.[1];
  const ink = name === undefined ? null : painter.literalOf(name);
  if (ink === null || isDark(d)) return;
  const { token, fill } = painter.role(name!);
  if (token === null) return;
  if (d.property !== "color") {
    // A line's colour as a background: `--border` behind a segmented control, but not in a line.
    const isLine = painter
      .block(d)
      .some(
        (x) => /^(width|height|inline-size|block-size)$/.test(x.property) && THIN.test(x.value),
      );
    if (fill === null && !isLine && NAMES[surface].line === token.slice(4, -1))
      yield {
        at: d.valueAt,
        found: `background: ${d.value}`,
        write: `background: ${background("hover", surface)}`,
      };
    return;
  }
  const texts = new Set(
    (painter.behind(d) ?? []).filter(isStrong).map((back) => textOn(back, ink, surface)),
  );
  const [text] = texts;
  if (texts.size !== 1 || text === token) return;
  yield { at: d.valueAt, found: `color: ${d.value}`, write: `color: ${text}` };
}

function answerFor(
  d: Declaration,
  value: string,
  literal: Color,
  painter: Painter,
  surface: Themed,
): Answer {
  const names = NAMES[surface];
  const { ink } = literal;
  if (d.property === "canvas-paint")
    return {
      write: `getComputedStyle(document.documentElement).getPropertyValue("${textOn("page", ink, surface).slice(4, -1)}")`,
    };
  if (d.property.startsWith("--ui-")) return { todo: SET_BY_APP(d.property) };
  if (isDark(d)) return { todo: THEMES_SWITCH };
  if (d.property.startsWith("--")) {
    const answer = variable(d, value, literal, painter, surface);
    return answer.write === `var(${d.property})` ? { todo: SET_BY_APP(d.property) } : answer;
  }
  if (/::backdrop/.test(d.rule?.selector ?? "") && /^background/.test(d.property))
    return { write: `var(${names.scrim})` };
  if (/^box-shadow$/.test(d.property)) return { write: `box-shadow: ${shadow(value, surface)}` };
  if (/shadow$|filter$/.test(d.property))
    return { write: `color-mix(in srgb, var(${names.text}) 25%, transparent)` };
  const block = painter.block(d);
  if (LINE.test(d.property)) {
    // One side in the text's own colour marks the open tab; a hairline there would not.
    const marks =
      /^border-(top|right|bottom|left|block-(start|end)|inline-(start|end))(-color)?$/.test(
        d.property,
      ) &&
      block.some(
        (x) => x.property === "color" && x.value.toLowerCase() === literal.text.toLowerCase(),
      );
    return { write: marks ? "currentColor" : lineFor(ink, surface) };
  }
  if (d.property === "accent-color") return { write: `var(${names.accent})` };
  if (/^background/.test(d.property)) {
    if (block.some((x) => /background-clip$/.test(x.property) && x.value.includes("text")))
      return { todo: `drop the gradient in the letters and write \`color: var(${names.text})\`` };
    if (isScrim(d, block, ink)) return { write: `background: var(${names.scrim})` };
    const kind = painter.fill(d) ?? fillOf(ink, { text: null, name: "", rest: null });
    return backgroundAnswer(d, value, kind, painter, surface);
  }
  if (d.property !== "color") return { write: textOn("page", ink, surface) };

  // A text: its background is written beside it, somewhere else, or not to be seen.
  const own = block.findLast((x) => /^background(-color|-image)?$/.test(x.property));
  if (own !== undefined && colorsIn(own.value).length > 0) {
    const kind = painter.fill(own);
    if (kind !== null && !isScrim(own, block, colorsIn(own.value)[0]!.ink))
      return backgroundAnswer(own, own.value, kind, painter, surface);
  }
  const fills = painter.behind(d);
  if (fills === null && painter.pageIsDark && ink.light > 0.6)
    return {
      write: `color: ${textOn("page", { ...ink, light: isNeutral(ink) ? (ink.light > 0.85 ? 0.2 : 0.6) : ink.light }, surface)}`,
    };
  const answer = textAnswer("color", ink, fills, surface);
  return answer.write === undefined ? answer : { write: `color: ${answer.write}` };
}

/** A layer that dims the page: it covers everything and says nothing itself. */
function isScrim(d: Declaration, block: readonly Declaration[], ink: Ink): boolean {
  if (ink.alpha >= 0.95 || ink.alpha < 0.15 || ink.light > 0.4 || ink.chroma > 0.12) return false;
  if (block.some((x) => x.property === "color")) return false;
  const covers = block.some(
    (x) =>
      (x.property === "inset" && /^0/.test(x.value)) ||
      (x.property === "position" && x.value === "fixed"),
  );
  return (
    covers ||
    (ink.chroma <= 0.05 && /backdrop|overlay|scrim|mask|dim|modal/i.test(d.rule?.selector ?? ""))
  );
}

/** The background, and with it the text that belongs to it. */
function backgroundAnswer(
  d: Declaration,
  value: string,
  kind: Fill,
  painter: Painter,
  surface: Themed,
): Answer {
  const own = painter.block(d).findLast((x) => x.property === "color");
  const ink = own === undefined ? null : painter.inkOf(own.value);
  // A tone reads better on the page's own colour than on the card's.
  const fill: Fill =
    kind === "surface" && ink !== null && !isNeutral(ink) && own !== undefined ? "page" : kind;
  const back = `background: ${background(fill, surface)}`;
  const text = textOn(fill, ink, surface);
  if (own !== undefined) {
    if (own.value === text) return { write: back };
    return {
      found: `background: ${brief(value)}; color: ${brief(own.value)}`,
      write: `${back}; color: ${text}`,
    };
  }
  const strong = isStrong(fill);
  if (!strong || isBare(painter.styled(d))) return { write: back };
  return { write: `${back}; color: ${text}` };
}

/** A dot, a bar, a swatch: every element it styles is empty. */
const isBare = (elements: readonly Element[]) =>
  elements.length > 0 &&
  elements.every((e) => !e.spread && e.children.length === 0 && !/^(input|button)$/.test(e.tag));

/** A custom property is what it is used for; its name decides only when nothing uses it. */
function variable(
  d: Declaration,
  value: string,
  literal: Color,
  painter: Painter,
  surface: Themed,
): Answer {
  const { ink } = literal;
  const name = d.property;
  const uses = painter.uses(name).filter((use) => !isDark(use));
  if (uses.length > 0 && uses.every((use) => /shadow|filter/.test(use.property)))
    return /\d\s*(px|rem|em)?\s/.test(value)
      ? { write: shadow(value, surface) }
      : { write: `color-mix(in srgb, var(${NAMES[surface].text}) 20%, transparent)` };
  const { token } = painter.role(name);
  if (token !== null) return { write: token };
  return uses.some((use) => use.property === "color")
    ? { todo: lookFirst("color", ink, surface) }
    : { write: byName(name, ink, surface) };
}

/** What a custom property nothing uses here is for, going by its name. */
function byName(name: string, ink: Ink, surface: Themed): string {
  const names = NAMES[surface];
  const text = (fill: Fill) => textOn(fill, null, surface);
  const tone = /danger|error|red\b|bad/.test(name)
    ? "danger"
    : /success|\bok\b|green|good/.test(name)
      ? "success"
      : /warn|amber|orange|yellow/.test(name)
        ? "attention"
        : /info/.test(name)
          ? "info"
          : null;
  if (tone !== null) {
    const part = /bg|soft|light|pale|tint/.test(name)
      ? "bg"
      : /line|border/.test(name)
        ? "line"
        : "fg";
    return `var(${names.tone(tone, part)})`;
  }
  if (
    /on-(primary|accent|brand)|(primary|accent|brand)-(fg|text|ink|foreground|contrast)/.test(name)
  )
    return text("accent");
  if (/line|border|rule|divider|stroke/.test(name)) return lineFor(ink, surface);
  if (/muted|subtle|secondary|dim|quiet/.test(name) && isNeutral(ink) && ink.light < 0.8)
    return `var(${names.quiet})`;
  if (/ink|text|fg|foreground/.test(name)) return textOn("page", ink, surface);
  if (/\b(bg|background|canvas|page)$/.test(name)) return `var(${names.page})`;
  if (/hover/.test(name)) return `var(${names.hover})`;
  if (/panel|surface|card|soft|stage|bg|background/.test(name)) return `var(${names.surface})`;
  return background(fillOf(ink, { text: null, name, rest: null }), surface);
}

/** A picture of its own: a mark or an illustration drawn in several colours. */
function isPicture(element: Element | null): boolean {
  if (element === null) return false;
  const svg = [element, ...ancestors(element)].find((e) => e.tag === "svg");
  if (svg === undefined) return false;
  const colors = new Set<string>();
  const walk = (e: Element) => {
    for (const a of e.attributes)
      if (/^(fill|stroke|stop-?color)$/i.test(a.name) && typeof a.value === "string")
        for (const c of colorsIn(a.value)) if (!c.grey) colors.add(c.text.toLowerCase());
    for (const child of e.children) if (child.kind === "element") walk(child.element);
  };
  walk(svg);
  return colors.size >= 3;
}

/** The kit's names for the tones, as its own components write them. */
const KIT_CLASS: Readonly<Record<string, string>> = {
  "bg --ui-tone-danger-bg": "bg-destructive/10",
  "bg --ui-tone-success-bg": "bg-success/10",
  "bg --ui-tone-info-bg": "bg-info/10",
  "bg --ui-tone-attention-bg": "bg-warning/10",
};

/** A value as a utility class: `bg-primary` for a token of the kit, `bg-(--x)` for any other. */
function classFor(prefix: string, value: string): string {
  const name = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
  if (name === undefined) return `${prefix}-[${value.replaceAll(" ", "_")}]`;
  const kit = KIT_CLASS[`${prefix} ${name}`];
  if (kit !== undefined) return kit;
  return /^--(ui|wb|chart)-/.test(name) ? `${prefix}-(${name})` : `${prefix}-${name.slice(2)}`;
}

const stateOf = (c: ClassToken) => c.variants.filter((v) => v !== "dark").join(":");
const inState = (state: string, classes: readonly string[]) =>
  classes.map((c) => (state === "" ? c : `${state}:${c}`)).join(" ");

/** The background a class list gives, or null; the last one without a state wins. */
function fillOfClasses(classes: readonly ClassToken[], surface: Themed): Fill | null {
  let fill: Fill | null = null;
  for (const c of classes) {
    if (c.variants.length > 0) continue;
    const literal = colorClass(c);
    if (literal !== null && literal.family === "bg") {
      const text = classes
        .map(colorClass)
        .find((x) => x?.prefix === "text" && stateOf(x.token) === "");
      fill = fillOf(literal.ink, { text: text?.ink ?? null, name: listed(classes), rest: null });
    } else fill = kitFill(c.utility, surface) ?? fill;
  }
  return fill;
}

const listed = (classes: readonly ClassToken[]) =>
  classes
    .filter((c) => !/^(bg|text)-/.test(c.utility))
    .map((c) => c.utility)
    .join(" ");

/** `bg-primary`, `bg-(--ui-accent)`: a token the theme names. */
function kitFill(utility: string, surface: Themed): Fill | null {
  const m = /^bg-(?:\(?(--[\w-]+)\)?|\[var\((--[\w-]+)\)\]|([a-z][a-z-]*))(?:\/(\d+))?$/.exec(
    utility,
  );
  if (m === null) return null;
  const kind = fillOfToken(m[1] ?? m[2] ?? `--${m[3]}`, surface);
  if (kind === null || m[4] === undefined || Number(m[4]) >= 60) return kind;
  return kind.startsWith("solid-") ? (kind.replace("solid", "soft") as Fill) : "surface";
}

/** A palette class put together from parts: `bg-${color}-100`. */
const BUILT = /\b(bg|text|border|ring|fill|stroke|from|via|to)-\u0000+-\d{2,3}\b/g;

function* inClasses(source: Source, context: ScanContext, surface: Themed): Iterable<Hit> {
  for (const part of source.code)
    for (const string of part.strings)
      if (string.quote === "`")
        for (const m of string.text.matchAll(BUILT))
          yield {
            at: string.at + m.index,
            found: m[0],
            todo: "keep a table of whole classes, one for each meaning, in the theme’s colours: a class put together from parts is not even generated",
          };
  for (const group of source.classes) {
    // `page-background` asks for the background of a full-height box to go.
    const page = pagePaint(group, surface);
    const literals = group.classes
      .filter((c) => c !== page)
      .map(colorClass)
      .filter((c) => c !== null);
    if (literals.length > 0) yield* classAnswers(group, literals, context, surface);
    if (surface !== "product") continue;
    for (const c of group.classes)
      if (
        c.variants.includes("dark") &&
        /^(bg|text|border|ring|fill|stroke|from|to|via|outline|divide|shadow|caret|decoration)-/.test(
          c.utility,
        ) &&
        !literals.some((l) => l.token === c)
      )
        yield {
          at: c.at,
          found: c.token,
          todo: "drop it: the kit’s tokens switch between light and dark by themselves",
        };
  }
}

function* classAnswers(
  { classes, element }: ClassGroup,
  literals: readonly ColorClass[],
  context: ScanContext,
  surface: Themed,
): Iterable<Hit> {
  // `on ? "bg-blue-600 text-white" : "bg-gray-100"`: each string is a look of its own.
  const looks = new Set(literals.filter((c) => c.family === "bg").map((c) => c.token.list));
  const lists = new Set(literals.map((c) => c.token.list));
  const chosen = lists.size > 1 && literals.some((c) => c.token.sometimes === true);
  if (chosen || looks.size > 1 || lists.size > looks.size + 1) {
    for (const list of lists) {
      const own = classes.filter((c) => c.list === list);
      const shared = classes.filter((c) => c.list !== list && !looks.has(c.list));
      const worn = own.some((c) => /^(bg|text)-/.test(c.utility)) ? own : [...shared, ...own];
      yield* classAnswers(
        { classes: worn, element },
        literals.filter((c) => c.token.list === list),
        context,
        surface,
      );
    }
    return;
  }
  const states = new Map<string, ColorClass[]>();
  for (const c of literals) {
    // A frame's white is the paper of the document inside it, as a browser tab draws it.
    if (element?.tag === "iframe" && c.token.utility === "bg-white") continue;
    const state = stateOf(c.token);
    const same = states.get(state);
    if (same === undefined) states.set(state, [c]);
    else same.push(c);
  }
  const rest = fillOfClasses(classes, surface);
  for (const [state, all] of states) {
    const light = (c: ColorClass) => !c.token.variants.includes("dark");
    const pick = (test: (c: ColorClass) => boolean) =>
      all.find((c) => test(c) && light(c)) ?? all.find(test);
    const back = pick((c) => c.family === "bg");
    const text = pick((c) => c.prefix === "text");
    const hits = (group: readonly ColorClass[], answer: Pick<Hit, "write" | "todo">) => {
      // A gradient goes as a whole: its direction alone would paint nothing, or the wrong thing.
      const way = group.some((g) => /^(from|via|to)$/.test(g.prefix))
        ? classes.filter((c) => stateOf(c) === state && /^bg-(gradient|linear)-/.test(c.utility))
        : [];
      return group.map((c) => ({
        at: c.token.at,
        found: [...way, ...group.map((g) => g.token)].map((t) => t.token).join(" "),
        ...answer,
      }));
    };
    for (const prefix of new Set(all.map((c) => c.prefix))) {
      const family = all.find((c) => c.prefix === prefix)!.family;
      if (family === "bg" || prefix === "text") continue;
      const own = all.filter((c) => c.prefix === prefix);
      const first = own.find(light) ?? own[0]!;
      const value =
        family === "line"
          ? /^(ring|outline)$/.test(prefix) && surface === "product"
            ? "var(--ring)"
            : lineFor(first.ink, surface)
          : textOn("page", first.ink, surface);
      yield* hits(own, {
        write: inState(state, [family === "shadow" ? "shadow-4" : classFor(prefix, value)]),
      });
    }
    const pair = all.filter((c) => c.family === "bg" || c.prefix === "text");
    if (pair.length === 0) continue;
    const pressed = /(^|:)(group-|peer-)?(hover|active|focus)$/.test(state);
    if (back === undefined) {
      const behind =
        fillOfClasses(classes, surface) ??
        (element === null ? null : painterOf(context, surface).ground(element, classes));
      const answer = textAnswer("color", text!.ink, behind === null ? null : [behind], surface);
      const loose =
        isNeutral(text!.ink) && text!.ink.light > 0.85 && (behind === "page" || behind === null);
      yield* hits(
        pair,
        answer.write === undefined || loose
          ? { todo: lookFirst("color", text!.ink, surface, true) }
          : { write: inState(state, [classFor("text", answer.write)]) },
      );
      continue;
    }
    const dims =
      back.ink.chroma < 0.05 &&
      back.ink.alpha < 0.95 &&
      back.ink.alpha >= 0.15 &&
      (back.ink.light === 0 ||
        (back.ink.light < 0.4 && classes.some((c) => /^(fixed|inset-0)$/.test(c.utility))));
    if (dims && text === undefined && !pressed) {
      yield* hits(pair, {
        write: inState(state, [classFor("bg", `var(${NAMES[surface].scrim})`)]),
      });
      continue;
    }
    const kind = fillOf(back.ink, {
      text: text?.ink ?? null,
      name: listed(classes),
      rest: pressed ? (rest ?? "page") : null,
    });
    const fill: Fill =
      text !== undefined && !isNeutral(text.ink) && kind === "surface"
        ? "page"
        : kind === "surface" && surface === "product" && back.ink.light >= 0.985
          ? "page"
          : kind;
    const written = [classFor("bg", background(fill, surface))];
    const strong = isStrong(fill);
    const known = classes.some(
      (c) => stateOf(c) === state && TEXT_COLOUR.test(c.utility) && colorClass(c) === null,
    );
    const bare = element !== null && isBare([element]);
    if (text !== undefined || (strong && !known && !bare && !pressed))
      written.push(classFor("text", textOn(fill, text?.ink ?? null, surface)));
    yield* hits(pair, { write: inState(state, written) });
  }
}

export const fixedColor: Rule = {
  id: "fixed-color",
  level: "problem",
  weight: 90,
  surfaces: ["product", "app-tsx", "app-plain"],
  says: "colour written out instead of taken from the theme",
  why: "The page keeps this colour when the person changes theme, accent or light and dark, and can become unreadable.",
  how: "A literal colour in a style, a palette class or a custom property; a var() fallback, a mask, a picture and a colour that never reaches a style do not count. A background and its text are answered together.",
  instead: {
    product:
      "a semantic token: `bg-muted`, `text-muted-foreground`, `border-border`, `text-destructive`",
    "app-tsx":
      "`color: var(--ui-fg)`, `background: var(--ui-surface)`, `border-color: var(--ui-line)`, `var(--ui-tone-danger-fg)`",
    "app-plain":
      "`color: var(--wb-fg)`, `background: var(--wb-surface)`, `border-color: var(--wb-border)`, `var(--wb-tone-danger-fg)`",
  },
  bad: { surface: "app-plain", path: "ui/style.css", text: ".error {\n  color: #a13f38;\n}\n" },
  good: {
    surface: "app-plain",
    path: "ui/style.css",
    text: ".error {\n  color: var(--wb-tone-danger-fg, #a13f38);\n}\n",
  },
  *find(source, context) {
    const { surface } = context;
    if (surface === "standalone") return;
    yield* inClasses(source, context, surface);
    yield* inStyles(source, context, surface);
  },
};

const pairs = new WeakMap<ScanContext, PairHit[]>();
function pairHits(context: ScanContext, surface: Themed): PairHit[] {
  let found = pairs.get(context);
  if (found === undefined) {
    const showing = new Showing(context, surface);
    pairs.set(context, (found = wrongPairs(showing, painterOf(context, surface), surface)));
  }
  return found;
}

/** `text-foreground`, `text-(--wb-fg)`: a text colour of the theme. */
const isInk = (c: ClassToken) => /^text-(\(--[\w-]+\)|[a-z][a-z-]*)$/.test(c.utility);
const isReadOn = (text: ClassToken, fill: Fill, surface: Themed) =>
  belongs(`--${/^text-\(?(?:--)?([\w-]+)\)?$/.exec(text.utility)![1]!}`, fill, surface);

/** `cn("text-foreground", on && "bg-primary")`: the fill comes, and the text stays as it was. */
function* chosen(classes: readonly ClassToken[], surface: Themed): Iterable<Hit> {
  const calm = classes.filter((c) => c.variants.length === 0);
  const text = calm.findLast(
    (c) => c.sometimes !== true && isInk(c) && TEXT_COLOUR.test(c.utility),
  );
  // A text colour that comes with some other choice may come with this one.
  if (text === undefined || calm.some((c) => c.sometimes === true && TEXT_COLOUR.test(c.utility)))
    return;
  for (const c of calm) {
    const fill = c.sometimes === true ? kitFill(c.utility, surface) : null;
    if (fill === null || !isStrong(fill) || isReadOn(text, fill, surface)) continue;
    yield {
      at: c.at,
      found: `${text.token} ${c.token}`,
      write: `${c.token} ${classFor("text", textOn(fill, null, surface))}`,
    };
  }
}

const tokenIn = (value: string) => /^var\(\s*(--[\w-]+)/.exec(value.trim())?.[1] ?? null;

export const colorPair: Rule = {
  id: "color-pair",
  level: "problem",
  weight: 95,
  surfaces: ["product", "app-tsx", "app-plain"],
  says: "text colour that does not belong to its background",
  why: "Both change with the theme, and in some of them the text becomes unreadable on this background.",
  how: "A theme variable for the text over a theme variable for the background when the two are not a pair in every theme: in one rule, style or class list, or once :hover, :active, :focus, :disabled or a class like .active changes only one of them.",
  instead: {
    product: "the pair: `bg-primary text-primary-foreground`, `bg-muted text-foreground`",
    "app-tsx": "the pair: `background: var(--ui-accent); color: var(--ui-accent-fg)`",
    "app-plain": "the pair: `background: var(--wb-accent); color: var(--wb-accent-fg)`",
  },
  bad: {
    surface: "app-plain",
    path: "ui/style.css",
    text: ".send {\n  background: var(--wb-accent);\n  color: var(--wb-fg);\n}\n",
  },
  good: {
    surface: "app-plain",
    path: "ui/style.css",
    text: ".send {\n  background: var(--wb-accent);\n  color: var(--wb-accent-fg);\n}\n",
  },
  *find(source, context) {
    const { surface } = context;
    if (surface === "standalone") return;
    const blocks = new Map<string, { backs: Declaration[]; texts: Declaration[] }>();
    // Styles that code writes: no element shows them here. The elements and rules follow below.
    for (const d of source.declarations) {
      if (d.rule !== null || d.element !== null) continue;
      const key = /^background(-color|-image)?$/.test(d.property)
        ? "backs"
        : d.property === "color"
          ? "texts"
          : null;
      if (key === null) continue;
      const block = blocks.get(d.block) ?? { backs: [], texts: [] };
      blocks.set(d.block, block);
      block[key].push(d);
    }
    for (const { backs, texts } of blocks.values()) {
      const text = texts.at(-1);
      const last = backs.at(-1);
      if (text === undefined || tokenIn(text.value) === null) continue;
      // `background: on ? … : …` beside `color: on ? … : …`: which goes with which, code decides.
      if (texts.length > 1 || backs.length > 1) continue;
      if ([text, last].some((d) => d !== undefined && !closed(d.value))) continue;
      if (last === undefined || tokenIn(last.value) === null) continue;
      const painter = painterOf(context, surface);
      const fill = fillOfToken(painter.tokenOf(last.value) ?? "", surface);
      const token = painter.tokenOf(text.value);
      if (fill === null || token === null || belongs(token, fill, surface)) continue;
      yield {
        at: text.valueAt,
        found: `background: ${brief(last.value)}; color: ${brief(text.value)}`,
        write: `color: ${textOn(fill, null, surface)}`,
      };
    }
    for (const { path, ...hit } of pairHits(context, surface)) if (path === source.path) yield hit;
    for (const { classes } of source.classes) yield* chosen(classes, surface);
    const lists = source.classes.flatMap(({ classes }) =>
      [...new Set(classes.map((c) => c.list))].map((list) =>
        classes.filter((c) => c.list === list),
      ),
    );
    const reads = (text: ClassToken, fill: Fill) => isReadOn(text, fill, surface);
    for (const classes of lists) {
      const inks = classes.filter(isInk);
      const grounds = classes.filter((c) => kitFill(c.utility, surface) !== null);
      const back = grounds.findLast((c) => c.variants.length === 0);
      const text = inks.findLast((c) => c.variants.length === 0);
      for (const state of new Set([...grounds, ...inks].map(stateOf))) {
        if (
          state === "" ||
          /(^|:)(group|peer|in|has|not|\*|before|after|placeholder|sm|md|lg|xl|2xl|max-\w+)\b/.test(
            state,
          )
        )
          continue;
        const ownBack = grounds.findLast((c) => stateOf(c) === state);
        const ownText = inks.findLast((c) => stateOf(c) === state);
        const under = ownBack ?? back;
        const over = ownText ?? text;
        if (under === undefined || over === undefined || (ownBack && ownText)) continue;
        const rest = back === undefined ? null : kitFill(back.utility, surface);
        const fill = kitFill(under.utility, surface)!;
        if (reads(over, fill)) continue;
        const next = statePair(fill, rest, /disabled/.test(state), surface);
        yield {
          at: (ownBack ?? ownText)!.at,
          found: ownBack ? `${over.token} ${ownBack.token}` : `${under.token} ${over.token}`,
          write: inState(state, [classFor("bg", next.back), classFor("text", next.text)]),
        };
      }
      if (back === undefined || text === undefined) continue;
      const fill = kitFill(back.utility, surface)!;
      if (!isStrong(fill) || reads(text, fill)) continue;
      yield {
        at: text.at,
        found: `${back.token} ${text.token}`,
        write: classFor("text", textOn(fill, null, surface)),
      };
    }
  },
};

/** What a child in braces shows as words: not an element, a comment, or something named as a mark. */
const NO_WORDS = /^\s*$|<|^\s*\/[*/]|icon|mark|glyph|^\s*children\s*$/i;

const INK =
  /^text-(foreground|muted-foreground|card-foreground|destructive|success|info|primary|inherit)\b/;

/** Whether an element shows words in the ink it is given: its own, or those of a part that takes no ink of its own. */
function words(source: Source, element: Element): boolean {
  return element.children.some((child) => {
    if (child.kind === "text") return child.text.trim() !== "";
    if (child.kind === "code")
      return !NO_WORDS.test(source.text.slice(child.range.at, child.range.end));
    const inked = source.classes.some(
      (group) => group.element === child.element && group.classes.some((c) => INK.test(c.utility)),
    );
    return !inked && words(source, child.element);
  });
}

const WARNING = /^text-warning(-mark)?$/;

export const warningWords: Rule = {
  id: "warning-words",
  level: "problem",
  weight: 62,
  surfaces: ["product"],
  says: "words in the warning colour",
  why: "On white it is as pale as 1.7:1 and cannot be read; beside quiet words the icon only repeats them.",
  how: "`text-warning` or `text-warning-mark` on an element that shows words.",
  instead: {
    product:
      "`text-muted-foreground` on the words, and `text-warning-mark` only on the icon before them (`TriangleAlertIcon` from `lucide-react`)",
  },
  bad: {
    surface: "product",
    path: "row.tsx",
    text: 'export const Failed = ({ error }: Props) => <p className="text-warning">{error}</p>;\n',
  },
  good: {
    surface: "product",
    path: "row.tsx",
    text: 'export const Failed = ({ error }: Props) => <p className="text-muted-foreground"><TriangleAlertIcon className="text-warning-mark" />{error}</p>;\n',
  },
  *find(source) {
    for (const { classes, element } of source.classes) {
      const c = classes.find((x) => WARNING.test(x.utility));
      if (c === undefined || element === null) continue;
      if (words(source, element)) yield { at: c.at, found: c.utility };
    }
  },
};

export const warningIcon: Rule = {
  id: "warning-icon",
  level: "problem",
  weight: 61,
  surfaces: ["product"],
  says: "an icon in the bare warning colour",
  why: "A theme's `warning` is a fill made to carry dark text: on a light page an icon in it is as pale as 1.7:1.",
  how: "`text-warning` on anything that shows no words, or in a table of classes.",
  instead: { product: "`text-warning-mark`: 3:1 and more on every ground of every theme" },
  bad: {
    surface: "product",
    path: "row.tsx",
    text: 'export const Waits = () => <HourglassIcon className="text-warning" />;\n',
  },
  good: {
    surface: "product",
    path: "row.tsx",
    text: 'export const Waits = () => <HourglassIcon className="text-warning-mark" />;\n',
  },
  *find(source) {
    for (const { classes, element } of source.classes)
      for (const c of classes)
        if (c.utility === "text-warning" && (element === null || !words(source, element)))
          yield { at: c.at, found: "text-warning" };
  },
};
