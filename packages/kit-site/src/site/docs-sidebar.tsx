import { NavLink } from "react-router"
import { cn } from "@prismshadow/penguin-kit"

import { usePrefs } from "./prefs"
import { components, docs } from "./registry"
import { strings } from "./strings"

function Item({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <NavLink
      to={to}
      end
      className={({ isActive }) =>
        cn(
          "kit-side-link relative flex h-7 items-center rounded-md px-2 text-[13px] transition-colors",
          isActive
            ? "bg-accent text-foreground before:bg-brand font-medium before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full"
            : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
        )
      }
    >
      {children}
    </NavLink>
  )
}

export function DocsNav() {
  const { lang } = usePrefs()
  const t = strings[lang]
  return (
    <nav aria-label={t.docsNav} className="flex flex-col gap-6">
      <section>
        <h2 className="text-muted-foreground mb-1 px-2 text-xs font-medium">{t.getStarted}</h2>
        <div className="flex flex-col gap-px">
          <Item to="/docs">{lang === "zh" ? "介绍" : "Introduction"}</Item>
          {docs
            .filter((d) => d.slug !== "index")
            .map((d) => (
              <Item key={d.slug} to={`/docs/${d.slug}`}>
                {lang === "zh" ? (d.titleZh ?? d.title) : d.title}
              </Item>
            ))}
        </div>
      </section>
      <section>
        <h2 className="text-muted-foreground mb-1 px-2 text-xs font-medium">{t.componentsGroup}</h2>
        <div className="flex flex-col gap-px">
          {components.map((c) => (
            <Item key={c.slug} to={`/docs/components/${c.slug}`}>
              {c.title}
            </Item>
          ))}
        </div>
      </section>
    </nav>
  )
}

export function DocsSidebar() {
  const { lang } = usePrefs()
  return (
    <aside aria-label={strings[lang].docsAside} className="sticky top-14 hidden h-[calc(100svh-3.5rem)] w-60 shrink-0 overflow-y-auto py-6 pr-4 lg:block">
      <DocsNav />
    </aside>
  )
}
