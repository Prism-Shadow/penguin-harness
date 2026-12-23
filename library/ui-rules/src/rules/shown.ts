/**
 * What a page shows: the text colour and the background that win on an element, at rest and in
 * each of its states, worked out from the markup as a browser does. Where the source leaves it
 * open, every colour it may be is given, so that a rule can speak of what is wrong with all of
 * them and of nothing else.
 */
import { splitTop } from "../read/css.js";
import { attribute, HOLE, type Element } from "../read/markup.js";
import {
  classesOf,
  fullSelectors,
  parseSelector,
  type Compound,
  type Selector,
} from "../read/selector.js";
import type { Declaration } from "../read/source.js";
import type { ScanContext } from "../types.js";
import { CLEAR, isDark, madeIn, PICTURE, sometimes, type Made, type Paint } from "./paint.js";
import { TEXT_COLOUR } from "./palette.js";
import type { Themed } from "./theme.js";

/** An element as the rules see it: one of the markup, or one that only a selector speaks of. */
export interface Node {
  /** Empty when nobody says which. */
  readonly tag: string;
  readonly classes: ReadonlySet<string>;
  /** Null for a value that is computed. */
  readonly attributes: ReadonlyMap<string, string | null>;
  readonly parent: Node | null;
  readonly kids: Node[];
  /** Something is written in it. */
  readonly words: boolean;
  readonly style: readonly Declaration[];
  /** Stands for whatever a piece of markup is put into. */
  readonly open: boolean;
  /** Attributes come in from where this cannot see. */
  readonly spread: boolean;
  /** Its text colour, its background, come from a component or from a class no rule here has. */
  readonly inked: boolean;
  readonly filled: boolean;
  /** Nobody wrote it: only a selector speaks of it. */
  readonly made: boolean;
  /** The one it is a copy of. */
  readonly of: Node | null;
}

/** A rule on the element it meets. */
interface Met {
  readonly on: Node;
  readonly paint: Paint;
}

/** One colour an element may show: its declaration and the element it is set on. */
export interface Shown {
  /** Null for what the page starts with, and for what the shared sheet gives a button. */
  readonly d: Declaration | null;
  readonly on: Node | null;
  readonly paint: Paint | null;
  /** The rules that hand it on from there: `color: inherit`, `background: none`. */
  readonly via: readonly Met[];
}

/** A moment: the states of the elements, and those taken to hold wherever a rule asks for them. */
export interface Scene {
  readonly name: string;
  readonly states: ReadonlyMap<Node, readonly string[]>;
  readonly taken: ReadonlySet<string>;
}

/** Null: the source leaves it open. */
type Tri = boolean | null;
const both = (a: Tri, b: Tri): Tri => (a === false || b === false ? false : a && b);
const either = (a: Tri, b: Tri): Tri => (a === true || b === true ? true : a === null ? a : b);

