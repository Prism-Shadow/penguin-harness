/**
 * The color families of /colors (src/pages/colors.tsx) and of its Markdown variant /colors.md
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
    title: { en: "Snow and ice", zh: "雪与冰" },
    note: { en: "Canvas, surfaces and quiet fills. Cool greys on hue 250–258; never a pure grey.", zh: "画布、表面和安静的填充。色相 250–258 的冷灰，从不使用纯灰。" },
    tokens: ["card", "background", "surface", "sidebar", "muted", "secondary", "accent", "sidebar-accent", "highlight"],
  },
  {
    id: "ink",
    title: { en: "Ink", zh: "墨" },
    note: { en: "Text and the one primary action.", zh: "文字和唯一的主操作。" },
    tokens: ["muted-foreground", "foreground", "primary"],
  },
  {
    id: "lines",
    title: { en: "Lines", zh: "线条" },
    note: { en: "Translucent, so they work on any surface.", zh: "半透明，放在任何表面上都成立。" },
    tokens: ["border", "input-fill", "input", "ring"],
  },
  {
    id: "brand",
    title: { en: "Emperor gold", zh: "帝企鹅金" },
    note: { en: "The one warm thing: the brand mark, the active marker and live state. Never a fill behind text.", zh: "唯一的暖色：品牌标记、选中标记和进行中状态。从不作为文字背后的填充。" },
    tokens: ["brand", "brand-ink"],
  },
  {
    id: "status",
    title: { en: "Status", zh: "状态" },
    note: { en: "On an icon, a small badge or a thin bar; never decoration.", zh: "用在图标、小徽章或细条上，从不用于装饰。" },
    tokens: ["success", "info", "warning", "destructive"],
  },
  {
    id: "chart",
    title: { en: "Chart", zh: "图表" },
    note: { en: "Series colors, cool and off the brand and status hues.", zh: "数据系列的颜色，偏冷，避开品牌色和状态色。" },
    tokens: ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"],
  },
  {
    id: "code",
    title: { en: "Code", zh: "代码" },
    note: { en: "A code block's well and its syntax colors, each at least 4.5:1 on the well.", zh: "代码块的底色和语法颜色，每种在底色上都至少 4.5:1。" },
    tokens: ["code", "code-highlight", "code-foreground", "code-keyword", "code-string", "code-comment", "code-tag", "code-constant", "code-inserted", "code-deleted", "code-warning"],
  },
]

