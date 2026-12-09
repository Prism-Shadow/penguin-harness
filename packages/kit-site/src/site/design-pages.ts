/**
 * The Design section (/design): the design language agents follow, written for people. Each page is
 * hand-written MDX at src/content/design/<slug>.mdx (and .zh.mdx), short, with live examples
 * (DESIGN.md §Voice R13). `sections` names the packages/kit/DESIGN.md `##` sections the page covers:
 * its `.md` variant and "Copy for agents" carry them in full, the text agents read, and the Chinese
 * `.md` their DESIGN.zh.md translation.
 *
 * Data only, no imports: scripts/lib/agent-docs.mjs reads this file by transpiling it.
 */
export type DesignPage = {
  slug: string
  title: { en: string; zh: string }
  description: { en: string; zh: string }
  /** The DESIGN.md `##` headings the page covers, in order. `(intro)` is the text before the first. */
  sections?: string[]
  /** A React page (src/pages/design-page.tsx picks it by slug), laid out wide with no TOC. */
  custom?: true
}

export const designGroups: { id: string; title: { en: string; zh: string }; slugs: string[] }[] = [
  { id: "design", title: { en: "Design", zh: "设计" }, slugs: ["index", "principles"] },
  { id: "foundations", title: { en: "Foundations", zh: "基础" }, slugs: ["color", "typography", "shape", "density", "long-content", "focus", "motion", "iconography", "tokens"] },
  { id: "content", title: { en: "Content", zh: "内容" }, slugs: ["writing", "terminology"] },
]

const page = (slug: string, en: string, zh: string, den: string, dzh: string, sections?: string[]): DesignPage => ({
  slug,
  title: { en, zh },
  description: { en: den, zh: dzh },
  ...(sections ? { sections } : {}),
})

export const designPages: DesignPage[] = [
  page("index", "Overview", "概览", "How PenguinHarness looks, reads and moves, for people and for agents.", "PenguinHarness 的外观、文字和动效，写给人，也写给 Agent。"),
  page("principles", "Principles", "原则", "Quiet until someone is needed. Five principles behind every screen.", "平时安静，需要人时才醒目。每个界面背后的五条原则。", ["(intro)", "Brief", "Principles", "Things that are wrong here"]),
  page("color", "Color", "颜色", "Neutral surfaces. Color is for status and the logo.", "中性色的表面，颜色只给状态和标志。", ["Color"]),
  page("typography", "Typography", "排版", "Geist and Geist Mono, 13–14px in product UI.", "Geist 与 Geist Mono，产品界面用 13–14px。", ["Typography"]),
  page("shape", "Shape and elevation", "形状与层级", "Radius and shadow show how deep a surface sits.", "圆角和阴影表示表面所处的深度。", ["Shape", "Elevation"]),
  page("density", "Density and spacing", "密度与间距", "32px controls on a 4px grid.", "32px 的控件，4px 的网格。", ["Density and spacing"]),
  page("long-content", "Long content", "长内容", "Long names, paths and numbers never widen the page.", "长名称、路径和数字绝不撑宽页面。", ["Long content"]),
  page("focus", "Focus and state", "焦点与状态", "Keyboard focus is always visible, and looks the same everywhere.", "键盘焦点始终可见，处处一致。", ["Focus and state"]),
  page("motion", "Motion", "动效", "Quick and quiet. What moves runs on a spring.", "快而安静。会移动的东西都用弹簧。", ["Motion"]),
  page("iconography", "Iconography", "图标", "Lucide, 16px in controls, always with a name.", "Lucide 图标，控件中 16px，始终有名称。", ["Iconography"]),
  { ...page("tokens", "Tokens", "设计 Token", "Every color, radius, shadow and timing token, live in the current mode.", "当前明暗模式下的全部颜色、圆角、阴影和时长 Token。"), custom: true },
  page("writing", "Writing", "文案", "Plain words. Every line earns its place.", "用朴素的词。每一行都要有用。", ["Voice"]),
  page("terminology", "Terminology", "术语", "One word for one thing, in English and Chinese.", "一个概念一个词，中英文都是。"),
]

/** The URL of a design page. */
export const designRoute = (slug: string) => (slug === "index" ? "/design" : `/design/${slug}`)

/** The pages in sidebar order (prev / next walk this). */
export const designSequence = (): DesignPage[] =>
  designGroups.flatMap((g) => g.slugs.map((s) => designPages.find((p) => p.slug === s)!).filter(Boolean))
