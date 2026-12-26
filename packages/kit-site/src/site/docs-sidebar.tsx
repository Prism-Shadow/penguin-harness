import { NavLink } from "react-router"
import { cn } from "@prismshadow/penguin-kit"

import { usePrefs } from "./prefs"
import { components, docs } from "./registry"
import { strings } from "./strings"

export function SideLink({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <NavLink
      to={to}
      end
      className={({ isActive }) =>
        cn(
          // ui.shadcn.com's docs rows: 30px, 12.8px medium ink, the fill hugging the label. The current
          // page takes the accent fill; no marker (DESIGN.md, Focus and state).
          "kit-side-link flex min-h-[30px] w-fit max-w-full items-center rounded-md px-2 py-1.5 text-[0.8rem] leading-[calc(20/14)] font-medium transition-colors",
          isActive ? "bg-accent text-foreground" : "text-foreground hover:bg-accent"
        )
      }
    >
      {children}
    </NavLink>
  )
}

/**
 * One group of a sidebar: a 32px label row (h-8), then its links 2px apart, as on ui.shadcn.com.
 * Every sidebar of the site (Docs, Design, Patterns, Gallery) is a SideNav of SideGroups, so the
 * tree keeps its rhythm from one section to the next.
 */
export function SideGroup({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-muted-foreground flex h-8 items-center px-2 text-xs font-medium">{title}</h2>
      <div className="flex flex-col gap-0.5">{children}</div>
    </section>
  )
}

/** A sidebar's tree: its groups, 24px apart. */
export function SideNav({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <nav aria-label={label} className="flex flex-col gap-6">
      {children}
    </nav>
  )
}

export function DocsNav() {
  const { lang } = usePrefs()
  const t = strings[lang]
  return (
    <SideNav label={t.docsNav}>
      <SideGroup title={t.getStarted}>
        {docs.map((d) => (
          <SideLink key={d.slug} to={d.slug === "index" ? "/docs" : `/docs/${d.slug}`}>
            {lang === "zh" ? (d.titleZh ?? d.title) : d.title}
          </SideLink>
        ))}
      </SideGroup>
      <SideGroup title={t.componentsGroup}>
        {components.map((c) => (
          <SideLink key={c.slug} to={`/docs/components/${c.slug}`}>
            {c.title}
          </SideLink>
        ))}
      </SideGroup>
    </SideNav>
  )
}

/** The sidebar column of ui.shadcn.com's docs layout, holding `children` (a nav). */
export function DocsSidebar({ label, children }: { label?: string; children?: React.ReactNode }) {
  const { lang } = usePrefs()
  return (
    // A 288px column with a 224px scroller, as on ui.shadcn.com; the rule on its right fades out at
    // both ends. The scroller's 48px top matches the page's (--site-page-pt), so the first group
    // label sits level with the page's h1 instead of above it.
    <aside aria-label={label ?? strings[lang].docsAside} className="sticky top-16 hidden h-[calc(100svh-(--spacing(16)))] w-[18rem] shrink-0 lg:block">
      <div aria-hidden className="absolute top-12 right-2 bottom-0 w-px bg-[linear-gradient(to_bottom,transparent_0%,var(--border)_10%,var(--border)_90%,transparent_100%)]" />
      <div className="scroll-fade-y h-full w-56 overflow-y-auto pt-12 pb-4 pl-4.5">
        {children ?? <DocsNav />}
      </div>
    </aside>
  )
}
