import { SideLink } from "./docs-sidebar"
import { designGroups, designPages, designRoute } from "./design-pages"
import { usePrefs } from "./prefs"
import { strings } from "./strings"

/** The Design section's tree: the same rows and group labels as the docs sidebar. */
export function DesignNav() {
  const { lang } = usePrefs()
  return (
    <nav aria-label={strings[lang].designNav} className="flex flex-col gap-6">
      {designGroups.map((g) => (
        <section key={g.id}>
          {g.title ? <h2 className="text-muted-foreground flex h-8 items-center px-2 text-xs font-medium">{g.title[lang]}</h2> : null}
          <div className="flex flex-col gap-0.5">
            {g.slugs.map((slug) => {
              const p = designPages.find((x) => x.slug === slug)
              return p ? (
                <SideLink key={slug} to={designRoute(slug)}>
                  {p.title[lang]}
                </SideLink>
              ) : null
            })}
          </div>
        </section>
      ))}
    </nav>
  )
}

/** The docs sidebar's column, holding the Design tree. */
export function DesignSidebar() {
  const { lang } = usePrefs()
  return (
    <aside aria-label={strings[lang].designAside} className="sticky top-16 hidden h-[calc(100svh-4rem)] w-72 shrink-0 lg:block">
      <div aria-hidden className="absolute top-12 right-2 bottom-0 w-px bg-[linear-gradient(to_bottom,transparent_0%,var(--border)_10%,var(--border)_90%,transparent_100%)]" />
      <div className="scroll-fade-y h-full w-56 overflow-y-auto pt-12 pb-4 pl-4.5">
        <DesignNav />
      </div>
    </aside>
  )
}
