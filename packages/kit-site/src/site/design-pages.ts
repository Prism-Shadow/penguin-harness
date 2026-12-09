/**
 * The Design section (/design): the pages people read for the rules agents follow. Most pages are
 * generated from packages/kit/DESIGN.md by scripts/gen-design.mjs, one page per group of `##`
 * sections named in `sections`; the English page renders DESIGN.md and the Chinese one DESIGN.zh.md.
 * A page with no `sections` is written by hand (`mdx`) or is a React page (`custom`).
 *
 * Data only, no imports: scripts/gen-design.mjs and scripts/lib/agent-docs.mjs read this file by
 * transpiling it.
 */
export type DesignPage = {
  slug: string
  title: { en: string; zh: string }
  description: { en: string; zh: string }
  /** The DESIGN.md `##` headings this page renders, in order. `(intro)` is the text before the first. */
  sections?: string[]
  /** Hand-written MDX at src/content/design/<slug>.mdx (and .zh.mdx). */
  mdx?: true
  /** A React page (src/pages/design-page.tsx picks it by slug), laid out wide with no TOC. */
  custom?: true
}

export const designGroups: { id: string; title: { en: string; zh: string }; slugs: string[] }[] = [
  { id: "design", title: { en: "Design", zh: "设计" }, slugs: ["index", "principles"] },
  { id: "foundations", title: { en: "Foundations", zh: "基础" }, slugs: ["color", "typography", "shape", "density", "long-content", "focus", "motion", "iconography", "tokens"] },
  { id: "content", title: { en: "Content", zh: "内容" }, slugs: ["writing", "terminology"] },
]

export const designPages: DesignPage[] = [
  {
    slug: "index",
    title: { en: "Overview", zh: "概览" },
    description: {
      en: "The design language of PenguinHarness: the rules agents follow when they build with the kit, with live examples.",
      zh: "PenguinHarness 的设计语言：Agent 用组件库构建界面时遵循的规则，附实时示例。",
    },
    mdx: true,
  },
  {
    slug: "principles",
    title: { en: "Principles", zh: "原则" },
    description: {
      en: "What the interface is for, the six principles behind every rule, and the things that are wrong here.",
      zh: "界面为何而做、每条规则背后的六条原则，以及在这里算错的做法。",
    },
    sections: ["(intro)", "Brief", "Principles", "Things that are wrong here"],
  },
  {
    slug: "color",
    title: { en: "Color", zh: "颜色" },
    description: {
      en: "A neutral palette with color kept for status and the brand mark, and every color token in light and dark.",
      zh: "中性色板，颜色只留给状态和品牌标志；以及每个颜色 Token 在亮色与暗色下的取值。",
    },
    sections: ["Color"],
  },
  {
    slug: "typography",
    title: { en: "Typography", zh: "排版" },
    description: {
      en: "Geist and Geist Mono, the type roles and sizes, and how Chinese text is set.",
      zh: "Geist 与 Geist Mono、各文字角色的字号，以及中文的排法。",
    },
    sections: ["Typography"],
  },
  {
    slug: "shape",
    title: { en: "Shape and elevation", zh: "形状与层级" },
    description: {
      en: "The radius scale by surface, and the shadow and ring levels that show how deep a surface sits.",
      zh: "各类表面的圆角，以及表明表面所处深度的阴影与描边层级。",
    },
    sections: ["Shape", "Elevation"],
  },
  {
    slug: "density",
    title: { en: "Density and spacing", zh: "密度与间距" },
    description: {
      en: "The 4px grid, control heights and row heights.",
      zh: "4px 网格、控件高度与行高。",
    },
    sections: ["Density and spacing"],
  },
  {
    slug: "long-content",
    title: { en: "Long content", zh: "长内容" },
    description: {
      en: "How every part holds Chinese, long paths, one-letter names and huge numbers without widening the page.",
      zh: "每个部件如何容纳中文、长路径、单字母名字和超大数字，而不撑宽页面。",
    },
    sections: ["Long content"],
  },
  {
    slug: "focus",
    title: { en: "Focus and state", zh: "焦点与状态" },
    description: {
      en: "The focus ring and the text-field focus, hover, pressed, selected, invalid and disabled.",
      zh: "焦点环与文本框焦点，以及悬停、按下、选中、无效和禁用状态。",
    },
    sections: ["Focus and state"],
  },
  {
    slug: "motion",
    title: { en: "Motion", zh: "动效" },
    description: {
      en: "Springs for what travels, the curve for what answers a click, and where the kit uses motion.",
      zh: "会移动的东西走弹簧，响应点击的东西走缓动曲线，以及组件库在哪里用 motion。",
    },
    sections: ["Motion"],
  },
  {
    slug: "iconography",
    title: { en: "Iconography", zh: "图标" },
    description: {
      en: "Lucide sizes and strokes, and when an icon needs a label.",
      zh: "Lucide 图标的尺寸与描边，以及图标何时需要文字标签。",
    },
    sections: ["Iconography"],
  },
  {
    slug: "tokens",
    title: { en: "Tokens", zh: "设计 Token" },
    description: {
      en: "Every color, type, radius and elevation token, live in the current mode.",
      zh: "每个颜色、字体、圆角和层级 Token，按当前明暗模式实时显示。",
    },
    custom: true,
  },
  {
    slug: "writing",
    title: { en: "Writing", zh: "文案" },
    description: {
      en: "How the interface speaks: verbs, names that hold through a flow, errors, and Chinese punctuation.",
      zh: "界面怎么说话：动词、贯穿流程的名称、错误信息和中文标点。",
    },
    sections: ["Voice"],
  },
  {
    slug: "terminology",
    title: { en: "Terminology", zh: "术语" },
    description: {
      en: "The English and Chinese term for every product concept, with the variants that are wrong.",
      zh: "每个产品概念的英文与中文用词，以及不该用的写法。",
    },
    mdx: true,
  },
]

/** The URL of a design page. */
export const designRoute = (slug: string) => (slug === "index" ? "/design" : `/design/${slug}`)

/** The pages in sidebar order (prev / next walk this). */
export const designSequence = (): DesignPage[] =>
  designGroups.flatMap((g) => g.slugs.map((s) => designPages.find((p) => p.slug === s)!).filter(Boolean))
