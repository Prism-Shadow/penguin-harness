import { usePrefs } from "./prefs"
import { KIT_SOURCE } from "./repository"
import { strings } from "./strings"

/** The last line of every page: who makes the kit, and where its source is. */
export function SiteFooter() {
  const { lang } = usePrefs()
  const t = strings[lang]
  return (
    <footer className="text-muted-foreground mt-auto flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-(--site-page-px) pt-12 pb-6 text-sm">
      <p>{t.madeBy}</p>
      <p className="flex gap-4">
        <a href="/llms.txt" className="hover:text-foreground transition-colors">
          llms.txt
        </a>
        <a href={KIT_SOURCE} target="_blank" rel="noreferrer" className="hover:text-foreground transition-colors">
          {t.github}
        </a>
      </p>
    </footer>
  )
}
