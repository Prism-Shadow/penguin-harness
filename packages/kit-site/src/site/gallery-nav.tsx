import { SideLink } from "./docs-sidebar"
import { SURFACE_GROUPS, groupTitles, surfaceCopy } from "./gallery"
import { usePrefs } from "./prefs"
import { strings } from "./strings"

const label = { en: "Surfaces", zh: "界面" }

/** The Gallery’s sidebar: the overview, then every surface by group (packages/ui-gallery/src/app/surfaces.ts). */
export function GalleryNav() {
  const { lang } = usePrefs()
  const t = strings[lang]
  return (
    <nav aria-label={label[lang]} className="flex flex-col gap-4">
      <section>
        <h2 className="text-muted-foreground mb-1 px-2 text-xs font-medium">{t.nav.gallery}</h2>
        <div className="flex flex-col gap-0.5">
          <SideLink to="/gallery">{t.patternsOverview}</SideLink>
        </div>
      </section>
      {SURFACE_GROUPS.map((g) => (
        <section key={g.id}>
          <h2 className="text-muted-foreground mb-1 px-2 text-xs font-medium">{groupTitles[g.id][lang]}</h2>
          <div className="flex flex-col gap-0.5">
            {g.surfaces.map((s) => (
              <SideLink key={s.id} to={`/gallery/${s.id}`}>
                {surfaceCopy[s.id].title[lang]}
              </SideLink>
            ))}
          </div>
        </section>
      ))}
    </nav>
  )
}
