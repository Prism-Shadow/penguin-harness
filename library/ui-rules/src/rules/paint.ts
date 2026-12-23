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
const CLEAR = /^(transparent|none|inherit|initial|unset|revert|currentcolor|0)\b/i;
/** A picture lies over the colour, and nothing here knows what it shows. */
const PICTURE = /\b(url|image|image-set|cross-fade|element|paint|[\w-]*gradient)\(/i;

/** An at-rule that holds for everyone at the screen, mostly or always. */
const COMMON =
  /^@(layer|supports|scope|starting-style)\b|^@media\s+(only\s+)?(screen|all|\((any-)?(hover:\s*hover|pointer:\s*fine)\)|\(prefers-reduced-motion:\s*no-preference\)|\s+and\s+)+$/i;
/** `@media print`, `@container (min-width: 40rem)`: the rule is there for some widths or some people. */
export const sometimes = (d: Declaration): boolean =>
  d.rule !== null && d.rule.atRules.some((rule) => !COMMON.test(rule.trim()));

/** `:hover` and the like say when; `:not(.off)`, `:has(…)`, `+ .on` say of which ones. */
const TIMED = /^:(hover|focus|focus-visible|focus-within|active|disabled|target)$/;
const calmAround = ({ around }: Selector) => around.every((c) => c.states.length === 0);
/** A dot, a swatch or a bar: words inside its element mostly stand beside it. */
const SMALL = /^(\d|1\d|20)(\.\d+)?px$|^(0?\.\d+|1(\.[01]\d*|\.2|\.25)?)r?em$/;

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
  readonly #texts: Paint[] = [];
  /** The rules by one class, id or tag of what they style. */
  readonly #byMark = new Map<string, Paint[]>();
  readonly #variables = new Map<string, Declaration>();
  readonly #uses = new Map<string, Declaration[]>();
  readonly #elements: Element[] = [];
  readonly #made: Made[] = [];
  readonly #styles = new Map<Element, Declaration[]>();
  readonly #classes = new Map<Element, ClassToken[]>();
  readonly #kinds = new Map<Declaration, Fill | null>();
  readonly #behind = new Map<Element, Seen | null>();
  readonly #roles = new Map<string, Role>();
  /** Every place of the page is dark because the page itself is. */
  readonly pageIsDark: boolean;
  /** Rules that take their element off the ground of what it is written in. */
  readonly #placed: Paint[] = [];
  readonly #strict: boolean;

  /**
   * `strict`: only what the source settles. A background nobody can read, one that comes and goes
   * with the window, and a text that need not lie on its parent count as not known, where an
   * answer for a colour written out may still take the likely one.
   */
  constructor({ sources }: ScanContext, surface: Themed, strict = false) {
    this.#surface = surface;
    this.#strict = strict;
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
          if (before === undefined || isRoot(d) || !isRoot(before))
            this.#variables.set(d.property, d);
        }
        if (d.element !== null && d.rule === null) {
          const own = this.#styles.get(d.element);
          if (own === undefined) this.#styles.set(d.element, [d]);
          else own.push(d);
        }
        if (d.rule === null || isDark(d) || (strict && sometimes(d))) continue;
        const into = FILL.test(d.property)
          ? this.#fills
          : d.property === "color"
            ? this.#texts
            : d.property === "position" && /^(absolute|fixed)\b/.test(d.value)
              ? this.#placed
              : null;
        if (into === null) continue;
        for (const text of fullSelectors(d.rule)) {
          const selector = parseSelector(text);
          const weight = selector.weight + (/!\s*important$/i.test(d.value) ? 1e9 : 0);
          const paint = { selector, d, order: order++, weight };
          into.push(paint);
          if (into === this.#placed) continue;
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
      this.#made.push(...madeIn(source));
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
    if (/^color-mix\(/.test(value.trim()) && (this.#strict || MIX.test(value.trim())))
      return this.#strict ? null : "surface";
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
      else if (property === "background-image" && !this.#strict && !CLEAR.test(value))
        colour ??= paint;
    }
    if (picture === null || !PICTURE.test(picture.d.value)) return colour;
    return this.#strict || colour === null || CLEAR.test(colour.d.value) ? picture : colour;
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
    const seen =
      own ??
      (element.parent === null ? page : this.#off(element) ? UNSURE : this.under(element.parent));
    this.#behind.set(element, seen);
    return seen;
  }

  #seen(d: Declaration): Seen | null {
    const fill = this.#strict && PICTURE.test(d.value) ? null : this.fill(d);
    return fill === null ? (this.#strict ? UNSURE : null) : { fill, ink: this.inkOf(d.value) };
  }

  /** Whether the element, as far as the source says, need not lie on what it is written in. */
  #off(element: Element): boolean {
    if (!this.#strict) return false;
    const parent = element.parent;
    return (
      this.#styles.get(element)?.some((d) => OFF.test(`${d.property}:${d.value}`)) === true ||
      this.#placed.some((p) => matches(element, p.selector)) ||
      (parent !== null &&
        [...this.#rulesFor(parent), ...(this.#styles.get(parent) ?? [])].some(
          (d) =>
            /^((max-)?(width|height)|inline-size|block-size)$/.test(d.property) &&
            SMALL.test(d.value),
        ))
    );
  }

  /** Everything written beside a background in the rules that style the element. */
  #rulesFor(element: Element): Declaration[] {
    return this.#fills
      .filter((p) => matches(element, p.selector) && !CLEAR.test(p.d.value))
      .flatMap((p) => this.block(p.d));
  }

  /** The element's own background, or null when it has none. */
  on(element: Element, wanted: "all" | "sure" | "plain" = "all"): Seen | null {
    const inline = this.#styles.get(element)?.filter((d) => FILL.test(d.property)) ?? [];
    // Several in one `style` are the branches of a choice.
    if (this.#strict && inline.length > 1) return UNSURE;
    const own = inline.findLast((d) => !CLEAR.test(d.value));
    if (own !== undefined) return this.#seen(own);
    if (this.#strict && inline.length > 0) return null;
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
    // `:not(.off)`, `:has(…)`, `+ .on`: nobody here knows whether it is one of them.
    if (
      this.#strict &&
      about.some(
        (p) =>
          FILL.test(p.d.property) &&
          !calm(p) &&
          ![p.selector.subject, ...p.selector.around].some((c) =>
            c.states.some((s) => TIMED.test(s)),
          ) &&
          (paint === null || p.weight >= paint.weight),
      )
    )
      return UNSURE;
    if (paint !== null && !CLEAR.test(paint.d.value)) return this.#seen(paint.d);
    if (paint !== null && this.#strict) return null;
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

  /** Every text colour a rule sets on something at rest. */
  resting(): readonly Paint[] {
    return this.#texts.filter(
      ({ selector }) =>
        selector.subject.states.length === 0 &&
        selector.subject.pseudo === "" &&
        calmAround(selector),
    );
  }

  /** Whether this background is the one that shows on what its rule names. */
  wins(paint: Paint): boolean {
    return (
      this.#strongest(this.#marked(paint.selector.subject), (p) =>
        covers(p.selector, paint.selector),
      )?.d === paint.d
    );
  }

  /** What shows through where a rule clears the background, when it is the same everywhere. */
  through(d: Declaration): Fill | null {
    const fills = new Set(
      this.styled(d).map((e) =>
        e.parent === null ? "page" : this.#off(e) ? null : (this.under(e.parent)?.fill ?? null),
      ),
    );
    const [fill] = fills;
    return fills.size === 1 ? fill! : null;
  }

  /** Every background a rule sets, on anything. */
  grounds(): readonly Paint[] {
    return this.#fills;
  }

  /** The rules that style what `selector` names, whatever state it is in and whatever tag it has. */
  meeting({ subject, around }: Selector, tag: string | null): Paint[] {
    const marks = tag === null ? subject.marks : [...subject.marks, tag];
    const narrow = { marks, states: [], pseudo: subject.pseudo };
    return [...new Set(this.#marked({ ...subject, marks: [...marks, "*"] }))].filter((p) =>
      covers(
        {
          subject: { ...p.selector.subject, states: [] },
          around: p.selector.around,
        },
        { subject: narrow, around },
        true,
      ),
    );
  }

  pathOf(d: Declaration): string {
    return this.#paths.get(d) ?? "";
  }

  /** The tags the page writes with these classes and ids, in markup or from a script. */
  tagsOf(selector: Selector): string[] {
    const tags = new Set<string>();
    for (const element of this.#elements)
      if (matches(element, selector)) tags.add(element.tag.toLowerCase());
    for (const { tag, classes } of this.#made)
      if (selector.subject.marks.every((m) => m === tag || classes.includes(m.slice(1))))
        tags.add(tag);
    return [...tags];
  }

  /**
   * Whether a rule's elements have words of their own, all in the ink the page starts with: no
   * rule, class or style gives them another, nor anything they lie in, nor the shared sheet.
   */
  written(d: Declaration): boolean {
    const wordy = this.styled(d).filter((e) =>
      e.children.some((c) => c.kind === "text" && /\p{L}{2,}/u.test(c.text)),
    );
    return wordy.length > 0 && wordy.every((e) => !this.#inked(e));
  }

  #inked(element: Element): boolean {
    const other = (d: Declaration) =>
      !/^inherit\b/.test(d.value) && this.tokenOf(d.value) !== NAMES[this.#surface].text;
    for (let at: Element | null = element; at !== null; at = at.parent) {
      const up = at;
      if (
        this.#styles.get(up)?.some((d) => d.property === "color" && other(d)) === true ||
        this.#texts.some(
          (p) => p.selector.subject.pseudo === "" && matches(up, p.selector) && other(p.d),
        ) ||
        this.#classes.get(up)?.some((c) => TEXT_COLOUR.test(c.utility)) === true ||
        classesOf(up).some((c) => /^wb-(primary|badge|muted)$/.test(c)) ||
        (up === element && /^(a|small|th)$/i.test(up.tag))
      )
        return true;
    }
    // A fragment does not show the page around it.
    return this.#texts.some(
      (p) => p.selector.subject.marks.some((m) => m === "body" || m === "html") && other(p.d),
    );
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

  /** Every fill a text can lie on, or null when the source does not say; `sorts`: `.badge.ok` too for `.badge`. */
  behind(d: Declaration, sorts = true): Fill[] | null {
    const ink = this.inkOf(d.value);
    const fills = new Set<Fill>();
    let unsure = false;
    const add = (seen: Seen | null) => {
      if (seen === null || !met(ink, seen.ink)) return;
      if (seen.fill === null) unsure = true;
      else fills.add(seen.fill);
    };
    const written = this.block(d).filter((x) => FILL.test(x.property));
    const own = written.findLast((x) => !CLEAR.test(x.value));
    const last = written.findLast((x) => x.property !== "background-image");
    if (own !== undefined && !(this.#strict && last !== undefined && CLEAR.test(last.value))) {
      const kind = this.#strict ? (this.#seen(own)?.fill ?? null) : this.fill(own);
      return kind === null ? null : [kind];
    }
    // The rule clears the background it would have: what its element lies on shows through.
    if (this.#strict && last !== undefined) {
      const fill = this.through(d);
      return fill === null ? null : [fill];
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
          if (this.#strict && this.#placed.some((p) => covers(p.selector, whole))) {
            unsure = true;
            break;
          }
        }
      }
      // `.badge.ok { background: … }` fills what `.badge { color: … }` writes on.
      if (subject.states.length > 0 || !sorts) continue;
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
    return fills.size > 0 && !(this.#strict && unsure) ? [...fills] : null;
  }
}

/** A style that takes an element off the ground of what it is written in. */
const OFF = /^position:\s*(absolute|fixed)\b/;
/** A background is there, or may be, and what it is cannot be told. */
const UNSURE: Seen = { fill: null, ink: null };

/** An element a script makes: `const go = document.createElement("button"); go.className = "primary"`. */
interface Made {
  readonly tag: string;
  readonly classes: readonly string[];
}

function madeIn(source: Source): Made[] {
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
function within(wide: Compound, narrow: Compound, any = false): boolean {
  return (
    wide.pseudo === narrow.pseudo &&
    (any || wide.marks.length > 0) &&
    wide.marks.every((m) => narrow.marks.includes(m)) &&
    wide.states.every((s) => narrow.states.includes(s))
  );
}

/** The same for whole selectors: `.bar span` says nothing about `.stat span`. */
const covers = (
  wide: Pick<Selector, "subject" | "around">,
  narrow: Pick<Selector, "subject" | "around">,
  /** `*` too, which asks for nothing. */
  any = false,
) =>
  within(wide.subject, narrow.subject, any) &&
  wide.around.every((c) => narrow.around.some((up) => within(c, up)));

const classesNamed = (element: Element | null) =>
  element === null ? "" : `${element.tag} ${classesOf(element).join(" ")}`;
