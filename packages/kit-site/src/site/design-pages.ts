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

/** The sidebar groups. The first has no label: Overview and Principles head the section. */
export const designGroups: { id: string; title?: { en: string; zh: string }; slugs: string[] }[] = [
  { id: "design", slugs: ["index", "principles"] },
  { id: "foundations", title: { en: "Foundations", zh: "基础" }, slugs: ["color", "typography", "shape", "density", "long-content", "focus", "menus", "motion", "iconography", "app-icons", "tokens"] },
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
  page("principles", "Principles", "原则", "One job: show what each agent is doing, and let the person step in fast.", "只有一件事：让人看清每个 Agent 在做什么，并能随时介入。", ["(intro)", "Brief", "Principles", "Things that are wrong here"]),
  page("color", "Color", "颜色", "Neutral surfaces. Color is for status, for kinds of things, for brand marks and for the sidebar’s destinations.", "中性色的表面。颜色用在状态、东西的种类、品牌标志和侧边栏入口上。", ["Color"]),
  page("typography", "Typography", "排版", "One face for text and one for code, 13–14px in product UI.", "文字一种字体，代码一种字体，产品界面用 13–14px。", ["Typography"]),
  page("shape", "Shape and elevation", "形状与层级", "Radius and shadow show how deep a surface sits.", "圆角和阴影表示表面所处的深度。", ["Shape", "Elevation"]),
  page("density", "Density and spacing", "密度与间距", "32px controls on a 4px grid.", "32px 的控件，4px 的网格。", ["Density and spacing", "Theme packs"]),
  page("long-content", "Long content", "长内容", "Long names, paths and numbers never widen the page.", "长名称、路径和数字绝不撑宽页面。", ["Long content"]),
  page("focus", "Focus and state", "焦点与状态", "Keyboard focus is always visible.", "键盘焦点始终可见。", ["Focus and state"]),
  page("menus", "Menus", "菜单", "One menu per thing: words, groups and a key for every action.", "每个对象一份菜单：文字、分组，每个操作一个键。", ["Menus"]),
  page("motion", "Motion", "动效", "Quick and quiet. What moves runs on a spring.", "快而安静。会移动的东西都用弹簧。", ["Motion"]),
  page("iconography", "Iconography", "图标", "Lucide for components, Kubai for PenguinHarness’s sidebar, Simple Icons for brand marks.", "组件用 Lucide，PenguinHarness 的侧边栏用 Kubai，品牌标志用 Simple Icons。", ["Iconography"]),
  page("app-icons", "App icons", "应用图标", "Our apps wear their own full-color drawings; any other app names a Lucide icon in its manifest.", "我们的应用用自己的全彩图形；其他应用在清单里声明一个 Lucide 图标。"),
  { ...page("tokens", "Tokens", "设计 Token", "Copy the class for each type style, radius and shadow.", "每种字号、圆角和阴影的类名，点击即可复制。"), custom: true },
  page("writing", "Writing", "文案", "Plain words. Every line earns its place.", "用朴素的词。每一行都要有用。", ["Voice"]),
  page("terminology", "Terminology", "术语", "One word for one thing, in English and Chinese.", "一个概念一个词，中英文都是。"),
]

/** The URL of a design page. */
export const designRoute = (slug: string) => (slug === "index" ? "/design" : `/design/${slug}`)

/** The pages in sidebar order (prev / next walk this). */
export const designSequence = (): DesignPage[] =>
  designGroups.flatMap((g) => g.slugs.map((s) => designPages.find((p) => p.slug === s)!).filter(Boolean))
