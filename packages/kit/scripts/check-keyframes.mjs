/**
 * Every animation a stylesheet names must have its @keyframes in it. A keyframes rule nested in a
 * layer block (or any other block) does not survive the kit's build, and an `animation` that
 * names a missing keyframes runs nothing — silently: the element keeps its resting style. The
 * build fails on such a name (build-css.mjs) and a unit test holds the parser.
 */

/** Words an `animation` value may hold that are not a keyframes name. */
const KEYWORDS = new Set([
  "none", "infinite", "normal", "reverse", "alternate", "alternate-reverse", "forwards",
  "backwards", "both", "running", "paused", "linear", "ease", "ease-in", "ease-out",
  "ease-in-out", "step-start", "step-end", "initial", "inherit", "unset", "revert",
  "revert-layer", "auto",
]);

/** The value's top-level space-separated tokens of each comma-separated layer. */
function layers(value) {
  const out = [[]];
  let depth = 0;
  let token = "";
  const push = () => {
    if (token) out[out.length - 1].push(token);
    token = "";
  };
  for (const ch of value) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (depth === 0 && ch === ",") {
      push();
      out.push([]);
    } else if (depth === 0 && /\s/.test(ch)) push();
    else token += ch;
  }
  push();
  return out;
}

/** The keyframes names `css` uses in `animation` / `animation-name` but does not define. */
export function missingKeyframes(css) {
  const defined = new Set(
    [...css.matchAll(/@(?:-webkit-)?keyframes\s+([\w-]+)/g)].map((m) => m[1]),
  );
  const missing = new Set();
  for (const m of css.matchAll(/(?:^|[;{\s])animation(-name)?\s*:\s*([^;}]+)/g)) {
    const nameOnly = m[1] !== undefined;
    for (const layer of layers(m[2].replace(/!important/g, "").trim())) {
      for (const token of layer) {
        if (token.includes("(") || token.startsWith("--")) continue;
        if (!/^-?[a-zA-Z_][\w-]*$/.test(token) || KEYWORDS.has(token)) continue;
        if (!nameOnly && /^(?:cubic|steps|jump)/.test(token)) continue;
        if (!defined.has(token)) missing.add(token);
      }
    }
  }
  return [...missing];
}

/** What the graphics process moves by itself. Anything else is a style and a paint per frame. */
const FREE = new Set([
  "transform", "translate", "rotate", "scale", "opacity", "animation-timing-function",
]);

