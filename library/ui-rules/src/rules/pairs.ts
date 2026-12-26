/**
 * Text colours that do not belong to the background they are shown on, over every element of the
 * page and in each of its states, each with the change that mends this place and takes the text
 * of no other one away.
 */
import type { CssRule } from "../read/css.js";
import { fullSelectors, parseSelector, specificity, type Selector } from "../read/selector.js";
import type { Declaration } from "../read/source.js";
import type { Hit } from "../types.js";
import { CLEAR, covers, type Paint, type Painter } from "./paint.js";
import { beats, INSISTS, type Node, type Scene, type Showing, type Shown } from "./shown.js";
import { BASE_BUTTON, statePair } from "./states.js";
import {
  background,
  belongs,
  fillOfToken,
  isStrong,
  NAMES,
  textOn,
  type Fill,
  type Themed,
} from "./theme.js";
import { brief, closed } from "./values.js";

export interface PairHit extends Hit {
  readonly path: string;
}

/** A text and what it stands on, as one element shows them at one moment. */
interface Sight {
  readonly node: Node;
  readonly scene: Scene;
  readonly ink: Shown;
  readonly back: Shown;
  readonly fill: Fill;
}

const nameIn = (value: string) => /--[\w-]+/.exec(value)![0];
const VARIABLE = /^var\(\s*(--[\w-]+)/;

export function wrongPairs(showing: Showing, painter: Painter, surface: Themed): PairHit[] {
  // ── Which text and which background a colour is ─────────────────────────

  /** The theme variable a value comes down to on the element, the page's own names followed. */
  function tokenOf(value: string, on: Node | null, scene: Scene, hops = 4): string | null {
    const name = VARIABLE.exec(value.trim())?.[1];
    if (name === undefined || on === null || painter.isOnce(name)) return painter.tokenOf(value);
    const set = showing.variable(name, on, scene);
    if (set.length === 0) return name;
    if (set.length > 1 || hops === 0) return null;
    return tokenOf(set[0]!.d!.value, set[0]!.on, scene, hops - 1);
  }

  function fillOf({ d, on }: Shown, scene: Scene): Fill | null {
    if (d === null)
      return on === null ? "page" : fillOfToken(nameIn(BASE_BUTTON.background), surface);
    if (CLEAR.test(d.value)) return "page";
    if (!closed(d.value) || painter.isMix(d.value)) return null;
    const token = VARIABLE.test(d.value.trim()) ? tokenOf(d.value, on, scene) : null;
    return (token === null ? null : fillOfToken(token, surface)) ?? painter.fill(d);
  }

  function inkOf({ d, on }: Shown, scene: Scene, rest: Sight | null): string | null {
    if (d === null) return NAMES[surface].text;
    if (!closed(d.value)) return null;
    // A white of the page's own on a button's fill is that fill's text once both follow the theme.
    return (
      tokenOf(d.value, on, scene) ??
      (rest?.ink.d === d && isStrong(rest.fill) ? nameIn(textOn(rest.fill, null, surface)) : null)
    );
  }

  /** Whether some rule of the page sets a text for this fill; it may be around what is not seen. */
  const isGiven = (fill: Fill): boolean =>
    showing.paints.some(({ d }) => {
      const token = d.property === "color" ? painter.tokenOf(d.value) : null;
      return token !== null && belongs(token, fill, surface);
    });

  // ── What is wrong ───────────────────────────────────────────────────────

  /** What the element shows, and whether it is wrong however the open questions are answered. */
  function look(node: Node, scene: Scene, rest: Sight | null): [Sight, boolean] | null {
    const inks = showing.inks(node, scene);
    const grounds = showing.grounds(node, scene);
    if (inks === null || grounds === null) return null;
    const ink = inks[0]!;
    // The page itself, where a rule took away what the text colour was written for.
    const backs = grounds.map((ground) => {
      const cleared = ground.via.find((v) => v.on === ink.on);
      return ground.on !== null || cleared === undefined || showing.isLayered
        ? ground
        : { ...cleared, d: cleared.paint.d, via: [] };
    });
    const back = backs[0]!;
    const fill = fillOf(back, scene);
    if (fill === null) return null;
    const own = ink.on === back.on;
    const isWrong =
      // Nothing is painted: a picture or something filled beside it may lie there.
      back.on !== null &&
      // The shared sheet's button under a text colour it was not given itself.
      (back.d !== null || own) &&
      // The same for a quiet background some way out.
      (own || isStrong(fill) || isAround(ink.on, back.on) || !showing.isLayered) &&
      // An empty element is a text's place only when it is given a text colour.
      (node.words || ink.on === node) &&
      !inks.some((i) =>
        backs.some((b) => {
          const [on, text] = [fillOf(b, scene), inkOf(i, scene, rest)];
          return on === null || text === null || belongs(text, on, surface);
        }),
      ) &&
      // What a piece of markup is put into may give it the right one.
      !(ink.d === null && isPiece(node) && isGiven(fill));
    return [{ node, scene, ink, back, fill }, isWrong];
  }

  const wrong: { readonly sight: Sight; readonly rest: Sight | null }[] = [];
  /** Everything looked at, to know what a new colour would take away. */
  const sights: (Sight & { readonly isWrong: boolean })[] = [];

  function watch(node: Node, isMeant: (sight: Sight) => boolean): void {
    let rest: [Sight, boolean] | null = null;
    for (const scene of showing.scenes(node)) {
      const seen = look(node, scene, rest?.[0] ?? null);
      if (scene.name === "" && scene.taken.size === 0) rest = seen;
      if (seen === null || !isMeant(seen[0])) continue;
      const [sight, isWrong] = seen;
      const { ink, back, fill } = sight;
      sights.push({ ...sight, isWrong });
      const before = rest !== null && rest !== seen && rest[1] ? rest[0] : null;
      if (isWrong && !(before?.ink.d === ink.d && before.back.d === back.d && before.fill === fill))
        wrong.push({ sight, rest: rest === seen ? null : (rest?.[0] ?? null) });
    }
  }

  // Elements that look alike to every rule are looked at once.
  const alike = new Map<string, number>();
  const kinds = new Map<Node, number>();
  const kindOf = (node: Node): number => {
    const { tag, classes, attributes, style, words, open, parent } = node;
    const marks = [...attributes].filter(([name]) => name !== "class" && name !== "style");
    const place = showing.isCounted && parent !== null ? parent.kids.indexOf(node) : 0;
    const around = parent === null ? 0 : (kinds.get(parent) ?? kindOf(parent));
    const key = JSON.stringify([
      [around, place, words, open, tag, ...classes],
      marks,
      style.map((d) => d.valueAt),
    ]);
    const kind = alike.get(key) ?? alike.size + 1;
    alike.set(key, kind);
    kinds.set(node, kind);
    return kind;
  };
  for (const node of showing.nodes) {
    if (showing.carriers(node)[0] !== node) continue;
    const known = alike.size;
    if (kindOf(node) > known) watch(node, () => true);
  }
  // Rules nothing in the markup is an example of: a class a script sets, a list it writes.
  const asked = new Map<string, { selector: Selector; rules: Set<CssRule | null> }>();
  for (const { d, selector } of showing.paints) {
    if (!/^(color|background)/.test(d.property)) continue;
    const key = JSON.stringify([selector.subject, selector.around]);
    const same = asked.get(key);
    if (same === undefined) asked.set(key, { selector, rules: new Set([d.rule]) });
    else same.rules.add(d.rule);
  }
  for (const { selector, rules } of asked.values()) {
    if (showing.isMet(selector)) continue;
    const isMeant = ({ d }: Shown) => d !== null && rules.has(d.rule);
    for (const node of showing.imagined(selector))
      for (const carrier of showing.carriers(node))
        watch(carrier, ({ ink, back }) => isMeant(ink) || isMeant(back));
  }

  // ── What to write ───────────────────────────────────────────────────────

  const hits = new Map<string, PairHit>();
  const add = (d: Declaration, hit: Omit<Hit, "at">) => {
    const key = `${painter.pathOf(d)} ${d.valueAt}`;
    if (!hits.has(key)) hits.set(key, { ...hit, at: d.valueAt, path: painter.pathOf(d) });
  };
  for (const { sight, rest } of wrong) answer(sight, rest);
  return [...hits.values()];

  function answer(sight: Sight, rest: Sight | null): void {
    const { scene, ink, back, fill } = sight;
    const text = textOn(fill, null, surface);
    if (back.d === null) {
      // The light text of a filled button on a button that was given no fill.
      const own = inkOf(ink, scene, rest) === nameIn(NAMES[surface].accentText) ? "accent" : fill;
      const add_ = `button${marksOf(ink.paint)} { background: ${background(own, surface)}; color: ${textOn(own, null, surface)} }`;
      add(ink.d!, {
        found: `background: ${BASE_BUTTON.background}; color: ${brief(ink.d!.value)}`,
        todo: `/workbench-ui.css paints this button: add \`${add_}\``,
      });
      return;
    }

    // A hovered or pressed button stays the button it was.
    const turned = rest !== null && scene.name !== "" && rest.back.d !== back.d;
    const next = turned
      ? statePair(
          fill,
          rest.back.on === back.on ? rest.fill : null,
          scene.name === ":disabled",
          surface,
        )
      : { back: brief(back.d.value), text };
    const pair = `background: ${next.back}; color: ${next.text}`;
    const when =
      scene.name === "" ? "" : `${marksOf(back.paint ?? ink.paint) || back.on!.tag}${scene.name}: `;
    const under = `background: ${brief(back.d.value)}`;
    const found = `${when}${under}${ink.d === null ? " without a text colour" : `; color: ${brief(ink.d.value)}`}`;
    const onto = `${when}color: ${brief(ink.d?.value ?? "")} on ${background(fill, surface)}`;

    const isAbove = ink.on === null || isAround(ink.on, back.on);
    if (!isAbove) {
      const together = painter.block(ink.d!).includes(back.d);
      // Both in one place, the background in a colour of the page's own: that rule answers both.
      if (together && !VARIABLE.test(back.d.value.trim())) return;
      const implied =
        ink.paint === null
          ? !turned
          : back.paint !== null &&
            fullSelectors(ink.d!.rule!).every((s) =>
              isImplied(parseSelector(s), back.paint!.selector),
            );
      if ((together || implied) && !isLost(sight, text)) {
        add(ink.d!, { found: together ? found.slice(when.length) : onto, write: `color: ${text}` });
        return;
      }
    }

    // The rule that sets the colour on the background's own element, or hands it on there.
    const held = isAbove ? (ink.via.find((v) => v.on === back.on)?.paint ?? null) : ink.paint;
    const isOwn = isAbove || ink.on === back.on;
    const wins =
      held === null
        ? isAbove
        : back.paint === null
          ? held.weight < INSISTS
          : beats(back.paint, held);
    // `a:hover { background: … }` is about every link: this one gets a rule of its own.
    const isMeant =
      held === null || back.paint === null || !isTag(back.paint.selector) || isTag(held.selector);
    if (isOwn && wins && isMeant) {
      add(back.d, { found, write: pair });
      return;
    }
    const selector = here(sight, held);
    const what = isOwn && turned ? pair : `color: ${text}`;
    const loud = held !== null && held.weight >= INSISTS ? " !important" : "";
    add(held?.d ?? ink.d!, {
      found: isOwn ? found : onto,
      todo:
        selector === null
          ? `give this text \`${what}\` where it lies on that background`
          : `add \`${selector} { ${what}${loud} }\``,
    });
  }

  /** Whether the new colour could not be read somewhere else this one is shown. */
  function isLost(sight: Sight, text: string): boolean {
    return sights.some(
      ({ ink, fill, isWrong }) => !isWrong && ink.d === sight.ink.d && !isRead(text, fill),
    );
  }

  function isRead(text: string, fill: Fill): boolean {
    return belongs(nameIn(text), fill, surface);
  }

  /** Whether a rule with this selector would also reach a text that its colour cannot be read in. */
  function spoils(selector: string, text: string, insists: boolean): boolean {
    const asked = parseSelector(selector);
    const weight = asked.weight + (insists ? INSISTS : 0);
    return sights.some(({ node, scene, ink, fill, isWrong }) => {
      if (isWrong || isRead(text, fill)) return false;
      for (let at: Node | null = node; at !== null; at = at.parent) {
        const own = at === ink.on ? ink : ink.via.find((v) => v.on === at);
        // A style on the element gives way only to a rule that insists.
        const now = own === undefined ? -Infinity : (own.paint?.weight ?? INSISTS - 1);
        if (weight >= now && showing.holds(at, asked, scene) !== false) return true;
        if (at === ink.on) return false;
      }
      return false;
    });
  }

  /** A selector for this text on this background, at least as strong as the rule that sets it now. */
  function here({ node, scene, ink, back, fill }: Sight, held: Paint | null): string | null {
    const parts = new Map<Node, Set<string>>();
    const mark = (on: Node, marks: readonly string[]) => {
      const all = parts.get(on) ?? new Set<string>();
      parts.set(on, all);
      for (const m of marks) all.add(m);
    };
    const place = (on: Node, paint: Paint | null) => {
      if (paint === null) mark(on, [on.tag, ...[...on.classes].map((c) => `.${c}`)]);
      else
        for (const [at, part] of showing.parts(on, paint.selector, scene))
          mark(at, [...part.marks, ...part.states]);
    };
    place(back.on!, back.paint);
    if (ink.on !== null && !isAround(ink.on, back.on)) place(ink.on, ink.paint);
    if (held !== null && held !== ink.paint) place(back.on!, held);
    // What clears the backgrounds between the two.
    for (const { on, paint } of back.via) if (isAround(back.on, on)) place(on, paint);
    const chain: string[] = [];
    // The same with every element between them.
    let path: string[] = [];
    const steps: string[] = [];
    for (let at: Node | null = node; at !== null; at = at.parent) {
      const marks = [...(parts.get(at) ?? [])].filter((m) => m !== "");
      if (marks.some((m) => /^[+~]/.test(m))) return null;
      const of = (kind: RegExp) => marks.filter((m) => kind.test(m)).join("");
      const part = of(/^[a-z]/i) + of(/^[.#[]/) + of(/^:/);
      steps.unshift(part || at.tag || "*");
      if (part === "") continue;
      chain.unshift(part);
      path = [...steps];
    }
    // Somewhere else the same words may lie on something quiet again: then step by step.
    return (
      [chain.join(" "), path.join(" > ")].find(
        (s) =>
          (held === null || specificity(s) >= held.selector.weight) &&
          !spoils(s, textOn(fill, null, surface), held !== null && held.weight >= INSISTS),
      ) ?? null
    );
  }
}

/** Whether `out` lies around `node`; null is the page itself. */
function isAround(out: Node | null, node: Node | null): boolean {
  if (node === null) return false;
  for (let up = node.parent; up !== null; up = up.parent) if (up === out) return true;
  return out === null;
}

/** Whether the element is part of something a script or a component puts into a place not seen here. */
function isPiece(node: Node): boolean {
  for (let up: Node | null = node; up !== null; up = up.parent) if (up.open) return true;
  return false;
}

const isTag = ({ subject }: Selector) => subject.marks.every((m) => /^[a-z]/.test(m));
const marksOf = (paint: Paint | null) =>
  (paint?.selector.subject.marks ?? []).filter((m) => m !== "button").join("");

/** Whether everything the text's rule styles also has, or lies on, what the background's paints. */
const isImplied = ({ subject, around }: Selector, back: Selector): boolean =>
  [subject, ...around].some((c, i) => covers(back, { subject: c, around: around.slice(i) }));
