/** Colours come from the theme, so the look follows the person's theme, mode and accent. */
import { dropFallbacks, splitTop } from "../read/css.js";
import type { ClassToken } from "../read/classes.js";
import { ancestors, attribute, type Element } from "../read/markup.js";
import {
  blockOf,
  componentAt,
  type ClassGroup,
  type Declaration,
  type Source,
  worn,
} from "../read/source.js";
import type { Hit, Rule, ScanContext } from "../types.js";
import { fullHeight, pagePaint, wholePage } from "./page.js";
import { colorClass, isMask, TEXT_COLOUR, type ColorClass } from "./palette.js";
import {
  background,
  fillOf,
  fillOfToken,
  isNeutral,
  isStrong,
  lineFor,
  NAMES,
  textOn,
  tokenIn,
  type Fill,
  type Themed,
} from "./theme.js";
import { brief, colorsIn, type Color, type Ink } from "./values.js";

const COLOURED =
  /^--|color$|^background(-image)?$|^border(-(top|right|bottom|left|block|inline)(-(start|end))?)?$|^outline$|^column-rule$|^text-decoration$|^fill$|^stroke$|shadow$|filter$|^font$/;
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

/** A selector or at-rule that holds only in dark mode; a theme's variables make its rules needless. */
const DARK =
  /prefers-color-scheme:\s*dark|(^|[\s,(])(html|body|:root)?\.(is-|theme-|mode-)?(dark|night)(-(theme|mode))?(?![\w-])|\[data-(dark|night)\b|(theme|mode|scheme|appearance)[~|^$*]?=\s*["']?(dark|night)/;
const isDark = ({ rule }: Declaration): boolean =>
  rule !== null &&
  [...rule.atRules, ...rule.parents, rule.selector].some((part) => DARK.test(part));

/** What a hit says to write, or what to do where nothing can be copied. */
type Answer = Pick<Hit, "write" | "todo"> & { readonly found?: string };

/** Light enough to have been written for something dark or coloured that is not seen here. */
const isWhite = (ink: Ink) => isNeutral(ink) && ink.light > 0.85;
/** What to look at first, where the source does not show what a white text lies on. */
function lookFirst(surface: Themed, asClass = false): string {
  const say = (value: string) =>
    asClass ? `\`${classFor("text", value)}\`` : `\`color: ${value}\``;
  return (
    `check the background behind it first: on ${asClass ? "`bg-primary`" : `\`var(${NAMES[surface].accent})\``} ${say(textOn("accent", null, surface))}, ` +
    `on a tone’s background that tone’s own text`
  );
}

/** A shadow in the theme's terms: a ring stays a ring, an edge an edge, and a lift is the theme's. */
function shadow(value: string, surface: Themed): string {
  const names = NAMES[surface];
  let blurs = -1;
  for (const { text: layer } of splitTop(value, ",")) {
    if (/\binset\b/.test(layer)) continue;
    const bare = colorsIn(layer).reduceRight(
      (text, c) => text.slice(0, c.at) + text.slice(c.at + c.text.length),
      layer,
    );
    const [x = 0, y = 0, blur = 0] = (bare.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    if (x !== 0 || y !== 0 || blur > 1) blurs = Math.max(blurs, blur);
  }
  if (blurs >= 0) return `var(${blurs <= 6 ? names.raised : names.overlay})`;
  return colorsIn(value).reduceRight((text, { at, text: old, ink }) => {
    const color =
      isNeutral(ink) || /\binset\b/.test(value)
        ? lineFor({ ...ink, alpha: 1 }, surface)
        : `color-mix(in srgb, var(${names.accent}) ${ink.alpha < 1 ? Math.max(10, Math.round(ink.alpha * 100)) : 100}%, transparent)`;
    return text.slice(0, at) + color + text.slice(at + old.length);
  }, value);
}

function* inStyles(source: Source, context: ScanContext, surface: Themed): Iterable<Hit> {
  const isSet = (name: string) =>
    surface === "product" || context.declared.has(name) || name.startsWith("--ui-");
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
    const value = dropFallbacks(d.value, isSet);
    // A word in a custom property is a colour only when it is the whole value.
    const literal = colorsIn(value).find(
      (c) =>
        !(c.grey && /color-mix\(/.test(value) && /var\(/.test(value)) &&
        !(d.property.startsWith("--") && /^[a-z]+$/i.test(c.text) && c.text !== value.trim()),
    );
    if (literal === undefined || isPicture(d.element)) continue;
    // `page-background` asks for a page's own background to go; there is no other one to name.
    if (surface !== "product" && /^background/.test(d.property))
      if (d.rule === null ? fullHeight(blockOf(source, d)) : wholePage(d.rule)) continue;
    // A phone reads a code by its black and white.
    if (d.element !== null && /QR|Barcode/i.test(componentAt(source, d.element.at))) continue;
    const name = d.property;
    const answer = answerFor(d, value, literal, blockOf(source, d), surface);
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

function answerFor(
  d: Declaration,
  value: string,
  { ink, text }: Color,
  block: readonly Declaration[],
  surface: Themed,
): Answer {
  const names = NAMES[surface];
  const { property } = d;
  if (property.startsWith("--ui-"))
    return { todo: `remove \`${property}\` here: the app sets it to the person’s own theme` };
  if (isDark(d))
    return {
      todo: "remove the rule for dark mode: the theme’s variables switch between light and dark by themselves",
    };
  if (property.startsWith("--")) return { write: byName(property, ink, surface) };
  if (/::backdrop/.test(d.rule?.selector ?? "") && /^background/.test(property))
    return { write: `var(${names.scrim})` };
  if (property === "box-shadow") return { write: `box-shadow: ${shadow(value, surface)}` };
  if (/shadow$|filter$/.test(property))
    return { write: `color-mix(in srgb, var(${names.text}) 25%, transparent)` };
  if (LINE.test(property)) {
    // One side in the text's own colour marks the open tab; a hairline there would not.
    const marks =
      /^border-(top|right|bottom|left|block-(start|end)|inline-(start|end))(-color)?$/.test(
        property,
      ) &&
      block.some((x) => x.property === "color" && x.value.toLowerCase() === text.toLowerCase());
    return { write: marks ? "currentColor" : lineFor(ink, surface) };
  }
  if (property === "accent-color") return { write: `var(${names.accent})` };
  if (/^background/.test(property)) {
    if (block.some((x) => /background-clip$/.test(x.property) && x.value.includes("text")))
      return { todo: `drop the gradient in the letters and write \`color: var(${names.text})\`` };
    if (isScrim(d, block, ink)) return { write: `background: var(${names.scrim})` };
    return backgroundAnswer(d, value, ink, block, surface);
  }
  if (property !== "color") return { write: textOn("page", ink, surface) };

  // A text: its background is written beside it, or not to be seen.
  const own = block.findLast((x) => /^background(-color|-image)?$/.test(x.property));
  const behind = own === undefined ? undefined : colorsIn(own.value)[0]?.ink;
  if (behind !== undefined && !isScrim(own!, block, behind))
    return backgroundAnswer(own!, own!.value, behind, block, surface);
  const fill = own === undefined ? "page" : fillOfToken(tokenIn(own.value) ?? "", surface);
  return fill === null || (fill === "page" && isWhite(ink))
    ? { todo: lookFirst(surface) }
    : { write: `color: ${textOn(fill, ink, surface)}` };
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
  back: Ink,
  block: readonly Declaration[],
  surface: Themed,
): Answer {
  const own = block.findLast((x) => x.property === "color");
  const ink = own === undefined ? null : (colorsIn(own.value)[0]?.ink ?? null);
  const name = d.rule?.selector ?? d.element?.tag ?? "";
  const kind = fillOf(back, { text: ink, name, rest: null });
  // A tone reads better on the page's own colour than on the card's.
  const fill: Fill = kind === "surface" && ink !== null && !isNeutral(ink) ? "page" : kind;
  const write = `background: ${background(fill, surface)}`;
  const text = textOn(fill, ink, surface);
  if (own !== undefined && own.value !== text)
    return {
      found: `background: ${brief(value)}; color: ${brief(own.value)}`,
      write: `${write}; color: ${text}`,
    };
  const bare = d.element !== null && isBare(d.element);
  return {
    write: own === undefined && isStrong(fill) && !bare ? `${write}; color: ${text}` : write,
  };
}

/** A dot, a bar, a swatch: nothing is written in it. */
const isBare = (e: Element) =>
  !e.spread && e.children.length === 0 && !/^(input|button)$/.test(e.tag);

/** What a custom property is for, going by its name. */
function byName(name: string, ink: Ink, surface: Themed): string {
  const names = NAMES[surface];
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
    return `var(${names.accentText})`;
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
export function classFor(prefix: string, value: string): string {
  const name = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
  if (name === undefined) return `${prefix}-[${value.replaceAll(" ", "_")}]`;
  const kit = KIT_CLASS[`${prefix} ${name}`];
  if (kit !== undefined) return kit;
  return /^--(ui|chart)-/.test(name) ? `${prefix}-(${name})` : `${prefix}-${name.slice(2)}`;
}

export const stateOf = (c: ClassToken) => c.variants.filter((v) => v !== "dark").join(":");
export const inState = (state: string, classes: readonly string[]) =>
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

/** What a text lies on, as far as the classes on and around it say; the page where they say nothing. */
function groundOf(source: Source, element: Element | null, surface: Themed): Fill {
  for (let up = element; up !== null; up = up.parent) {
    const always = (worn(source).get(up) ?? []).filter((c) => c.sometimes !== true);
    const fill = fillOfClasses(always, surface);
    if (fill !== null) return fill;
  }
  return "page";
}

/** `bg-primary`, `bg-(--ui-accent)`: a token the theme names. */
export function kitFill(utility: string, surface: Themed): Fill | null {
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

function* inClasses(source: Source, surface: Themed): Iterable<Hit> {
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
    if (literals.length > 0) yield* classAnswers(source, group, literals, surface);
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
  source: Source,
  { classes, element }: ClassGroup,
  literals: readonly ColorClass[],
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
        source,
        { classes: worn, element },
        literals.filter((c) => c.token.list === list),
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
    states.set(state, [...(states.get(state) ?? []), c]);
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
      const own = all.filter((c) => c.prefix === prefix);
      const { family, ink } = own.find(light) ?? own[0]!;
      if (family === "bg" || prefix === "text") continue;
      const value =
        family === "line"
          ? /^(ring|outline)$/.test(prefix) && surface === "product"
            ? "var(--ring)"
            : lineFor(ink, surface)
          : textOn("page", ink, surface);
      yield* hits(own, {
        write: inState(state, [family === "shadow" ? "shadow-4" : classFor(prefix, value)]),
      });
    }
    const pair = all.filter((c) => c.family === "bg" || c.prefix === "text");
    if (pair.length === 0) continue;
    if (back === undefined) {
      const ground = rest ?? groundOf(source, element, surface);
      yield* hits(
        pair,
        ground === "page" && isWhite(text!.ink)
          ? { todo: lookFirst(surface, true) }
          : { write: inState(state, [classFor("text", textOn(ground, text!.ink, surface))]) },
      );
      continue;
    }
    const pressed = /(^|:)(group-|peer-)?(hover|active|focus)$/.test(state);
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
    const paper =
      kind === "surface" &&
      ((text !== undefined && !isNeutral(text.ink)) ||
        (surface === "product" && back.ink.light >= 0.985));
    const fill: Fill = paper ? "page" : kind;
    const written = [classFor("bg", background(fill, surface))];
    const known = classes.some(
      (c) => stateOf(c) === state && TEXT_COLOUR.test(c.utility) && colorClass(c) === null,
    );
    const bare = element !== null && isBare(element);
    if (text !== undefined || (isStrong(fill) && !known && !bare && !pressed))
      written.push(classFor("text", textOn(fill, text?.ink ?? null, surface)));
    yield* hits(pair, { write: inState(state, written) });
  }
}

export const fixedColor: Rule = {
  id: "fixed-color",
  level: "problem",
  weight: 90,
  surfaces: ["product", "app-tsx"],
  says: "colour written out instead of taken from the theme",
  why: "The page keeps this colour when the person changes theme, accent or light and dark, and can become unreadable.",
  how: "A literal colour in a style, a palette class or a custom property; a var() fallback, a mask, a picture and a colour that never reaches a style do not count. A background and its text are answered together.",
  instead: {
    product:
      "a semantic token: `bg-muted`, `text-muted-foreground`, `border-border`, `text-destructive`",
    "app-tsx":
      "`color: var(--ui-fg)`, `background: var(--ui-surface)`, `border-color: var(--ui-line)`, `var(--ui-tone-danger-fg)`",
  },
  bad: { surface: "app-tsx", path: "ui/style.css", text: ".error {\n  color: #a13f38;\n}\n" },
  good: {
    surface: "app-tsx",
    path: "ui/style.css",
    text: ".error {\n  color: var(--ui-tone-danger-fg, #a13f38);\n}\n",
  },
  *find(source, context) {
    const { surface } = context;
    if (surface === "standalone") return;
    yield* inClasses(source, surface);
    yield* inStyles(source, context, surface);
  },
};