const INHERITS = /^(inherit|currentcolor|unset)\b/i;
const RESETS = /^(initial|revert|revert-layer)\b/i;
const PLACED = /^(absolute|fixed)\b/;
/** A dot, a swatch or a bar: words inside its element mostly stand beside it. */
const SMALL = /^(\d|1\d|20)(\.\d+)?px$|^(0?\.\d+|1(\.[01]\d*|\.2|\.25)?)r?em$/;
const SIZE = /^((max-)?(width|height)|inline-size|block-size)$/;
/** What a piece of markup leaves out: a rule that asks for it holds. */
const FRAME = /^(html|body|main|#app|#root)$/;
const CONTROL = /^(button|input|select|textarea|fieldset)$/;
/** Elements with a text colour, with a background, of the shared sheet's or the browser's own. */
const INKED = /^(a|small|th|mark|legend|figcaption|option)$/;
const FILLED = /^(input|select|textarea|mark|kbd|code|pre|dialog|option)$/;
const SHARED = /^wb-/;
/** `button.wb-primary` in the shared sheet; what weighs less in the page's own gives way to it. */
const SHARED_WEIGHT = 101;
const HOST = /^(button|input|select|textarea|a|summary|label)$/;
/** Nothing is written in these. */
const MUTE =
  /^(svg|img|picture|video|audio|canvas|iframe|br|hr|script|style|template|link|meta|head|title|source|slot|progress|meter)$/;
const DRAWN = /^(img|picture|video|canvas|svg|iframe|object|embed)$|^[A-Z]|\./;
const NIGHT = /\.((?:is-|theme-|mode-)?(?:dark|night)(?:-(?:theme|mode))?)(?![\w-])/;
const NAMED = /^:(hover|focus|focus-visible|focus-within|active|disabled|enabled|link|any-link)$/;
/** What `!important` weighs above every other rule. */
export const INSISTS = 1e9;

type Part = "ink" | "colour" | "picture" | "place" | "size";
/** What a declaration decides. */
function decides(property: string, part: Part): boolean {
  switch (part) {
    case "ink":
      return property === "color" || property === "all";
    case "colour":
      return /^(background(-color)?|all)$/.test(property);
    case "picture":
      return /^(background(-image)?|all)$/.test(property);
    case "place":
      return property === "position";
    case "size":
      return SIZE.test(property);
  }
}
const PARTS: readonly Part[] = ["ink", "colour", "picture", "place", "size"];

/** Nothing holds but what always does. */
const REST: Scene = { name: "", states: new Map(), taken: new Set() };
/** Every state may hold: for asking whether a rule ever meets an element. */
const EVER: Scene = { name: "ever", states: new Map(), taken: new Set() };

export const beats = (one: Paint, other: Paint): boolean =>
  one.weight > other.weight || (one.weight === other.weight && one.order > other.order);
const strongest = (paints: readonly Paint[]): Paint | null =>
  paints.reduce<Paint | null>(
    (best, one) => (best === null || beats(one, best) ? one : best),
    null,
  );

/** An element that is written nowhere: the page's frame, or what a selector speaks of. */
const bare = (own: Partial<Node>): Node => ({
  tag: "",
  classes: new Set(),
  attributes: new Map(),
  parent: null,
  kids: [],
  words: false,
  style: [],
  open: false,
  spread: false,
  inked: false,
  filled: false,
  made: false,
  of: null,
  ...own,
});

const PAGE: Shown = { d: null, on: null, paint: null, via: [] };

export class Showing {
  /** The markup's elements. */
  readonly nodes: Node[] = [];
  /** The rules that decide a colour, a variable or where something stands, for each selector. */
  readonly paints: Paint[] = [];
  /** Whether some rule asks how an element stands among the others: `+ .on`, `:first-child`. */
  isCounted = false;
  /** Whether something the source does not show may lie behind a text: a picture, a layer. */
  isLayered = false;
  readonly #surface: Themed;
  readonly #worn = new Set<string>();
  readonly #parsed = new Map<string, Selector>();
  readonly #made: Made[] = [];
  readonly #page = bare({ tag: "body", parent: bare({ tag: "html" }) });
  readonly #named = new Set<string>();
  readonly #byMark = new Map<string, Paint[]>();
  readonly #nodesBy = new Map<string, Node[]>();
  readonly #reach = new Map<Node, readonly Paint[]>();

  constructor({ sources }: ScanContext, surface: Themed) {
    this.#surface = surface;
    const styles = new Map<Element, Declaration[]>();
    const layers: string[] = [];
    for (const { elements } of sources)
      for (const e of elements) {
        if (!/^(html|body)$/i.test(e.tag)) for (const c of classesOf(e)) this.#worn.add(c);
        this.isLayered ||= DRAWN.test(e.tag);
      }
    for (const { declarations } of sources)
      for (const d of declarations) {
        if (d.rule !== null) this.#rule(d, layers);
        else if (d.element !== null) push(styles, d.element, d);
      }
    for (const source of sources) {
      this.#made.push(...madeIn(source));
      const outside =
        source.kind === "markup" ? this.#page : bare({ open: true, parent: this.#page });
      const worn = new Map<Element, { classes: string[]; inked: boolean; filled: boolean }>();
      for (const { classes, element } of source.classes) {
        if (element === null) continue;
        const own = worn.get(element) ?? { classes: [], inked: false, filled: false };
        worn.set(element, own);
        for (const c of classes)
          if (this.#named.has(c.token)) {
            if (c.sometimes !== true) own.classes.push(c.token);
          } else {
            own.inked ||= TEXT_COLOUR.test(c.utility) || SHARED.test(c.token);
            own.filled ||= /^(bg|from|via|to)-/.test(c.utility) || SHARED.test(c.token);
          }
      }
      const known = new Map<Element, Node>();
      for (const e of source.elements) this.#element(e, worn.get(e), styles.get(e), known, outside);
    }
  }

  #rule(d: Declaration, layers: string[]): void {
    const rule = d.rule!;
    // `.dark` on a part of the page is that part's class; on the whole page it is a mode.
    const night = NIGHT.exec(`${rule.parents.join(" ")} ${rule.selector}`)?.[1];
    if ((isDark(d) && !(night !== undefined && this.#worn.has(night))) || sometimes(d)) return;
    this.isLayered ||= PICTURE.test(d.value) || (d.property === "position" && PLACED.test(d.value));
    if (!d.property.startsWith("--") && !PARTS.some((part) => decides(d.property, part))) return;
    // What stands in a layer gives way to what stands in none, and an earlier layer to a later one.
    const layer = rule.atRules.filter((at) => /^@layer\b/.test(at)).join(" ");
    if (layer !== "" && !layers.includes(layer)) layers.push(layer);
    const under = layer === "" ? 0 : layers.indexOf(layer) * 1e6 - 1e8;
    const insists = /!\s*important$/i.test(d.value) ? INSISTS : 0;
    for (const text of fullSelectors(rule)) {
      const selector = parseSelector(text);
      if (selector.subject.pseudo !== "") continue;
      const weight = selector.weight + under + insists;
      const paint = { selector, d, order: this.paints.length, weight };
      this.paints.push(paint);
      push(this.#byMark, keyOf(selector.subject.marks), paint);
      for (const { marks, states } of [selector.subject, ...selector.around]) {
        for (const mark of marks) if (mark.startsWith(".")) this.#named.add(mark.slice(1));
        this.isCounted ||= states.some((at) => /[+~]|:(first|last|only|nth)-/.test(at));
      }
    }
  }

  #element(
    e: Element,
    worn: { classes: string[]; inked: boolean; filled: boolean } | undefined,
    style: Declaration[] | undefined,
    known: Map<Element, Node>,
    outside: Node,
  ): void {
    const component = /^[A-Z]|\./.test(e.tag);
    const tag = component ? e.tag : e.tag.toLowerCase();
    const up = e.parent === null ? undefined : known.get(e.parent);
    const parent = up ?? (tag === "html" ? null : tag === "body" ? this.#page.parent : outside);
    const written = e.children.some(
      (c) => c.kind === "code" || (c.kind === "text" && /[\p{L}\p{N}]/u.test(c.text)),
    );
    const node = bare({
      tag,
      classes: new Set([...classesOf(e), ...(worn?.classes ?? [])]),
      attributes: new Map(
        e.attributes.map(({ name, value }) => [
          name.toLowerCase(),
          value === true ? "" : value === null || value.includes(HOLE) ? null : value,
        ]),
      ),
      parent,
      words: written && !MUTE.test(tag),
      style: style ?? [],
      spread: e.spread,
      inked: component || worn?.inked === true || attribute(e, "color") !== undefined,
      filled: component || worn?.filled === true || attribute(e, "bgcolor") !== undefined,
    });
    known.set(e, node);
    parent?.kids.push(node);
    this.nodes.push(node);
    for (const mark of marksOf(node)) push(this.#nodesBy, mark, node);
  }

  // ── Whether a rule holds ────────────────────────────────────────────────

  /** The same few parts of selectors are asked of every element. */
  #parse(text: string): Selector {
    let parsed = this.#parsed.get(text);
    if (parsed === undefined) this.#parsed.set(text, (parsed = parseSelector(text)));
    return parsed;
  }

  #mark(node: Node, mark: string): Tri {
    if (mark.startsWith(".")) return node.classes.has(mark.slice(1));
    if (!/^[#[]/.test(mark)) return node.tag.toLowerCase() === mark;
    const [, name = "id", how = "", wanted = mark.startsWith("#") ? mark.slice(1) : undefined] =
      ATTRIBUTE.exec(mark) ?? [];
    const have = node.attributes.get(name.toLowerCase());
    if (have === undefined) return node.spread ? null : false;
    if (wanted === undefined) return true;
    if (have === null) return null;
    if (how === "^") return have.startsWith(wanted);
    if (how === "$") return have.endsWith(wanted);
    if (how === "*") return have.includes(wanted);
    if (how === "~") return have.split(/\s+/).includes(wanted);
    return have === wanted || (how === "|" && have.startsWith(`${wanted}-`));
  }

  #state(node: Node, state: string, scene: Scene): Tri {
    if (scene.taken.has(state)) return true;
    const inner = /^:(not|is|where)\(([\s\S]*)\)$/.exec(state);
    if (inner !== null) {
      let any: Tri = false;
      for (const { text } of splitTop(inner[2]!, ",")) {
        const { subject, around } = this.#parse(text);
        // Ever is not always: `:not(:hover)` holds at times, `:not(.off)` as the classes say.
        const open = around.length > 0 || (scene === EVER && subject.states.length > 0);
        const fits = this.#is(node, open ? { ...subject, states: [] } : subject, scene);
        any = either(any, open ? both(fits, null) : fits);
      }
      return inner[1] !== "not" || any === null ? any : !any;
    }
    if (/^[+~]/.test(state)) return this.#beside(node, state, scene);
    if (/^:(first|last|only|nth)-/.test(state)) return placeOf(node, state);
    if (state === ":link" || state === ":any-link") return node.tag === "a";
    if (!NAMED.test(state)) return null;
    const control = CONTROL.test(node.tag) || node.made;
    if (scene === EVER) return control || !/^:(dis|en)abled$/.test(state);
    const off = node.attributes.has("disabled");
    const now = scene.states.get(node) ?? [];
    if (state === ":enabled") return control && !off && !now.includes(":disabled");
    return now.includes(state) || (state === ":disabled" && off);
  }

  /** `+ .on`, `~ .on`: whether one like that stands before the element. */
  #beside(node: Node, state: string, scene: Scene): Tri {
    const { subject, around } = this.#parse(state.slice(1));
    const all = node.parent?.kids ?? [];
    const at = all.indexOf(node.of ?? node);
    if (at === -1 || around.length > 0) return null;
    // Before the first of a list that code writes, another one may stand.
    if (at === 0 && node.parent!.open) return null;
    return all
      .slice(state.startsWith("+") ? Math.max(0, at - 1) : 0, at)
      .reduce<Tri>((any, one) => either(any, this.#is(one, subject, scene)), false);
  }

  #is(node: Node, { marks, states }: Pick<Compound, "marks" | "states">, scene: Scene): Tri {
    let all: Tri = true;
    for (const mark of marks) if ((all = both(all, this.#mark(node, mark))) === false) return false;
    for (const state of states) {
      const holds = this.#state(node, state, scene) ?? (scene === EVER ? true : null);
      if ((all = both(all, holds)) === false) return false;
    }
    return all;
  }

  /** Whether the element lies where the selector's parts from `i` on ask. */
  #lies(
    node: Node,
    around: readonly Compound[],
    i: number,
    scene: Scene,
    /** What is known already: `.a .a .a` can be laid out in more ways than there is time for. */
    known = new Map<Node, Tri[]>(),
  ): Tri {
    const part = around[i];
    if (part === undefined) return true;
    const own = known.get(node) ?? [];
    known.set(node, own);
    if (own[i] !== undefined) return own[i];
    let any: Tri = false;
    for (let up = node.parent; up !== null; up = up.parent) {
      if (up.open) {
        const isFrame = around.slice(i).every(({ marks }) => marks.every((m) => FRAME.test(m)));
        any = either(any, isFrame || null);
        break;
      }
      const fits = this.#is(up, part, scene);
      if (fits !== false)
        any = either(any, both(fits, this.#lies(up, around, i + 1, scene, known)));
      if (any === true || part.direct === true) break;
    }
    return (own[i] = any);
  }

  holds(node: Node, { subject, around }: Pick<Selector, "subject" | "around">, scene: Scene): Tri {
    const fits = this.#is(node, subject, scene);
    return fits === false ? false : both(fits, this.#lies(node, around, 0, scene));
  }

  /** The rules that meet the element in some state. */
  #rulesFor(node: Node): readonly Paint[] {
    let found = this.#reach.get(node);
    if (found === undefined) {
      found = [...marksOf(node), "*"]
        .flatMap((mark) => this.#byMark.get(mark) ?? [])
        .filter((p) => this.holds(node, p.selector, EVER) !== false);
      this.#reach.set(node, found);
    }
    return found;
  }

  /** The rule that wins, then those that would if they held. */
  #winners(node: Node, wanted: (d: Declaration) => boolean, scene: Scene): [Paint | null, Paint[]] {
    const sure: Paint[] = [];
    const open: Paint[] = [];
    for (const p of this.#rulesFor(node)) {
      if (!wanted(p.d)) continue;
      const holds = this.holds(node, p.selector, scene);
      if (holds !== false) (holds ? sure : open).push(p);
    }
    const best = strongest(sure);
    return [best, open.filter((p) => best === null || beats(p, best))];
  }

  // ── What wins ───────────────────────────────────────────────────────────

  /**
   * What may win for one part of the element, the likeliest first, a style on the element
   * included; null where something wins that is not written here.
   */
  #own(
    node: Node,
    part: "ink" | "colour",
    scene: Scene,
  ): [Declaration | null, Paint | null][] | null {
    const inline = node.style.filter((d) => decides(d.property, part));
    // Several in one `style` are the branches of a choice.
    if (inline.length > 1) return null;
    const [best, open] = this.#winners(node, (d) => decides(d.property, part), scene);
    const [style] = inline;
    if (style !== undefined) {
      const louder = open.filter((p) => p.weight >= INSISTS);
      const first: [Declaration, Paint | null] =
        best !== null && best.weight >= INSISTS ? [best.d, best] : [style, null];
      return [first, ...louder.map((p): [Declaration, Paint] => [p.d, p])];
    }
    const weight = best?.weight ?? -Infinity;
    const hidden = part === "ink" ? node.inked : node.filled;
    const shared = [...node.classes].some((c) => SHARED.test(c));
    if (hidden && !(shared && weight >= SHARED_WEIGHT)) return null;
    if (node.spread && best === null) return null;
    if (weight < 1) {
      // The shared sheet speaks of the bare tag, which outweighs `:where()` and any layer.
      const tagged = (part === "ink" ? INKED : FILLED).test(node.tag);
      if (tagged || (best !== null && CONTROL.test(node.tag))) return null;
    }
    return [[best?.d ?? null, best], ...open.map((p): [Declaration, Paint] => [p.d, p])];
  }

  /** The text colours the element may have; null where nothing here can tell. */
  inks(node: Node, scene: Scene): Shown[] | null {
    if (node.open) return this.inks(node.parent!, scene);
    const own = this.#own(node, "ink", scene);
    if (own === null) return null;
    const out: Shown[] = [];
    for (const [d, paint] of own) {
      if (d !== null && RESETS.test(d.value)) return null;
      if (d !== null && !INHERITS.test(d.value)) {
        out.push({ d, on: node, paint, via: [] });
        continue;
      }
      const from = node.parent === null ? [PAGE] : this.inks(node.parent, scene);
      if (from === null) return null;
      out.push(...handed(from, node, paint));
    }
    return out;
  }

  /** The backgrounds that may show behind the element's words; null where nothing here can tell. */
  grounds(node: Node, scene: Scene): Shown[] | null {
    if (node.open) return null;
    const own = this.#own(node, "colour", scene);
    if (own === null) return null;
    const [picture, pictures] = this.#winners(node, (d) => decides(d.property, "picture"), scene);
    const drawn = [picture, ...pictures].map((p) => p?.d);
    if ([...drawn, ...node.style].some((d) => d !== undefined && isPicture(d))) return null;
    const out: Shown[] = [];
    for (const [d, paint] of own) {
      if (d !== null && /^(initial|revert|revert-layer|currentcolor)\b/i.test(d.value)) return null;
      if (d !== null && !CLEAR.test(d.value)) {
        out.push({ d, on: node, paint, via: [] });
        continue;
      }
      if (d === null && node.tag === "button") {
        if (this.#surface !== "app-plain") return null;
        out.push({ d: null, on: node, paint: null, via: [] });
        continue;
      }
      const from =
        node.parent === null ? [PAGE] : this.#isOff(node) ? null : this.grounds(node.parent, scene);
      if (from === null) return null;
      out.push(...handed(from, node, paint));
    }
    return out;
  }

  /** Whether the element, as far as the source says, need not lie on what it is written in. */
  #isOff(node: Node): boolean {
    const says = (at: Node, part: Part, value: RegExp) =>
      [...at.style, ...this.#rulesFor(at).map((p) => p.d)].some(
        (d) => decides(d.property, part) && value.test(d.value),
      );
    return says(node, "place", PLACED) || says(node.parent!, "size", SMALL);
  }

  /** The values a page's own variable may have on the element; none when the page never sets it. */
  variable(name: string, node: Node, scene: Scene): Shown[] {
    if (node.open) return this.variable(name, node.parent!, scene);
    const style = node.style.findLast((d) => d.property === name);
    if (style !== undefined) return [{ d: style, on: node, paint: null, via: [] }];
    const [best, open] = this.#winners(node, (d) => d.property === name, scene);
    const above =
      best === null && node.parent !== null ? this.variable(name, node.parent, scene) : [];
    const own = best === null ? open : [best, ...open];
    return [...above, ...own.map((paint) => ({ d: paint.d, on: node, paint, via: [] }))];
  }

  // ── What to look at ─────────────────────────────────────────────────────

  /** The moments worth looking at: those a rule for the element, or for one around it, asks for. */
  scenes(node: Node): Scene[] {
    const up: Node[] = [];
    for (let at: Node | null = node; at !== null; at = at.parent) up.push(at);
    const asked = new Set<string>();
    const unknown = new Set<string>();
    const settled = new Map<string, boolean>();
    const isOpen = (state: string): boolean => {
      let open = settled.get(state);
      if (open === undefined) {
        open = !/^:not\(/.test(state) && up.some((n) => this.#state(n, state, REST) === null);
        settled.set(state, open);
      }
      return open;
    };
    for (const at of up)
      for (const { selector } of this.#rulesFor(at)) {
        const states = [selector.subject, ...selector.around].flatMap((c) => c.states);
        for (const s of states)
          for (const [name] of s.matchAll(/:(hover|focus(-visible|-within)?|active|disabled)\b/g))
            asked.add(name);
        // `:checked`, `:has(…)`: nobody here knows, so once with it and once without.
        const left = states.filter(isOpen);
        if (left.length > 0) unknown.add(left.join("\n"));
      }
    const all = (states: readonly string[], from = 0) =>
      new Map<Node, readonly string[]>(up.slice(from).map((n) => [n, states]));
    const moments: Scene[] = [REST];
    const add = (name: string, states: ReadonlyMap<Node, readonly string[]>) =>
      moments.push({ name, states, taken: new Set() });
    if (asked.has(":hover")) {
      add(":hover", all([":hover"]));
      // The pointer is on what lies around it.
      add(":hover", all([":hover"], 1));
    }
    if ([...asked].some((s) => s.startsWith(":focus"))) {
      const host = up.find((n) => HOST.test(n.tag) || n.attributes.has("tabindex")) ?? node;
      const within = all([":focus-within"], up.indexOf(host));
      const clicked = [":focus", ":focus-within"];
      add(":focus", new Map([...within, [host, clicked]]));
      add(":focus-visible", new Map([...within, [host, [...clicked, ":focus-visible"]]]));
    }
    if (asked.has(":active")) add(":active", all([":hover", ":active"]));
    const control = up.find((n) => CONTROL.test(n.tag) || n.made);
    if (asked.has(":disabled") && control !== undefined)
      add(":disabled", new Map([[control, [":disabled"]]]));
    const taken = [...unknown].slice(0, 6).map((states) => new Set(states.split("\n")));
    return [
      ...moments,
      ...taken.flatMap((set) =>
        moments
          .filter((m) => m.name === "" || m.name === ":hover")
          .map((m) => ({ ...m, taken: set })),
      ),
    ];
  }

  /** The elements in and at this one that hold words, or may once a script writes them. */
  carriers(node: Node): Node[] {
    if (MUTE.test(node.tag)) return [];
    const own = node.words || node.kids.length === 0 ? [node] : [];
    return [...own, ...node.kids.flatMap((kid) => this.carriers(kid))];
  }

  /** Whether some element of the markup is one the selector speaks of, in some state. */
  isMet(selector: Selector): boolean {
    const mark = keyOf(selector.subject.marks);
    const near = mark === "*" ? this.nodes : (this.#nodesBy.get(mark) ?? []);
    return FRAME.test(mark) || near.some((n) => this.holds(n, selector, EVER) === true);
  }

  /**
   * The elements a rule may come to hold for when nothing in the markup is one as it stands: those
   * that lack only a class or an attribute, which a script gives them, else the one it describes.
   */
  imagined({ subject: { marks }, around }: Selector): Node[] {
    const near = [...new Set(marks.flatMap((m) => this.#nodesBy.get(m) ?? []))].filter(
      (n) =>
        marks.every((m) => /^[.[]/.test(m) || this.#mark(n, m) === true) &&
        this.#lies(n, around, 0, EVER) === true,
    );
    // They have every mark there is: what they never have is the state, a link that is `:disabled`.
    if (near.some((n) => marks.every((m) => this.#mark(n, m) === true))) return [];
    if (near.length > 0) return near.slice(0, 8).map((n) => copy(n, n.parent, marks));
    let at = bare({ open: true, parent: this.#page });
    for (const part of [...around].reverse()) at = copy(bare({ made: true }), at, part.marks);
    const tags = marks.some((m) => /^[a-z]/.test(m)) ? [""] : this.#tagsOf(marks);
    return tags.map((tag) => copy(bare({ tag, made: true }), at, marks));
  }

  /** The tags a script writes with these classes. */
  #tagsOf(marks: readonly string[]): string[] {
    const tags = this.#made
      .filter(({ classes }) => marks.every((m) => classes.includes(m.slice(1))))
      .map(({ tag }) => tag);
    return tags.length === 0 ? [""] : [...new Set(tags)].slice(0, 4);
  }

  /** The element each part of the selector means where it holds for `node`. */
  parts(node: Node, { subject, around }: Selector, scene: Scene): [Node, Compound][] {
    const out: [Node, Compound][] = [[node, subject]];
    let at = node.parent;
    for (const part of around) {
      while (at !== null && this.#is(at, part, scene) !== true) at = at.parent;
      if (at === null) break;
      out.push([at, part]);
      at = at.parent;
    }
    return out;
  }
}

const isPicture = (d: Declaration) => decides(d.property, "picture") && PICTURE.test(d.value);

const handed = (from: readonly Shown[], on: Node, paint: Paint | null): Shown[] =>
  from.map((f) => (paint === null ? f : { ...f, via: [{ on, paint }, ...f.via] }));

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const same = map.get(key);
  if (same === undefined) map.set(key, [value]);
  else same.push(value);
}

/** `[aria-pressed="true"]`: the name, how it is compared, and with what. */
const ATTRIBUTE = /^\[\s*([\w-]+)\s*(?:([~|^$*]?)=\s*["']?([^"'\]]*?)["']?(?:\s+[is])?)?\s*\]$/;

/** What an element is looked up by, and which of these a rule is kept under. */
const marksOf = (node: Node): string[] => [
  node.tag.toLowerCase(),
  ...[...node.classes].map((c) => `.${c}`),
  ...[...node.attributes].map(([name, value]) =>
    name === "id" && value !== null ? `#${value}` : `[${name}`,
  ),
];
function keyOf(marks: readonly string[]): string {
  const mark = marks.find((m) => !m.startsWith("[")) ?? marks[0];
  if (mark === undefined) return "*";
  return mark.startsWith("[") ? `[${/[\w-]+/.exec(mark)?.[0].toLowerCase()}` : mark;
}

/** Whether an element has the place `:first-child` or `:nth-child(odd)` asks for. */
function placeOf(node: Node, state: string): Tri {
  // Code may write any number of them beside each other.
  if (node.parent === null || node.parent.open) return null;
  const { kids } = node.parent;
  const at = kids.indexOf(node.of ?? node) + 1;
  if (at === 0) return null;
  if (state === ":first-child") return at === 1;
  if (state === ":last-child") return at === kids.length;
  if (state === ":only-child") return kids.length === 1;
  const m = /^:nth-(last-)?child\((?:(odd|even)|(\d*)n(?:\+(\d+))?|(\d+))\)$/.exec(
    state.replace(/\s/g, ""),
  );
  if (m === null) return null;
  const place = m[1] === undefined ? at : kids.length + 1 - at;
  if (m[5] !== undefined) return place === Number(m[5]);
  const step = m[2] !== undefined ? 2 : Number(m[3] || 1);
  const from = m[2] === undefined ? Number(m[4] ?? 0) : m[2] === "odd" ? 1 : 0;
  return place >= from && (step === 0 ? place === from : (place - from) % step === 0);
}

/** The element with these marks as well, and everything in it. */
function copy(node: Node, parent: Node | null, marks: readonly string[]): Node {
  const attributes = new Map(node.attributes);
  const classes = new Set(node.classes);
  let { tag } = node;
  for (const mark of marks) {
    const [, name, , value = ""] = ATTRIBUTE.exec(mark) ?? [];
    if (name !== undefined) attributes.set(name.toLowerCase(), value);
    else if (mark.startsWith(".")) classes.add(mark.slice(1));
    else if (mark.startsWith("#")) attributes.set("id", mark.slice(1));
    else tag = mark;
  }
  const made: Node = { ...node, tag, classes, attributes, parent, kids: [], of: node.of ?? node };
  made.kids.push(...node.kids.map((kid) => copy(kid, made, [])));
  return made;
}
