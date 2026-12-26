import stylelint from "stylelint";

// Palette definitions belong in tokens.css. Check recipes, including their Tailwind @apply values.
const raw = String.raw`(?:#[\da-fA-F]{3,8}\b|(?:rgb|hsl|hwb|lab|lch|oklab|oklch)a?\((?!from(?:_|\s)var\())`;
const palette = String.raw`(?:bg|text|border|ring|fill|stroke|shadow|from|via|to)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+)\b`;
export default {
  rules: {
    "color-no-hex": true,
    "declaration-property-value-disallowed-list": { "/.*/": [`/${raw}/`] },
    "at-rule-disallowed-list": ["import"],
    "penguin/semantic-apply": true,
  },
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
  ],
};