/** Each keyframes rule of `css` with the properties it changes, on top of those of `rules`. */
export function keyframesOf(css, rules = new Map()) {
  for (const m of css.matchAll(/@(?:-webkit-)?keyframes\s+([\w-]+)\s*\{/g)) {
    let depth = 1;
    let end = m.index + m[0].length;
    const start = end;
    for (; depth > 0 && end < css.length; end++) depth += { "{": 1, "}": -1 }[css[end]] ?? 0;
    const properties = [...css.slice(start, end).matchAll(/[{;]\s*([\w-]+)\s*:/g)].map((p) => p[1]);
    rules.set(m[1], new Set([...(rules.get(m[1]) ?? []), ...properties]));
  }
  return rules;
}

/** What the elements a selector list ends on go by: their classes, ids, attributes and tags. */
const subjects = (selectors) =>
  selectors.split(",").flatMap((one) => one.trim().split(/[\s>+~]+/).pop().match(/[.#]?[\w-]+|\[[^\]]*\]/g) ?? []);

/**
 * The endless animations of `css` that change more than a transform or the opacity, each as
 * `name: property, …`. An endless animation runs for as long as its element is on screen: one that
 * paints keeps a processor core busy for a page nobody touches. The names are those of an
 * `animation` (or a variable) that says `infinite`; where the count is set on its own, every name
 * set on its own in the same sheet counts, also through a variable, and the `animation` of a rule
 * for the same element. `shared` holds the keyframes of the other sheets, for a name this one does
 * not define.
 */
export function endlessPaints(css, shared = new Map()) {
  const sheet = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = new Map([...shared, ...keyframesOf(sheet)]);
  const endless = new Set();
  const add = (value) => {
    for (const token of value.match(/[\w-]+/g) ?? []) if (rules.has(token)) endless.add(token);
  };
  const counted = /animation-iteration-count\s*:[^;}]*\binfinite\b/.test(sheet);
  for (const m of sheet.matchAll(/([\w-]+)\s*:\s*([^;{}]+)/g)) {
    const [, property, value] = m;
    if (property === "animation" || property.startsWith("--"))
      for (const layer of layers(value)) if (layer.includes("infinite")) add(layer.join(" "));
    if (counted && (property === "animation-name" || (property.startsWith("--") && rules.has(value.trim()))))
      add(value);
  }
  const rulesOf = [...sheet.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map((m) => [subjects(m[1]), m[2]]);
  for (const [on, body] of counted ? rulesOf : [])
    if (/animation-iteration-count\s*:[^;}]*\binfinite\b/.test(body))
      for (const [also, other] of rulesOf)
        if (on.some((part) => also.includes(part)))
          for (const m of other.matchAll(/(?:^|[;\s])animation\s*:\s*([^;]+)/g)) add(m[1]);
  return [...endless].flatMap((name) => {
    const paints = [...rules.get(name)].filter((p) => !FREE.has(p));
    return paints.length > 0 ? [`${name}: ${paints.join(", ")}`] : [];
  });
}

const ENDLESS = String.raw`(?:Infinity|Number\.POSITIVE_INFINITY)\b`;
/** What an `.animate()` call names beside the properties it changes. */
const TIMING = new Set([
  "duration", "delay", "endDelay", "easing", "iterations", "iterationStart", "direction", "fill",
  "composite", "iterationComposite", "offset", "pseudoElement", "id", "timeline",
]);

/** The text of a call from its opening parenthesis at `start` to the matching one. */
function callAt(src, start) {
  let depth = 0;
  for (let end = start; end < src.length; end++) {
    depth += { "(": 1, ")": -1 }[src[end]] ?? 0;
    if (depth === 0) return src.slice(start, end + 1);
  }
  return src.slice(start);
}

/**
 * The endless animations a component starts that change more than a transform or the opacity: in a
 * class (`animate-[…]`), a style, `element.animate()`, and those that always run on the page's own
 * thread, a `motion` transition that repeats and an SVG `<animate>`.
 */
export function endlessInScript(src, shared) {
  const found = [];
  const values = [
    ...[...src.matchAll(/\banimate-\[([^\]\s]+)\]/g)].map((m) => m[1].replaceAll("_", " ")),
    ...[...src.matchAll(/\banimation\s*:\s*(["'`])(.*?)\1/g)].map((m) => m[2]),
  ];
  for (const value of values) found.push(...endlessPaints(`a{animation:${value}}`, shared));
  let rest = src;
  for (const m of src.matchAll(/\.animate(?=\()/g)) {
    const call = callAt(src, m.index + m[0].length);
    if (!new RegExp(ENDLESS).test(call)) continue;
    rest = rest.replace(call, "");
    const changes = [...call.matchAll(/([\w-]+)["']?\s*:/g)].map((p) => p[1]).filter((p) => !TIMING.has(p));
    const paints = changes.filter((p) => !FREE.has(p));
    if (paints.length > 0) found.push(`animate(): ${paints.join(", ")}`);
    else if (changes.length === 0) found.push("animate(): keyframes written elsewhere");
  }
  for (const [name, form] of [
    ["iterations", String.raw`\biterations\s*:\s*${ENDLESS}`],
    ["a transition that repeats", String.raw`\brepeat\s*:\s*${ENDLESS}`],
    ["an SVG animation", String.raw`\brepeatCount\s*[=:]\s*\{?\s*["']indefinite`],
  ])
    if (new RegExp(form).test(rest)) found.push(name);
  return found;
}
