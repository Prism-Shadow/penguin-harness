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
      en: "Canvas, cards and quiet fills. Tokens with the same value share a swatch.",
      zh: "画布、卡片和浅色填充。取值相同的 Token 共用一个色块。",
    },
    tokens: ["card", "background", "surface", "sidebar", "muted", "secondary", "accent", "sidebar-accent", "highlight"],
  },
  {
    id: "ink",
    title: { en: "Ink", zh: "文字" },
    note: { en: "Text and the one primary action.", zh: "文字和唯一的主操作。" },
    tokens: ["muted-foreground", "foreground", "primary"],
  },
  {
    id: "lines",
    title: { en: "Lines", zh: "线条" },
    note: { en: "Hairlines and the focus ring.", zh: "分隔线和焦点环。" },
    tokens: ["border", "input-fill", "input", "ring"],
  },
  {
    id: "brand",
    title: { en: "Brand", zh: "品牌色" },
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
    note: { en: "Series colors: one blue ramp, strong and pale steps alternating.", zh: "数据系列的颜色：一组蓝色色阶，深浅交替。" },
    tokens: ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"],
  },
  {
    id: "code",
    title: { en: "Code", zh: "代码" },
    note: { en: "The code block's surface and syntax colors, each at least 4.5:1 on the block.", zh: "代码块的底色和语法色，每种在底色上的对比度都不低于 4.5:1。" },
    tokens: ["code", "code-highlight", "code-foreground", "code-keyword", "code-string", "code-comment", "code-tag", "code-constant", "code-inserted", "code-deleted", "code-warning"],
  },
]

