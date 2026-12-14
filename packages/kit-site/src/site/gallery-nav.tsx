import { SideGroup, SideLink, SideNav } from "./docs-sidebar"
import { SURFACE_GROUPS, groupTitles, surfaceCopy } from "./gallery"
import { usePrefs } from "./prefs"
import { strings } from "./strings"

const label = { en: "Surfaces", zh: "界面" }

/** The Gallery’s sidebar: the overview, then every surface by group (packages/ui-gallery/src/app/surfaces.ts). */
export function GalleryNav() {
  const { lang } = usePrefs()
  const t = strings[lang]
  return (
    <SideNav label={label[lang]}>
      <SideGroup title={t.nav.gallery}>
        <SideLink to="/gallery">{t.patternsOverview}</SideLink>
      </SideGroup>
      {SURFACE_GROUPS.map((g) => (
        <SideGroup key={g.id} title={groupTitles[g.id][lang]}>
          {g.surfaces.map((s) => (
            <SideLink key={s.id} to={`/gallery/${s.id}`}>
              {surfaceCopy[s.id].title[lang]}
            </SideLink>
          ))}
        </SideGroup>
      ))}
    </SideNav>
  )
}
