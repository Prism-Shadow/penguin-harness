/**
 * What lies behind a text and what is written on a background, as far as the source shows it: the
 * same rule, the rules for the same thing, what the selector says it lies in, and the page itself.
 */
import type { ClassToken } from "../read/classes.js";
import { splitTop } from "../read/css.js";
import type { Element } from "../read/markup.js";
import {
  classesOf,
  fullSelectors,
  matches,
  parseSelector,
  type Compound,
  type Selector,
} from "../read/selector.js";
import { stringsIn, type Declaration, type Source } from "../read/source.js";
import type { ScanContext } from "../types.js";
import {
  background,
  fillOf,
  fillOfToken,
  isNeutral,
  isStrong,
  lineFor,
  NAMES,
  PRIMARY,
  textOn,
  toneOfHue,
  type Fill,
  type Themed,
} from "./theme.js";
import { TEXT_COLOUR } from "./palette.js";
import { wholePage } from "./page.js";
import { closed, colorsIn, type Ink } from "./values.js";

const FILL = /^background(-color|-image)?$/;
/** A selector or at-rule that holds only in dark mode; a theme's variables make its rules needless. */
const DARK =
  /prefers-color-scheme:\s*dark|(^|[\s,(])(html|body|:root)?\.(is-|theme-|mode-)?(dark|night)(-(theme|mode))?(?![\w-])|\[data-(dark|night)\b|(theme|mode|scheme|appearance)[~|^$*]?=\s*["']?(dark|night)/;

export interface Paint {
  readonly selector: Selector;
  readonly d: Declaration;
  readonly order: number;
  /** The selector's, and far above every other when the rule insists (`!important`). */
  readonly weight: number;
}

/** A background: what it is for, and the colour it had, when the source says. */
export interface Seen {
  /** Null where it comes and goes, and a text that suits one of its fills is lost on another. */
  readonly fill: Fill | null;
  readonly ink: Ink | null;
}

/**
 * What a page's own colour variable stands for. One variable gets one theme colour, so every text
 * and background that reads it still belongs together; a place that needs another says so itself.
 */
export interface Role {
  /** Null when nothing shows what it is for. */
  readonly token: string | null;
  /** The background it is where it is one. */
  readonly fill: Fill | null;
}

/** Whether a text was readable on this background to begin with; if not, the two never met. */
const met = (text: Ink | null, back: Ink | null) =>
  text === null || back === null || back.alpha < 0.9 || Math.abs(text.light - back.light) > 0.22;

const isRoot = (d: Declaration) =>
  d.rule !== null && /(^|,\s*)(:root|html|body)\b/.test(d.rule.selector);

/** `color-mix(in srgb, var(--wb-canvas) 93%, …)`: mostly the variable it starts with. */
const MIX = /^color-mix\([^,]*,\s*var\(\s*(--[\w-]+)[^)]*\)\s*(\d+)?%?/;
/** The variable a mix mostly consists of: the first in `var(--a), black 12%`, the last in `red 12%, var(--a)`. */
function mostly(value: string): string | null {
  const mix = /^color-mix\(([\s\S]*)\)$/.exec(value.trim());
  const [, first, second] = mix === null ? [] : splitTop(mix[1]!, ",").map((part) => part.text);
  if (first === undefined || second === undefined) return null;
  const share = (part: string) => /\s(\d+(?:\.\d+)?)%\s*$/.exec(part)?.[1];
  const part = Number(share(first) ?? 100 - Number(share(second) ?? 50));
  const main = part >= 60 ? first : part <= 40 ? second : null;
  return main === null ? null : (/^\s*var\(\s*(--[\w-]+)/.exec(main)?.[1] ?? null);
}

/** Nothing painted here: what is behind shows through. */
export const CLEAR = /^(transparent|none|inherit|initial|unset|revert|currentcolor|0)\b/i;
/** A picture lies over the colour, and nothing here knows what it shows. */
export const PICTURE = /\b(url|image|image-set|cross-fade|element|paint|[\w-]*gradient)\(/i;

/** An at-rule that holds for everyone at the screen, mostly or always. */
const COMMON =
  /^@(layer|supports|scope|starting-style)\b|^@media\s+(only\s+)?(screen|all|\((any-)?(hover:\s*hover|pointer:\s*fine)\)|\(prefers-reduced-motion:\s*no-preference\)|\s+and\s+)+$/i;
/** `@media print`, `@container (min-width: 40rem)`: the rule is there for some widths or some people. */
export const sometimes = (d: Declaration): boolean =>
  d.rule !== null && d.rule.atRules.some((rule) => !COMMON.test(rule.trim()));

const calmAround = ({ around }: Selector) => around.every((c) => c.states.length === 0);

export const isDark = (d: Declaration): boolean =>
  d.rule !== null &&
  ([...d.rule.atRules, ...d.rule.parents, d.rule.selector].some((part) => DARK.test(part)) ||
    // A second palette for the root, whatever its switch is called.
    (!/^(:root|html|body)$/.test(d.rule.selector) &&
      d.rule.declarations.some((x) => x.property === "color-scheme" && x.value === "dark")));

export class Painter {
  readonly #surface: Themed;
  readonly #blocks = new Map<string, Declaration[]>();
  readonly #fills: Paint[] = [];
  /** The rules by one class, id or tag of what they style. */
  readonly #byMark = new Map<string, Paint[]>();
  readonly #variables = new Map<string, Declaration>();
  readonly #uses = new Map<string, Declaration[]>();
  /** Variables that a part of the page sets for itself. */
  readonly #scoped = new Set<string>();
  readonly #elements: Element[] = [];
  readonly #styles = new Map<Element, Declaration[]>();
  readonly #classes = new Map<Element, ClassToken[]>();
  readonly #kinds = new Map<Declaration, Fill | null>();
  readonly #behind = new Map<Element, Seen | null>();
  readonly #roles = new Map<string, Role>();
  /** Every place of the page is dark because the page itself is. */
  readonly pageIsDark: boolean;

  constructor({ sources }: ScanContext, surface: Themed) {
    this.#surface = surface;
    let order = 0;
    for (const source of sources) {
      const key = (block: string) => `${source.path} ${block}`;
      for (const d of source.declarations) {
        const block = this.#blocks.get(key(d.block));
        if (block === undefined) this.#blocks.set(key(d.block), [d]);
        else block.push(d);
        this.#paths.set(d, source.path);
        for (const [name] of d.value.matchAll(/(?<=var\(\s*)--[\w-]+/g)) {
          const uses = this.#uses.get(name);
          if (uses === undefined) this.#uses.set(name, [d]);
          else uses.push(d);
        }
        // The last one wins, as in a browser, unless it is one element's own.
        if (d.property.startsWith("--") && !isDark(d)) {
          const before = this.#variables.get(d.property);
          if (!isRoot(d)) this.#scoped.add(d.property);
          if (before === undefined || isRoot(d) || !isRoot(before))
            this.#variables.set(d.property, d);
        }
        if (d.element !== null && d.rule === null) {
          const own = this.#styles.get(d.element);
          if (own === undefined) this.#styles.set(d.element, [d]);
          else own.push(d);
        }
        if (d.rule === null || isDark(d)) continue;
        const isFill = FILL.test(d.property);
        if (!isFill && d.property !== "color") continue;
        for (const text of fullSelectors(d.rule)) {
          const selector = parseSelector(text);
          const weight = selector.weight + (/!\s*important$/i.test(d.value) ? 1e9 : 0);
          const paint = { selector, d, order: order++, weight };
          if (isFill) this.#fills.push(paint);
          for (const mark of paint.selector.subject.marks.length > 0
            ? paint.selector.subject.marks
            : ["*"]) {
            const same = this.#byMark.get(mark);
            if (same === undefined) this.#byMark.set(mark, [paint]);
            else same.push(paint);
          }
        }
      }
      this.#elements.push(...source.elements);
      for (const { classes, element } of source.classes)
        if (element !== null)
          this.#classes.set(element, [...(this.#classes.get(element) ?? []), ...classes]);
    }
    const page = this.#fills.find(
      ({ selector: { subject, around } }) =>
        around.length === 0 && subject.marks.some((m) => m === "body" || m === "html"),
    );
    const ink = page === undefined ? null : this.inkOf(page.d.value);
    this.pageIsDark = ink !== null && ink.light < 0.45 && ink.alpha > 0.5;
  }

  readonly #paths = new Map<Declaration, string>();

  /** What is written together with `d`, itself included. */
  block(d: Declaration): readonly Declaration[] {
    return this.#blocks.get(`${this.#paths.get(d)} ${d.block}`) ?? [d];
  }

  /** Whether the page gives this variable one value, wherever it is read. */
  isOnce(name: string): boolean {
    return !this.#scoped.has(name);
  }

  uses(name: string): readonly Declaration[] {
    return this.#uses.get(name) ?? [];
  }

  /** The colour a value comes out as, its variables followed; null when only the theme knows. */
  inkOf(value: string, hops = 4): Ink | null {
    const variable = /^var\(\s*(--[\w-]+)\s*(?:,\s*([\s\S]*))?\)$/.exec(value.trim());
    if (variable !== null) {
      const set = this.#variables.get(variable[1]!);
      if (set !== undefined && hops > 0) return this.inkOf(set.value, hops - 1);
      return null;
    }
    return colorsIn(value)[0]?.ink ?? null;
  }

  /** The colour a page's own variable is set to, when it is written out there. */
  literalOf(name: string): Ink | null {
    const set = this.#variables.get(name);
    if (set === undefined || MIX.test(set.value.trim())) return null;
    return colorsIn(set.value)[0]?.ink ?? null;
  }

  /** Whether a value comes down to a mix of colours of which none is the most. */
  isMix(value: string, hops = 4): boolean {
    const name = /^var\(\s*(--[\w-]+)/.exec(value.trim())?.[1];
    const set = name === undefined ? undefined : this.#variables.get(name);
    if (set !== undefined) return hops > 0 && this.isMix(set.value, hops - 1);
    return /^color-mix\(/.test(value.trim()) && mostly(value) === null;
  }

  /** The theme variable a value comes down to, its own variables followed. */
  tokenOf(value: string, hops = 4): string | null {
    const name = /^var\(\s*(--[\w-]+)/.exec(value.trim())?.[1];
    if (name === undefined) return null;
    const set = this.#variables.get(name);
    if (set === undefined || hops === 0) return name;
    return this.tokenOf(set.value, hops - 1);
  }

  /** The text colour written with a background: in its block, or for the same thing elsewhere. */
  textWith(d: Declaration): Declaration | null {
    const own = this.block(d).findLast((x) => x.property === "color");
    if (own !== undefined) return own;
    if (d.rule === null) return null;
    let best: Paint | null = null;
    for (const text of fullSelectors(d.rule)) {
      const { subject, around } = parseSelector(text);
      for (const mark of subject.marks)
        for (const paint of this.#byMark.get(mark) ?? [])
          if (
            paint.d.property === "color" &&
            covers(paint.selector, { subject, around }) &&
            (best === null || paint.weight >= best.weight)
          )
            best = paint;
    }
    return best?.d ?? null;
  }

  /** What a background is for; null for a picture, or a variable the theme does not name. */
  fill(d: Declaration): Fill | null {
    const known = this.#kinds.get(d);
    if (known !== undefined) return known;
    this.#kinds.set(d, null);
    if (!closed(d.value)) return null;
    if (d.rule !== null && wholePage(d.rule) !== null) {
      this.#kinds.set(d, "page");
      return "page";
    }
    const text = this.textWith(d);
    const kind = this.#fillOfValue(d.value, d, text === null ? null : this.inkOf(text.value));
    this.#kinds.set(d, kind);
    return kind;
  }

  #fillOfValue(value: string, d: Declaration, text: Ink | null, hops = 4): Fill | null {
    const token = /^var\(\s*(--[\w-]+)/.exec(value.trim())?.[1];
    if (token !== undefined) {
      const set = this.#variables.get(token);
      if (set === undefined || hops === 0) return fillOfToken(token, this.#surface);
      if (colorsIn(set.value).length > 0 && !MIX.test(set.value.trim())) {
        const own = this.role(token);
        const ink = colorsIn(set.value)[0]!.ink;
        const turned = this.block(d).some((x) => x.property === "color");
        return own.fill ?? fillOf(ink, { text, name: token, rest: this.#rest(d), turned });
      }
      return this.#fillOfValue(set.value, d, text, hops - 1);
    }
    const main = mostly(value);
    if (main !== null && hops > 0) return this.#fillOfValue(`var(${main})`, d, text, hops - 1);
    if (MIX.test(value.trim())) return "surface";
    const ink = colorsIn(value)[0]?.ink;
    if (ink === undefined) return null;
    return fillOf(ink, {
      turned: this.block(d).some((x) => x.property === "color"),
      text,
      name: d.rule === null ? classesNamed(d.element) : `${d.rule.selector} ${token ?? ""}`,
      rest: this.#rest(d),
    });
  }

  /** What the thing a `:hover` rule speaks of rests on. */
  #rest(d: Declaration): Fill | null {
    if (d.rule === null) return null;
    for (const text of fullSelectors(d.rule)) {
      const selector = parseSelector(text);
      if (!selector.subject.states.some((s) => /^:(hover|active|focus|focus-visible)$/.test(s)))
        continue;
      const calm = { ...selector, subject: { ...selector.subject, states: [] } };
      const base = this.#strongest(this.#marked(calm.subject), (p) => covers(p.selector, calm));
      // Hovering says there is something to press, whatever it rests on.
      return base === null || CLEAR.test(base.d.value) ? "page" : this.fill(base.d);
    }
    return null;
  }

  #marked({ marks }: Compound): Paint[] {
    return (marks.length > 0 ? marks : ["*"]).flatMap((m) => this.#byMark.get(m) ?? []);
  }

  /** The rule whose background shows, a cleared one too: that one lets through what is behind. */
  #strongest(paints: readonly Paint[], fits: (paint: Paint) => boolean): Paint | null {
    let colour: Paint | null = null;
    let picture: Paint | null = null;
    const over = (one: Paint, other: Paint | null) =>
      other === null ||
      one.weight > other.weight ||
      (one.weight === other.weight && one.order > other.order);
    for (const paint of paints) {
      const { property, value } = paint.d;
      if (!FILL.test(property) || !fits(paint)) continue;
      if (property !== "background-image" && over(paint, colour)) colour = paint;
      if (property !== "background-color" && over(paint, picture)) picture = paint;
      else if (property === "background-image" && !CLEAR.test(value)) colour ??= paint;
    }
    if (picture === null || !PICTURE.test(picture.d.value)) return colour;
    return colour === null || CLEAR.test(colour.d.value) ? picture : colour;
  }

  /** What a page's own colour variable stands for, decided once from everything that reads it. */
  role(name: string): Role {
    const known = this.#roles.get(name);
    if (known !== undefined) return known;
    const surface = this.#surface;
    const names = NAMES[surface];
    const ink = this.inkOf(`var(${name})`) ?? { light: 0.5, chroma: 0, hue: 0, alpha: 1 };
    const written: Declaration[] = [];
    let lines = 0;
    const texts: Declaration[] = [];
    const visit = (variable: string, hops: number) => {
      for (const use of this.uses(variable)) {
        if (isDark(use)) continue;
        if (use.property.startsWith("--")) {
          if (hops > 0 && use.property !== name) visit(use.property, hops - 1);
        } else if (FILL.test(use.property)) {
          // A share of a colour, mixed into another, is not that colour as a background.
          if (!/^color-mix\(/.test(use.value.trim())) written.push(use);
        } else if (/^(color|fill)$/.test(use.property)) texts.push(use);
        else if (/^(border|outline|column-rule|stroke)/.test(use.property)) lines++;
      }
    };
    visit(name, 3);
    const beside = written
      .map((use) => this.block(use).findLast((x) => x.property === "color"))
      .map((text) => (text === undefined ? null : this.inkOf(text.value)))
      .find((x) => x !== null);
    const mixed = mostly(this.#variables.get(name)?.value ?? "");
    const kind = mixed === null ? null : fillOfToken(mixed, surface);
    const sheet = written.some((use) => use.rule !== null && wholePage(use.rule) !== null);
    const fill = sheet
      ? "page"
      : written.length > 0
        ? (kind ?? fillOf(ink, { text: beside ?? null, name, rest: null }))
        : null;
    const settle = (token: string | null, kind = fill): Role => {
      const role = { token, fill: kind };
      this.#roles.set(name, role);
      return role;
    };
    if (
      lines > 0 &&
      texts.length === 0 &&
      (/line|border|rule|divider|stroke/.test(name) || (ink.light >= 0.8 && lines > written.length))
    )
      return settle(lineFor(ink, surface), null);
    // Set before looking behind the texts: what they lie on may read this variable too.
    settle(null);
    if (fill !== null) {
      // One colour for a background and for text: a deep grey is the page's ink in both places.
      if (texts.length > 0 && isNeutral(ink) && ink.light < 0.42 && fill !== "accent")
        return settle(`var(${names.text})`, "inverse");
      // An accent is no text colour on every theme; the tone of its hue is one, and a fill too.
      if (fill === "accent" && texts.length > 0 && !isNeutral(ink) && !PRIMARY.test(name)) {
        const tone = toneOfHue(ink.hue);
        return settle(background(`solid-${tone}`, surface), `solid-${tone}`);
      }
      return settle(background(fill, surface));
    }
    const behind = texts.flatMap((use) =>
      use.property === "fill" ? ["page" as const] : (this.behind(use) ?? []),
    );
    if (behind.length > 0)
      return settle(
        textOn(behind.find((f) => !isStrong(f)) === undefined ? behind[0]! : "page", ink, surface),
      );
    return settle(lines > 0 ? lineFor(ink, surface) : null);
  }

  /** What an element shows behind its text: its own background or the nearest one around it. */
  under(element: Element): Seen | null {
    const known = this.#behind.get(element);
    if (known !== undefined) return known;
    const page: Seen = { fill: "page", ink: null };
    this.#behind.set(element, page);
    const own = this.on(element);
    const seen = own ?? (element.parent === null ? page : this.under(element.parent));
    this.#behind.set(element, seen);
    return seen;
  }

  #seen(d: Declaration): Seen | null {
    const fill = this.fill(d);
    return fill === null ? null : { fill, ink: this.inkOf(d.value) };
  }

  /** The element's own background, or null when it has none. */
  on(element: Element, wanted: "all" | "sure" | "plain" = "all"): Seen | null {
    const inline = this.#styles.get(element)?.filter((d) => FILL.test(d.property)) ?? [];
    const own = inline.findLast((d) => !CLEAR.test(d.value));
    if (own !== undefined) return this.#seen(own);
    const id = element.attributes.find((a) => a.name === "id")?.value;
    const marks = [
      element.tag.toLowerCase(),
      ...classesOf(element).map((c) => `.${c}`),
      ...(typeof id === "string" ? [`#${id}`] : []),
    ];
    const about = marks
      .flatMap((m) => this.#byMark.get(m) ?? [])
      .filter((p) => p.selector.subject.pseudo === "" && matches(element, p.selector));
    const calm = (p: Paint) => p.selector.subject.states.length === 0 && calmAround(p.selector);
    const paint = this.#strongest(about, calm);
    if (paint !== null && !CLEAR.test(paint.d.value)) return this.#seen(paint.d);
    const classes = this.#classes.get(element) ?? [];
    const sure = this.classFill?.(classes.filter((c) => c.sometimes !== true)) ?? null;
    const chosen = classes.filter((c) => c.sometimes === true);
    const others = [...new Set(chosen.map((c) => c.list))]
      .map((list) => chosen.filter((c) => c.list === list))
      // One that brings its own text says nothing about a text beside it.
      .filter(
        (list) =>
          wanted === "all" ||
          (wanted === "plain" &&
            !list.some((c) => c.variants.length === 0 && TEXT_COLOUR.test(c.utility))),
      )
      .map((list) => this.classFill?.(list) ?? null)
      .filter((fill) => fill !== null);
    if (others.some((fill) => isStrong(fill) || (sure !== null && isStrong(sure))))
      return { fill: null, ink: null };
    const fill = sure ?? others[0] ?? null;
    return fill === null ? null : { fill, ink: null };
  }

  /** What a text of `element` lies on when it wears `classes` and nothing that is chosen beside them. */
  ground(element: Element, classes: readonly ClassToken[]): Fill | null {
    const always = classes.every((c) => c.sometimes !== true);
    const own = this.on(element, always ? "plain" : "sure");
    if (own !== null) return own.fill;
    return element.parent === null ? "page" : (this.under(element.parent)?.fill ?? null);
  }

  pathOf(d: Declaration): string {
    return this.#paths.get(d) ?? "";
  }

  /** Reads a background from utility classes; the colour rule, which knows them, sets it. */
  classFill: ((classes: readonly ClassToken[]) => Fill | null) | undefined;

  /** Elements a rule of the page styles, as far as the markup is written out. */
  styled(d: Declaration): Element[] {
    if (d.element !== null) return [d.element];
    if (d.rule === null) return [];
    const selectors = fullSelectors(d.rule).map(parseSelector);
    return this.#elements.filter((e) => selectors.some((s) => matches(e, s))).slice(0, 60);
  }

  /** Every fill a text can lie on, or null when the source does not say. */
  behind(d: Declaration): Fill[] | null {
    const ink = this.inkOf(d.value);
    const fills = new Set<Fill>();
    let unsure = false;
    const add = (seen: Seen | null) => {
      if (seen === null || !met(ink, seen.ink)) return;
      if (seen.fill === null) unsure = true;
      else fills.add(seen.fill);
    };
    const own = this.block(d).findLast((x) => FILL.test(x.property) && !CLEAR.test(x.value));
    if (own !== undefined) {
      const kind = this.fill(own);
      return kind === null ? null : [kind];
    }
    for (const element of this.styled(d)) add(this.under(element));
    if (unsure) return null;
    if (d.rule === null) return fills.size > 0 ? [...fills] : null;
    for (const text of fullSelectors(d.rule)) {
      const { subject, around } = parseSelector(text);
      if (subject.marks.some((m) => m === "body" || m === "html")) fills.add("page");
      if (subject.marks.length === 0) continue;
      if (fills.size === 0) {
        // The rule for the same thing, then for what the selector says it lies in.
        for (const [i, c] of [subject, ...around].entries()) {
          const whole = { subject: c, around: around.slice(i) };
          const at = this.#strongest(this.#marked(c), (p) => covers(p.selector, whole));
          if (at !== null && !CLEAR.test(at.d.value)) {
            add(this.#seen(at.d));
            break;
          }
        }
      }
      // `.badge.ok { background: … }` fills what `.badge { color: … }` writes on.
      if (subject.states.length > 0) continue;
      for (const paint of this.#marked(subject)) {
        const more = paint.selector.subject;
        if (
          FILL.test(paint.d.property) &&
          !CLEAR.test(paint.d.value) &&
          more.states.length === 0 &&
          more.pseudo === subject.pseudo &&
          more.marks.length > subject.marks.length &&
          subject.marks.every((m) => more.marks.includes(m)) &&
          !this.block(paint.d).some((x) => x.property === "color")
        )
          add(this.#seen(paint.d));
      }
    }
    return fills.size > 0 ? [...fills] : null;
  }
}

/** An element a script makes: `const go = document.createElement("button"); go.className = "primary"`. */
export interface Made {
  readonly tag: string;
  readonly classes: readonly string[];
}

export function madeIn(source: Source): Made[] {
  const made: Made[] = [];
  for (const part of source.code)
    for (const m of part.code.matchAll(
      /\b(?:const|let|var)\s+([\w$]+)\s*=\s*document\.createElement\(\s*(?=["'])/g,
    )) {
      const at = part.base + m.index + m[0].length;
      const tag = stringsIn(part, { at, end: at + 3 })[0]?.text;
      if (tag === undefined) continue;
      const name = m[1]!.replaceAll("$", "\\$");
      const after = part.code.slice(m.index, m.index + 1200);
      const set = new RegExp(
        `(?<![\\w$.])${name}\\.(?:className\\s*=\\s*|classList\\.add\\(\\s*)(?=["'\`])`,
      ).exec(after);
      if (set === null) continue;
      const from = part.base + m.index + set.index + set[0].length;
      const classes = stringsIn(part, { at: from, end: from + 3 })[0]?.text.split(/\s+/) ?? [];
      made.push({ tag, classes });
    }
  return made;
}

/** Whether a rule for `wide` also styles what `narrow` names: `.btn` and `.btn.big:hover`. */
function within(wide: Compound, narrow: Compound): boolean {
  return (
    wide.pseudo === narrow.pseudo &&
    wide.marks.length > 0 &&
    wide.marks.every((m) => narrow.marks.includes(m)) &&
    wide.states.every((s) => narrow.states.includes(s))
  );
}

/** The same for whole selectors: `.bar span` says nothing about `.stat span`. */
export const covers = (
  wide: Pick<Selector, "subject" | "around">,
  narrow: Pick<Selector, "subject" | "around">,
) =>
  within(wide.subject, narrow.subject) &&
  wide.around.every((c) => narrow.around.some((up) => within(c, up)));

const classesNamed = (element: Element | null) =>
  element === null ? "" : `${element.tag} ${classesOf(element).join(" ")}`;
