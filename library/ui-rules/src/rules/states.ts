/**
 * A background and its text through an element's states: a rule for `:hover`, `:disabled` or
 * `.active` that changes one of them leaves the other as it was, and the two need not be a pair.
 */
import { parseSelector } from "../read/selector.js";
import type { Declaration } from "../read/source.js";
import type { Hit } from "../types.js";
import type { Paint, Painter } from "./paint.js";
import {
  background,
  belongs,
  fillOfToken,
  isStrong,
  textOn,
  type Fill,
  type Themed,
} from "./theme.js";
import { brief } from "./values.js";

/**
 * What `/workbench-ui.css`, which comes before a plain page's own sheet, gives a button the page
 * gave no background: both weigh as little as the bare element, so any rule of the page's wins.
 */
export const BASE_BUTTON = [
  { selector: "button", background: "var(--wb-bg)" },
  { selector: "button:where(:hover:not(:disabled))", background: "var(--wb-hover)" },
] as const;

/** A background that wins in some state: a rule of the page's, or of the base sheet (`d` null). */
interface Ground {
  readonly weight: number;
  readonly order: number;
  readonly states: readonly string[];
  readonly fill: Fill | null;
  readonly value: string;
  readonly d: Declaration | null;
}

/** The states a screen shows, a stronger one after a weaker: a pressed button is hovered too. */
const SCENES: readonly (readonly string[])[] = [
  [":hover"],
  [":focus"],
  [":focus", ":focus-visible"],
  [":hover", ":active"],
  [":disabled"],
];
const NAMED = /^:(hover|focus|focus-visible|active|disabled)$/;

/** Whether a rule with these states holds in the scene; `:not(.off)` and the like are taken to. */
const holds = (states: readonly string[], scene: readonly string[]) =>
  states.every((s) => {
    const not = /^:not\((.*)\)$/.exec(s)?.[1];
    if (not !== undefined) return !scene.includes(not === "[disabled]" ? ":disabled" : not);
    return NAMED.test(s) ? scene.includes(s) : false;
  });

const strongest = <T extends { weight: number; order: number }>(all: readonly T[]): T | null =>
  all.reduce<T | null>(
    (best, one) =>
      best === null ||
      one.weight > best.weight ||
      (one.weight === best.weight && one.order > best.order)
        ? one
        : best,
    null,
  );

/** The pair to write where the background became `kind` over something that rests on `rest`. */
export function statePair(
  kind: Fill,
  rest: Fill | null,
  off: boolean,
  surface: Themed,
): { fill: Fill; back: string; text: string } {
  // A pressed or hovered button stays the button it was.
  const stays = rest !== null && isStrong(rest) && !isStrong(kind) && !off;
  const fill: Fill = !stays
    ? kind
    : rest === "accent" || rest === "accent-hover"
      ? "accent-hover"
      : rest.startsWith("solid-") && !rest.startsWith("solid-hover-")
        ? (rest.replace("solid-", "solid-hover-") as Fill)
        : rest;
  return { fill, back: background(fill, surface), text: textOn(fill, null, surface) };
}

export interface StateHit extends Hit {
  readonly path: string;
}

