/** Motion: it names what moves, keeps the theme's pace, and stops for people who ask it to. */
import { splitTop, type CssRule } from "../read/css.js";
import { closing, stringsIn, type Declaration, type Source } from "../read/source.js";
import type { Rule, ScanContext, Surface } from "../types.js";
import { lengthsIn } from "./values.js";

const TIMING =
  /^(ease(-in|-out|-in-out)?|linear|step-(start|end)|allow-discrete|normal|(cubic-bezier|steps|linear|var|calc|env)\(.*\)|-?[\d.]+m?s)$/;

/** A page's own variable as it is declared, one step. */
export function resolved(value: string, context: ScanContext): string {
  const name = /^var\(\s*(--[\w-]+)\s*\)$/.exec(value)?.[1];
  if (name === undefined || !context.declared.has(name)) return value;
  for (const source of context.sources)
    for (const d of source.declarations) if (d.property === name) return d.value;
  return value;
}

/** Whether one transition of the list leaves out the property, which means every property. */
const nameless = (part: string) => {
  const words = splitTop(part, " ").map((w) => w.text);
  return (
    words.includes("all") ||
    (words.some((w) => /^-?[\d.]+m?s$/.test(w)) && words.every((w) => TIMING.test(w)))
  );
};

export const transitionAll: Rule = {
  id: "transition-all",
  level: "problem",
  weight: 50,
  surfaces: ["product", "app-tsx", "app-plain", "standalone"],
  says: "transition on every property",
  why: "Whatever changes next moves too: sizes and positions slide about, and scrolling gets rough.",
  how: "`transition: all`, a transition with no property named, `transition-all`, or a variable that holds one of them.",
  instead: {
    product: "`transition-colors`, `transition-opacity` or `transition-transform`",
    "app-tsx": "`transition: background-color var(--ui-dur-fast) var(--ui-ease-out)`",
    "app-plain": "`transition: background-color var(--ui-dur-fast) var(--ui-ease-out)`",
    standalone: "`transition: background-color 150ms ease-out`",
  },
  bad: {
    surface: "standalone",
    path: "style.css",
    text: ".card {\n  transition: all 0.3s ease;\n}\n",
  },
  good: {
    surface: "standalone",
    path: "style.css",
    text: ".card {\n  transition: background-color 150ms, transform 150ms;\n}\n",
  },
  *find(source, context) {
    for (const d of source.declarations) {
      if (d.property !== "transition" && d.property !== "transition-property") continue;
      const value = resolved(d.value, context);
      if (/^(none|inherit|initial|unset)\b/.test(value)) continue;
      if (
        d.property === "transition-property"
          ? /\ball\b/.test(value)
          : splitTop(value, ",").some((p) => nameless(p.text))
      )
        yield { at: d.valueAt, found: `${d.property}: ${d.value.slice(0, 40)}` };
    }
    for (const { classes } of source.classes)
      for (const c of classes)
        if (
          c.utility === "transition-all" ||
          /^\[transition(-property)?:(all(?![a-z-])|[\d.]+m?s)/.test(c.utility)
        )
          yield { at: c.at, found: c.token };
  },
};

const reducing = (rule: CssRule) =>
  rule.atRules.some((a) => /prefers-reduced-motion:\s*reduce/.test(a)) ||
  // The app's own switch for it, on its root.
  rule.selectors.every((s) => /\[data-motion=["']?reduced/.test(s));

/**
 * The theme's name for about this long. A plain page opened outside the app has no such name, and a
 * declaration with an unknown one is dropped whole: the time it had stays beside it.
 */
function pace(ms: number, surface: Surface): string {
  if (surface === "product") return ms <= 170 ? "var(--duration-state)" : "var(--duration-enter)";
  const name = ms <= 160 ? "fast" : ms <= 260 ? "base" : "slow";
  return `var(--ui-dur-${name}${surface === "app-plain" ? `, ${ms}ms` : ""})`;
}

/** The time a transition or an animation takes, when it is written out: not a variable, nor the delay after one. */
function literalTime(part: string) {
  for (const word of splitTop(part, " ")) {
    // `var(--ease)` says how it moves, `var(--fade)` how long.
    if (/^(var|calc|env|min|max)\(/.test(word.text)) {
      if (/eas(e|ing)|curve|bezier|timing|spring/i.test(word.text)) continue;
      return undefined;
    }
    const [time] = /^[a-z-]+\(/.test(word.text) ? [] : lengthsIn(word.text);
    if (time !== undefined && /^m?s$/.test(time.unit)) return { ...time, at: word.at + time.at };
  }
  return undefined;
}

export const fixedDuration: Rule = {
  id: "fixed-duration",
  level: "problem",
  weight: 30,
  surfaces: ["product", "app-tsx", "app-plain"],
  says: "duration written out instead of taken from the theme",
  why: "The page moves at another pace than the app around it, and a theme that slows or stops motion cannot reach it.",
  how: "A time in a transition or a one-off animation, a duration-… class or a duration number in code; loops and times under a reduced-motion query are left alone.",
  instead: {
    product:
      "`duration-(--duration-state)` for a state, `duration-(--duration-enter)` for an entrance",
    "app-tsx": "`transition: opacity var(--ui-dur-fast) var(--ui-ease-out)`",
    "app-plain": "`transition: opacity var(--ui-dur-fast, 150ms)`",
  },
  bad: {
    surface: "app-tsx",
    path: "ui/style.css",
    text: ".row {\n  transition: background-color 180ms;\n}\n",
  },
  good: {
    surface: "app-tsx",
    path: "ui/style.css",
    text: ".row {\n  transition: background-color var(--ui-dur-fast, 180ms);\n}\n.busy {\n  animation: spin 1s linear infinite;\n}\n@media (prefers-reduced-motion: reduce) {\n  .busy {\n    animation: none;\n  }\n}\n",
  },
  *find(source, { surface }) {
    const product = surface === "product";
    for (const d of source.declarations) {
      if (
        !/^(transition|animation)(-duration)?$/.test(d.property) ||
        (d.rule !== null && reducing(d.rule))
      )
        continue;
      if (
        d.rule?.declarations.some(
          (x) => x.property === "animation-iteration-count" && x.value === "infinite",
        )
      )
        continue;
      for (const part of splitTop(d.value, ",")) {
        if (/\binfinite\b/.test(part.text)) continue;
        const time = literalTime(part.text);
        const ms = time === undefined ? 0 : time.number * (time.unit === "s" ? 1000 : 1);
        if (time === undefined || ms <= 20) continue;
        yield {
          at: d.valueAt + part.at + time.at,
          found: `${d.property}: ${time.text}`,
          write: pace(ms, surface),
        };
        break;
      }
    }
    for (const { classes } of source.classes)
      for (const c of classes) {
        const time = /^duration-(?:\[([\d.]+)(m?s)\]|(\d+))$/.exec(c.utility);
        if (time === null) continue;
        const ms = Number(time[1] ?? time[3]) * (time[2] === "s" ? 1000 : 1);
        if (ms > 20)
          yield {
            at: c.at,
            found: c.token,
            write: product
              ? `duration-(--duration-${ms <= 170 ? "state" : "enter"})`
              : pace(ms, surface),
          };
      }
    for (const part of source.code)
      for (const m of part.code.matchAll(/\.animate\(/g)) {
        const call = part.code.slice(m.index, closing(part.code, m.index + m[0].length - 1));
        const time = /\bduration\s*:\s*(\d+)|,\s*(\d+)\s*$/.exec(call);
        if (time !== null && Number(time[1] ?? time[2]) > 20)
          yield {
            at: part.base + m.index + time.index,
            found: `duration: ${time[1] ?? time[2]}`,
            write: `the time read from ${pace(Number(time[1] ?? time[2]), surface)}`,
          };
      }
  },
};

/** Everything jumps to its end: `animation: none` would leave what fades in from nothing unseen. */
const STILL =
  "`@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0s !important; scroll-behavior: auto !important; } }`; ask `matchMedia` before `animate()`";

/** The pages' rules for reduced motion, read once for each scan. */
const quieted = new WeakMap<ScanContext, readonly CssRule[]>();
const quieting = (context: ScanContext): readonly CssRule[] => {
  const known = quieted.get(context);
  if (known !== undefined) return known;
  const rules = context.sources.flatMap((source) => source.rules.filter(reducing));
  quieted.set(context, rules);
  return rules;
};

/** Whether a reduced-motion query stops this rule's animation, or the rule only runs without one. */
function stops({ rule, property }: Declaration, context: ScanContext): boolean {
  if (rule === null) return false;
  const kind = property.startsWith("animation") ? "animation" : property;
  if (reducing(rule) || rule.atRules.some((a) => /prefers-reduced-motion/.test(a))) return true;
  return quieting(context).some(
    (other) =>
      other.declarations.some((d) => d.property.startsWith(kind)) &&
      rule.selectors.every((mine) =>
        other.selectors.some(
          (s) =>
            s === mine ||
            (s.startsWith("*") &&
              (/::/.test(mine) ? s.endsWith(/::[\w-]+/.exec(mine)![0]) : s === "*")),
        ),
      ),
  );
}

/** Whether some script of the page asks for the preference. */
const asks = (sources: readonly Source[]) =>
  sources.some(
    (s) => s.code.length > 0 && /prefers-reduced-motion|[rR]educed?Motion|data-motion/.test(s.text),
  );

export const reducedMotion: Rule = {
  id: "reduced-motion",
  level: "problem",
  weight: 58,
  surfaces: ["product", "app-tsx", "app-plain", "standalone"],
  says: "motion that ignores “reduce motion”",
  why: "People turn motion off because it makes them ill; this keeps moving.",
  how: "A CSS animation no reduced-motion query stops, or element.animate() and smooth scrolling in a page whose scripts never ask. The kit's rules already stop the product's CSS animations, and /workbench-ui.css those of a plain page's elements, not of its ::before and ::after.",
  instead: {
    product:
      '`behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"`; time an animation from a token (`var(--duration-enter)`)',
    "app-tsx": STILL,
    "app-plain": STILL,
    standalone: STILL,
  },
  bad: {
    surface: "standalone",
    path: "style.css",
    text: ".hero {\n  animation: float 4s infinite;\n}\n@keyframes float {\n  50% {\n    transform: translateY(-1rem);\n  }\n}\n",
  },
  good: {
    surface: "standalone",
    path: "style.css",
    text: ".hero {\n  animation: float 4s infinite;\n}\n@media (prefers-reduced-motion: reduce) {\n  .hero {\n    animation: none;\n  }\n}\n",
  },
  *find(source, context) {
    const sheet = context.surface === "app-tsx" || context.surface === "standalone";
    // `* { animation: none !important }` in a plain page's base reaches no ::before, and no !important.
    const past = (d: Declaration) =>
      context.surface === "app-plain" &&
      (/!important/.test(d.value) ||
        (d.rule?.selectors.some((s) => /::?(before|after)\b|::/.test(s)) ?? false));
    for (const d of source.declarations) {
      if (d.rule === null) continue;
      const animates =
        /^animation(-name)?$/.test(d.property) &&
        !/^(none|inherit|initial|unset)\b/.test(d.value) &&
        !/\b0m?s\b/.test(d.value) &&
        !scrolled(d, context);
      const smooth = d.property === "scroll-behavior" && d.value === "smooth";
      if (
        (((sheet || past(d)) && animates) || (smooth && context.surface !== "product")) &&
        !stops(d, context)
      )
        yield { at: d.at, found: `${d.property}: ${d.value.slice(0, 40)}` };
    }
    if (asks(context.surface === "product" ? [source] : context.sources)) return;
    for (const part of source.code) {
      for (const m of part.code.matchAll(/\.animate\(\s*(?=[[{])/g))
        if (context.surface !== "product" || !tokenTimed(part.code, m.index))
          yield { at: part.base + m.index, found: ".animate()" };
      for (const m of part.code.matchAll(/\bbehavior\s*:\s*(["'])\s{6}\1/g)) {
        const end = part.base + m.index + m[0].length;
        if (stringsIn(part, { at: end - 8, end })[0]?.text === "smooth")
          yield { at: part.base + m.index, found: 'behavior: "smooth"' };
      }
    }
  },
};

/** Drawn by how far the reader has scrolled, and nothing in it moves: a fade at an edge. */
function scrolled({ rule, value }: Declaration, context: ScanContext): boolean {
  if (!rule!.declarations.some((d) => d.property === "animation-timeline" && d.value !== "auto"))
    return false;
  return !context.sources.some((source) =>
    source.rules.some(
      (r) =>
        r.atRules.some((a) => {
          const name = /^@(?:-webkit-)?keyframes\s+([\w-]+)/.exec(a)?.[1];
          return name !== undefined && value.includes(name);
        }) && r.declarations.some((d) => /^(transform|translate|scale|rotate)$/.test(d.property)),
    ),
  );
}

/** A time that comes from the page's tokens is zero when motion is off. */
function tokenTimed(code: string, at: number): boolean {
  const call = code.slice(at, closing(code, code.indexOf("(", at)));
  return !/\bduration\s*:\s*\d|,\s*\d+\s*$/.test(call);
}

export type { Declaration };
