import { usePrefs } from "./prefs"
import { GITHUB_URL } from "./site-header"
import { strings } from "./strings"

/** ui.shadcn.com's footer: one credit line with the source link, 96px tall, with no rule over it. */
export function SiteFooter() {
  const { lang } = usePrefs()
  const [before, github, after] = strings[lang].footer("GitHub")
  return (
    <footer className="text-muted-foreground text-sm">
      <div className="flex min-h-24 items-center justify-center px-6 py-6">
        <p className="text-center text-pretty">
          {before}
          <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="kit-link">
            {github}
          </a>
          {after}
        </p>
      </div>
    </footer>
  )
}
