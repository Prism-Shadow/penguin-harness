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
