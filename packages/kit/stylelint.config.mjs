import stylelint from "stylelint";

// Palette definitions belong in tokens.css. Check recipes, including their Tailwind @apply values.
const raw = String.raw`(?:#[\da-fA-F]{3,8}\b|(?:rgb|hsl|hwb|lab|lch|oklab|oklch)a?\((?!from(?:_|\s)var\())`;
const palette = String.raw`(?:bg|text|border|ring|fill|stroke|shadow|from|via|to)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+)\b`;

// A browser files a rule under what its last part names: `.a:hover, .b:hover` under two classes. A last
// part that is only a list, `:is(.a, .b):hover`, names nothing, and the rule is tried on every element at
// every change. Nesting and @apply write such lists by themselves when the rule around them has several
// selectors, and Tailwind's `*:` and `**:` always do. The themes' `:is(:root, [data-theme-scope])` stays.
const split = (text, at) => {
  const parts = [""];
  let depth = 0;
  for (const c of text) {
    if ("([".includes(c)) depth++;
    if (")]".includes(c)) depth--;
    if (!depth && at.test(c)) parts.push("");
    else parts[parts.length - 1] += c;
  }
  return parts.filter((part) => part.trim());
};
const nested = String.raw`\((?:[^()]|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))*\)`;
const simple = new RegExp(String.raw`^[\w*&-]+|[.#](?:\\.|[\w-])+|\[[^\]]*\]|::?[\w-]+(?:${nested})?`, "g");
const listsNothing = (selector) => {
  const last = split(selector.trim(), /[\s>+~]/).at(-1)?.match(simple) ?? [];
  const list = last.find((part) => /^:(?:is|where)\(/.test(part) && split(part.slice(part.indexOf("(") + 1, -1), /,/).length > 1);
  return !!list && !list.includes(":root") && last.every((part) => part.startsWith(":"));
};
const inList = ({ parent }) =>
  parent?.type === "atrule" ? inList(parent) : parent?.type === "rule" && parent.selectors.length > 1;
// These keep a name of their own: an attribute, or a width of the window or the box.
const named = /^(?:not-)?(?:aria-|data-|focus-visible$|sm$|md$|lg$|xl$|2xl$|max-|min-|@|print$|motion-|forced-|\[&\[)/;

export default {
  rules: {
    "color-no-hex": true,
    "declaration-property-value-disallowed-list": { "/.*/": [`/${raw}/`] },
    "at-rule-disallowed-list": ["import"],
    "penguin/semantic-apply": true,
    "penguin/named-subject": true,
  },
  // Where the palette is defined, and the app's own sheets: only what a browser files a rule under.
  overrides: [
    {
      files: ["src/styles/{tokens,base}.css", "src/themes/**/*.css", "../web/src/*.css"],
      rules: {
        "color-no-hex": null,
        "declaration-property-value-disallowed-list": null,
        "at-rule-disallowed-list": null,
        "penguin/semantic-apply": null,
      },
    },
  ],
  plugins: [
    stylelint.createPlugin("penguin/semantic-apply", () => {
      const pattern = new RegExp(`${raw}|${palette}`);
      return (root, result) => {
        root.walkAtRules("apply", (rule) => {
          const match = rule.params.match(pattern);
          if (match)
            result.warn(`Use a semantic token for ${match[0]}`, {
              node: rule,
              word: match[0],
              rule: "penguin/semantic-apply",
              severity: "error",
            });
        });
      };
    }),
    stylelint.createPlugin("penguin/named-subject", () => (root, result) => {
      const warn = (node, text) => result.warn(text, { node, rule: "penguin/named-subject", severity: "error" });
      root.walkRules((rule) => {
        for (const selector of rule.selectors)
          if (listsNothing(selector)) warn(rule, `Write each selector of "${selector.trim()}" in full: .a:hover, .b:hover`);
          else if (inList(rule) && /&:(?!:?focus-visible)[^\s>+~]*$/.test(selector))
            warn(rule, `Write "${selector}" for each selector around it: .a:hover, .b:hover`);
      });
      root.walkAtRules("apply", (rule) => {
        for (const word of split(rule.params, /\s/)) {
          const variants = split(word, /:/).slice(0, -1);
          if (variants.some((variant) => /^\*+$/.test(variant))) warn(rule, `Write [&>*]: or [&_*]: in "${word}"`);
          else if (inList(rule) && !variants.every((variant) => named.test(variant)))
            warn(rule, `Write a rule of its own for "${word}": .a:hover, .b:hover`);
        }
      });
    }),
  ],
};
