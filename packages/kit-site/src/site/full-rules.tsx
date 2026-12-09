import { useParams } from "react-router"
import { FileTextIcon } from "lucide-react"

import { designPages } from "./design-pages"
import { usePrefs } from "./prefs"

/**
 * The last line of a Design page: where every rule of its area is, with the reasons. The page shows
 * the few rules people need (DESIGN.md §Voice R13); the `.md` holds the DESIGN.md section in full,
 * the text agents read (in Chinese, its DESIGN.zh.md translation).
 */
export function FullRules() {
  const { slug = "index" } = useParams()
  const { lang } = usePrefs()
  const page = designPages.find((p) => p.slug === slug)
  if (!page?.sections) return null
  const href = `${import.meta.env.BASE_URL}design/${slug}${lang === "zh" ? ".zh" : ""}.md`
  const file = `${slug}${lang === "zh" ? ".zh" : ""}.md`
  return (
    <p className="kit-full-rules text-muted-foreground mt-10 flex items-center gap-2 border-t pt-4 text-sm">
      <FileTextIcon aria-hidden className="size-4 shrink-0" />
      <span>
        {lang === "zh" ? "全部规则和理由：" : "Every rule, with the reasons: "}
        <a href={href} className="text-foreground font-medium underline underline-offset-4">
          {file}
        </a>
      </span>
    </p>
  )
}
