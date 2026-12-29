import type { ComponentType } from "react"

/**
 * Blocks: whole screens composed from the kit (ui.shadcn.com's /blocks, LobeHub's dashboard and
 * PenguinHarness's own compositions). One file per block under src/blocks, which default-exports
 * the screen and exports `meta`. A block fills its viewport: it renders alone on /view/blocks/<name>
 * and is previewed on /blocks in an iframe of that route.
 */
export interface BlockMeta {
  /** One line, shown above the preview. */
  description: { en: string; zh: string }
  category: BlockCategory
  /** Shown first on /blocks. */
  featured?: boolean
  /** The preview's height in px (default 720). */
  height?: number
  /** Kit parts and PenguinHarness components this block stands in for, for the record. */
  replaces?: string
}

export const blockCategories = ["featured", "dashboard", "settings", "lists", "files", "chat", "auth", "landing"] as const
export type BlockCategory = Exclude<(typeof blockCategories)[number], "featured">

export const categoryTitles: Record<(typeof blockCategories)[number], { en: string; zh: string }> = {
  featured: { en: "Featured", zh: "精选" },
  dashboard: { en: "Dashboard", zh: "控制台" },
  settings: { en: "Settings", zh: "设置" },
  lists: { en: "Lists", zh: "列表" },
  files: { en: "Files", zh: "文件" },
  chat: { en: "Chat", zh: "对话" },
  auth: { en: "Auth", zh: "登录" },
  landing: { en: "Landing", zh: "落地页" },
}

const metas = import.meta.glob<BlockMeta>("../blocks/*.tsx", { eager: true, query: "?meta", import: "default" })
const modules = import.meta.glob<{ default: ComponentType }>("../blocks/*.tsx")
const sources = import.meta.glob<string>("../blocks/*.tsx", { query: "?raw", import: "default" })

const nameOf = (p: string) => p.replace(/^.*\//, "").replace(/\.tsx$/, "")

export const blocks = Object.entries(metas)
  .map(([p, meta]) => ({ name: nameOf(p), meta }))
  .sort((a, b) => Number(!!b.meta.featured) - Number(!!a.meta.featured) || a.name.localeCompare(b.name))

export async function loadBlock(name: string) {
  const loader = modules[`../blocks/${name}.tsx`]
  return loader ? (await loader()).default : null
}

export async function loadBlockSource(name: string) {
  const loader = sources[`../blocks/${name}.tsx`]
  return loader ? loader() : null
}
