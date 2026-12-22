/** Which stylesheet rules paint the whole page. */
import type { CssRule } from "../read/css.js";

/** The page itself, or the one box it is drawn in. */
const ROOT = /^(html|body|:root|#root|#app|\.app)$/;
const SHELL =
  /^[.#](app|shell|page|layout|root|wrap(per)?|main|screen)(-(shell|root|wrap(per)?))?$/;

const says = (rule: CssRule, property: RegExp, value: RegExp) =>
  rule.declarations.some((d) => property.test(d.property) && value.test(d.value));

/** The selector by which a rule covers the whole page, or null. */
export function wholePage(rule: CssRule): string | null {
  if (rule.atRules.some((a) => /^@media print\b/.test(a))) return null;
  const over = says(rule, /^position$/, /fixed|absolute/);
  const height = /^(min-)?(height|block-size)$/;
  const tall = says(rule, height, /^100[ds]?vh$/);
  const full = says(rule, height, /^100%$/);
  for (const selector of rule.selectors) {
    const bare = selector.replace(/(\[[^\]]*\]|\.(dark|light)|:not\([^)]*\))+$/, "");
    if (ROOT.test(bare) || /^(:root|html)\S*\s+body$/.test(selector)) return selector;
    // `body::before { position: fixed; inset: 0 }`: a sheet over the page, under its content.
    if (/^(html|body)::?(before|after)$/.test(bare) && over) return selector;
    if (over) continue;
    if (full && SHELL.test(bare)) return selector;
    if (tall && !rule.selectors.some((s) => /side|nav|rail|drawer|modal|dialog/i.test(s)))
      return selector;
  }
  return null;
}