/** Every place where a state takes the ground from under a text, or the text off its ground. */
export function statePairs(painter: Painter, surface: Themed): StateHit[] {
  const found = new Map<string, StateHit>();
  const add = (d: Declaration, hit: Omit<Hit, "at">) => {
    const key = `${painter.pathOf(d)} ${d.valueAt}`;
    if (!found.has(key)) found.set(key, { ...hit, at: d.valueAt, path: painter.pathOf(d) });
  };
  for (const text of painter.resting()) {
    const { selector } = text;
    const { marks } = selector.subject;
    if (marks.length === 0 || marks.some((m) => m === "html" || m === "body")) continue;
    const tagged = marks.find((m) => /^[a-z]/.test(m));
    const tags = tagged === undefined ? painter.tagsOf(selector) : [tagged];
    for (const tag of tags.length === 0 ? [null] : tags.slice(0, 4)) {
      const rules = painter.meeting(selector, tagged === undefined ? tag : null);
      const grounds = rules.filter((p) => p.d.property !== "color").map((p) => ground(p, painter));
      if (surface === "app-plain" && tag === "button")
        grounds.unshift(
          ...BASE_BUTTON.map((rule, i) => ({
            ...rule,
            weight: parseSelector(rule.selector).weight,
            states: parseSelector(rule.selector).subject.states,
            order: i - BASE_BUTTON.length,
            fill: fillOfToken(/--[\w-]+/.exec(rule.background)![0], surface),
            value: rule.background,
            d: null,
          })),
        );
      const texts = rules
        .filter((p) => p.d.property === "color")
        .map((p) => ({ ...p, states: p.selector.subject.states }));
      const calm = {
        ground: strongest(grounds.filter((g) => g.states.length === 0)),
        text: strongest(texts.filter((t) => t.states.length === 0)),
      };
      // Another rule sets the text at rest: that one is looked at in its turn.
      if (calm.text?.d !== text.d) continue;
      const rest = calm.ground?.fill ?? null;
      // A white of the page's own on a button's fill is that fill's text once both follow the theme.
      const tokenOf = (d: Declaration) =>
        painter.tokenOf(d.value) ??
        (d === text.d &&
        rest !== null &&
        isStrong(rest) &&
        !/^(inherit|currentcolor)$/i.test(d.value)
          ? painter.tokenOf(textOn(rest, null, surface))
          : null);
      if (tokenOf(text.d) === null) continue;
      for (const scene of SCENES) {
        const now = strongest(grounds.filter((g) => holds(g.states, scene)));
        const ink = strongest(texts.filter((t) => holds(t.states, scene)))!;
        if (now === null || (now === calm.ground && ink.d === text.d)) continue;
        if (now.fill === null || reads(tokenOf(ink.d), now.fill, surface)) continue;
        // Both halves in one rule are looked at as a pair already.
        if (now.d !== null && painter.block(now.d).some((x) => x.property === "color")) {
          if (ink.d === text.d) continue;
        }
        const state = scene.at(-1)!;
        const { fill, back, text: on } = statePair(now.fill, rest, state === ":disabled", surface);
        const write = `background: ${back}; color: ${on}`;
        const name = selector.subject.marks.join("");
        const shown = `${name}${state}: background: ${brief(now.value)}; color: ${brief(ink.d.value)}`;
        const direct = now.d !== null && names(now.d, marks);
        if (ink.d !== text.d && (now === calm.ground || !direct)) {
          add(ink.d, { found: shown, write: `color: ${textOn(now.fill, null, surface)}` });
        } else if (direct) add(now.d!, { found: shown, write });
        else {
          const strong = `${tag !== null && tagged === undefined ? tag : ""}${name}${state}${state === ":disabled" ? "" : ":not(:disabled)"}`;
          const shared =
            surface === "app-plain" && fill === "accent-hover"
              ? 'use `class="wb-primary"`, or add '
              : "add ";
          add(text.d, {
            found: `${shown} (from \`${now.d?.rule?.selector ?? BASE_BUTTON[1].selector}\`)`,
            todo: `${shared}\`${strong} { ${write} }\``,
          });
        }
      }
    }
  }
  // `.tab.on { background: accent }` over `.tab { color: … }`, or over the page's own text.
  for (const paint of painter.grounds()) {
    const { d, selector } = paint;
    // Another rule for the same thing covers it: nobody sees this one.
    if (!painter.wins(paint)) continue;
    if (selector.subject.states.some((s) => NAMED.test(s)) || selector.subject.pseudo !== "")
      continue;
    if (painter.block(d).some((x) => x.property === "color")) continue;
    const fill = painter.fill(d);
    if (fill === null) continue;
    const ink = painter.textWith(d);
    if (
      ink === null
        ? !isStrong(fill) || !painter.written(d)
        : reads(painter.tokenOf(ink.value), fill, surface)
    )
      continue;
    add(d, {
      found:
        ink === null
          ? `background: ${brief(d.value)} without a text colour`
          : `background: ${brief(d.value)}; color: ${brief(ink.value)}`,
      write: `background: ${brief(d.value)}; color: ${textOn(fill, null, surface)}`,
    });
  }
  return [...found.values()];
}

const reads = (token: string | null, fill: Fill, surface: Themed) =>
  token === null || belongs(token, fill, surface);

const ground = ({ d, selector, order, weight }: Paint, painter: Painter): Ground => ({
  weight,
  order,
  states: selector.subject.states,
  fill: /^(transparent|none|0)\b/.test(d.value) ? painter.through(d) : painter.fill(d),
  value: d.value,
  d,
});

/** Whether the rule speaks of this very thing, not of every button. */
const names = (d: Declaration, marks: readonly string[]) =>
  (d.rule?.selectors ?? []).some((s) => {
    const own = parseSelector(s).subject.marks;
    return (
      marks.some((m) => own.includes(m) && !/^[a-z]/.test(m)) || marks.every((m) => own.includes(m))
    );
  });
