import { DocsSidebar, SideGroup, SideLink, SideNav } from "./docs-sidebar"
import { designGroups, designPages, designRoute } from "./design-pages"
import { usePrefs } from "./prefs"
import { strings } from "./strings"

/**
 * The Design section's tree: the docs sidebar's groups. The first group (Overview, Principles) has
 * no title of its own in design-pages.ts, so it takes the section's name, as the Patterns and
 * Gallery trees open with theirs: every sidebar starts with a label on the same line.
 */
export function DesignNav() {
  const { lang } = usePrefs()
  const t = strings[lang]
  return (
    <SideNav label={t.designNav}>
      {designGroups.map((g) => (
        <SideGroup key={g.id} title={g.title ? g.title[lang] : t.designGroup}>
          {g.slugs.map((slug) => {
            const p = designPages.find((x) => x.slug === slug)
            return p ? (
              <SideLink key={slug} to={designRoute(slug)}>
                {p.title[lang]}
              </SideLink>
            ) : null
          })}
        </SideGroup>
      ))}
    </SideNav>
  )
}

/** The docs sidebar's column, holding the Design tree. */
export function DesignSidebar() {
  const { lang } = usePrefs()
  return (
    <DocsSidebar label={strings[lang].designAside}>
      <DesignNav />
    </DocsSidebar>
  )
}
