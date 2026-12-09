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
      en: "Canvas, surfaces and quiet fills: shadcn/ui's neutral scale, chroma 0. Tokens with the same value share a swatch.",
      zh: "画布、表面和安静的填充：shadcn/ui 的中性色阶，彩度为 0。取值相同的变量共用一个色块。",
    },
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
    note: { en: "Hairlines and the focus ring. Fields use the same hairline as border.", zh: "发丝线与焦点环。输入框的边框与 border 相同。" },
    tokens: ["border", "input-fill", "input", "ring"],
  },
  {
    id: "brand",
    title: { en: "Emperor gold", zh: "帝企鹅金" },
    note: { en: "The logo, and at most one primary call to action per view. Never a rule, stripe or marker.", zh: "只用于标志，每屏最多再用于一个主操作。从不做线条、色条或标记。" },
    tokens: ["brand", "brand-ink"],
  },
  {
    id: "status",
    title: { en: "Status", zh: "状态" },
    note: { en: "On an icon, a dot or a word; never decoration.", zh: "用在图标、圆点或文字上，从不用于装饰。" },
    tokens: ["success", "info", "warning", "destructive"],
  },
  {
    id: "chart",
    title: { en: "Chart", zh: "图表" },
    note: { en: "Series colors: one glacier-blue ramp, strong and pale steps alternating.", zh: "数据系列的颜色：一组冰川蓝色阶，深浅交替。" },
    tokens: ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"],
  },
  {
    id: "code",
    title: { en: "Code", zh: "代码" },
    note: { en: "A code block's well and its syntax colors, each at least 4.5:1 on the well.", zh: "代码块的底色和语法颜色，每种在底色上都至少 4.5:1。" },
    tokens: ["code", "code-highlight", "code-foreground", "code-keyword", "code-string", "code-comment", "code-tag", "code-constant", "code-inserted", "code-deleted", "code-warning"],
  },
]

