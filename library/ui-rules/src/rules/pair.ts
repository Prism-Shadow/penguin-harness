/** A text and its background change together with the theme, so they are taken as a pair. */
import type { ClassToken } from "../read/classes.js";
import { grouped } from "../grouped.js";
import { blockOf } from "../read/source.js";
import type { Hit, Rule } from "../types.js";
import { classFor, inState, kitFill, stateOf } from "./color.js";
import { TEXT_COLOUR } from "./palette.js";
import {
  background,
  belongs,
  fillOfToken,
  isStrong,
  textOn,
  tokenIn,
  type Fill,
  type Themed,
} from "./theme.js";
import { brief } from "./values.js";

/** `text-foreground`, `text-(--ui-fg)`: a text colour of the theme. */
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

/** The classes of one string, at rest and in each state that changes only one of the two. */
function* worn(classes: readonly ClassToken[], surface: Themed): Iterable<Hit> {
  const inks = classes.filter(isInk);
  const grounds = classes.filter((c) => kitFill(c.utility, surface) !== null);
  const back = grounds.findLast((c) => c.variants.length === 0);
  const text = inks.findLast((c) => c.variants.length === 0);
  const rest = back === undefined ? null : kitFill(back.utility, surface);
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
    const fill = kitFill(under.utility, surface)!;
    if (isReadOn(over, fill, surface)) continue;
    // A pressed or hovered button stays the button it was.
    const stays = rest !== null && isStrong(rest) && !isStrong(fill) && !state.includes("disabled");
    const next = !stays
      ? fill
      : rest === "accent"
        ? "accent-hover"
        : (rest.replace(/^solid-(?!hover-)/, "solid-hover-") as Fill);
    yield {
      at: (ownBack ?? ownText)!.at,
      found: ownBack ? `${over.token} ${ownBack.token}` : `${under.token} ${over.token}`,
      write: inState(state, [
        classFor("bg", background(next, surface)),
        classFor("text", textOn(next, null, surface)),
      ]),
    };
  }
  if (rest === null || text === undefined || !isStrong(rest) || isReadOn(text, rest, surface))
    return;
  yield {
    at: text.at,
    found: `${back!.token} ${text.token}`,
    write: classFor("text", textOn(rest, null, surface)),
  };
}

export const colorPair: Rule = {
  id: "color-pair",
  level: "problem",
  weight: 95,
  surfaces: ["product", "app-tsx"],
  says: "text colour that does not belong to its background",
  why: "Both change with the theme, and in some of them the text becomes unreadable on this background.",
  how: "A theme variable for the text over a theme variable for the background when the two are not a pair in every theme: in one rule, style or class list, or once hover:, active: or disabled: changes only one of them.",
  instead: {
    product: "the pair: `bg-primary text-primary-foreground`, `bg-muted text-foreground`",
    "app-tsx": "the pair: `background: var(--ui-accent); color: var(--ui-accent-fg)`",
  },
  bad: {
    surface: "app-tsx",
    path: "ui/style.css",
    text: ".send {\n  background: var(--ui-accent);\n  color: var(--ui-fg);\n}\n",
  },
  good: {
    surface: "app-tsx",
    path: "ui/style.css",
    text: ".send {\n  background: var(--ui-accent);\n  color: var(--ui-accent-fg);\n}\n",
  },
  *find(source, { surface }) {
    if (surface === "standalone") return;
    for (const text of source.declarations) {
      if (text.property !== "color") continue;
      const block = blockOf(source, text);
      const backs = block.filter((d) => /^background(-color|-image)?$/.test(d.property));
      // `background: on ? … : …` beside `color: on ? … : …`: which goes with which, code decides.
      if (backs.length !== 1 || block.filter((d) => d.property === "color").length > 1) continue;
      const token = tokenIn(text.value);
      const fill = fillOfToken(tokenIn(backs[0]!.value) ?? "", surface);
      if (fill === null || token === null || belongs(token, fill, surface)) continue;
      yield {
        at: text.valueAt,
        found: `background: ${brief(backs[0]!.value)}; color: ${brief(text.value)}`,
        write: `color: ${textOn(fill, null, surface)}`,
      };
    }
    for (const { classes } of source.classes) {
      yield* chosen(classes, surface);
      for (const own of grouped(classes, (c) => c.list).values()) yield* worn(own, surface);
    }
  },
};
