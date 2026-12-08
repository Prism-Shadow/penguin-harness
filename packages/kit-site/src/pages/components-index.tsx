import { Link } from "react-router"

import { usePrefs } from "../site/prefs"
import { components } from "../site/registry"
import { strings } from "../site/strings"

export function ComponentsIndex() {
  const { lang } = usePrefs()
  const t = strings[lang]
  return (
    <div className="min-w-0 flex-1 py-8 lg:py-10" data-page="components">
      <h1 className="font-heading text-3xl font-semibold tracking-tight">{t.nav.components}</h1>
      <p className="text-muted-foreground mt-2 text-base">
        {lang === "zh"
          ? `共 ${components.length} 个组件，API 与 shadcn/ui 的 Base UI 版本一致。`
          : `${components.length} components, with the API of shadcn/ui on Base UI.`}
      </p>
      <div className="mt-8 grid grid-cols-1 gap-x-8 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
        {components.map((c) => (
          <Link
            key={c.slug}
            to={`/docs/components/${c.slug}`}
            className="hover:text-foreground text-foreground/85 py-1.5 text-[15px] transition-colors"
          >
            {c.title}
          </Link>
        ))}
      </div>
    </div>
  )
}
