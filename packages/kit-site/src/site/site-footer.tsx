import { usePrefs } from "./prefs"
import { GITHUB_URL } from "./site-header"
import { strings } from "./strings"

/** ui.shadcn.com's footer: one credit line with the source link. */
export function SiteFooter() {
  const { lang } = usePrefs()
  const [before, github, after] = strings[lang].footer("GitHub")
  return (
    <footer className="text-muted-foreground border-t py-6 text-sm">
      <div className="mx-auto max-w-[1400px] px-4 text-center text-pretty md:px-6 lg:text-left">
        {before}
        <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="kit-link">
          {github}
        </a>
        {after}
      </div>
    </footer>
  )
}
