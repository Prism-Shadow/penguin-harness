/**
 * The color families of the palette on /design/color (src/pages/colors.tsx) and of its Markdown (/design/color.md, /colors.md)
 * (scripts/lib/agent-docs.mjs). Data only, so the build script can read it.
 */
export type L = { en: string; zh: string }

/**
 * The kit's palette, laid out like ui.shadcn.com/colors: one row per family, each swatch a token,
 * light to dark. The kit has no numbered scales (components use semantic tokens only, DESIGN.md
 * §Color), so the rows are the tokens themselves, read live from the page in the current mode.
 */
export const families: { id: string; title: L; note?: L; tokens: string[] }[] = [
  {
    id: "ice",
    title: { en: "Neutrals", zh: "中性色" },
    note: {
      en: "Tokens with the same value share a swatch.",
      zh: "取值相同的 Token 共用一个色块。",
    },
    tokens: ["card", "background", "surface", "chrome", "sidebar", "muted", "secondary", "accent", "accent-pressed", "sidebar-accent", "highlight"],
  },
  {
    id: "ink",
    title: { en: "Ink", zh: "文字" },
    tokens: ["muted-foreground", "foreground", "primary"],
  },
  {
    id: "lines",
    title: { en: "Lines", zh: "线条" },
    tokens: ["border", "input-fill", "input", "edge", "edge-soft", "ring"],
  },
  {
    id: "brand",
    title: { en: "Brand", zh: "品牌色" },
    note: { en: "The logo, and at most one call to action per view.", zh: "只用于标志，每个视图最多再用在一个主按钮上。" },
    tokens: ["brand", "brand-ink"],
  },
  {
    id: "status",
    title: { en: "Status", zh: "状态" },
    tokens: ["success", "info", "warning", "destructive"],
  },
  {
    id: "chart",
    title: { en: "Chart", zh: "图表" },
    note: { en: "Never the brand gold, success, warning or destructive.", zh: "不用品牌金，也不用成功、警告、危险色。" },
    tokens: ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"],
  },
  {
    id: "kind",
    title: { en: "Kinds", zh: "种类" },
    note: { en: "One hue per kind, in this order. The ramp above says how much; these say which.", zh: "每个种类一种色相，按此顺序使用。上面的色阶表示多少，这组颜色表示哪一种。" },
    tokens: ["kind-1", "kind-2", "kind-3", "kind-4", "kind-5", "kind-6", "kind-7"],
  },
  {
    id: "code",
    title: { en: "Code", zh: "代码" },
    note: { en: "The code block’s surface and syntax colors, each at least 4.5:1 on the block.", zh: "代码块的底色和语法色，每种在底色上的对比度都不低于 4.5:1。" },
    tokens: ["code", "code-highlight", "code-foreground", "code-keyword", "code-string", "code-comment", "code-tag", "code-constant", "code-inserted", "code-deleted", "code-warning"],
  },
]

