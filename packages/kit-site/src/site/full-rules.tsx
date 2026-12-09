import { useParams } from "react-router"
import { FileTextIcon } from "lucide-react"

import { designPages } from "./design-pages"
import { usePrefs } from "./prefs"
import { hasZhDesignPage } from "./registry"

/** What the footer line calls a page's `.md`: the rules with their reasons, or the page's whole data. */
const label: Record<string, { en: string; zh: string }> = {
  index: { en: "Every page, as Markdown: ", zh: "全部页面的 Markdown：" },
  terminology: { en: "The full list: ", zh: "完整列表：" },
  tokens: { en: "Every token: ", zh: "每个 Token（英文）：" },
}

/**
 * The last line of a Design page: its `.md`. A page that covers DESIGN.md sections links the
 * sections in full, with the reasons, the text agents read (in Chinese, their DESIGN.zh.md
 * translation); the page shows the few rules people need (DESIGN.md §Voice R13). The overview,
 * Terminology and Tokens link their own Markdown. A page with no Chinese Markdown links the English.
 */
export function FullRules() {
  const { slug = "index" } = useParams()
  const { lang } = usePrefs()
  const page = designPages.find((p) => p.slug === slug)
  if (!page || (!page.sections && !label[slug])) return null
  const zh = lang === "zh" && (!!page.sections || hasZhDesignPage(slug))
  const base = slug === "index" ? "design" : `design/${slug}`
  const href = `${import.meta.env.BASE_URL}${base}${zh ? ".zh" : ""}.md`
  const file = `${slug === "index" ? "design" : slug}${zh ? ".zh" : ""}.md`
  const lead = page.sections ? { en: "Every rule, with the reasons: ", zh: "全部规则和理由：" } : label[slug]
  return (
    <p className="kit-full-rules text-muted-foreground mt-10 flex items-center gap-2 border-t pt-4 text-sm">
      <FileTextIcon aria-hidden className="size-4 shrink-0" />
      <span>
        {lead[lang]}
        <a href={href} className="text-foreground font-medium underline underline-offset-4">
          {file}
        </a>
      </span>
    </p>
  )
}
