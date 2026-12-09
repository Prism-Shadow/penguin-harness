import * as React from "react"
import { Link, useParams } from "react-router"
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import { Button } from "@prismshadow/penguin-kit"

import { DocsToc } from "../site/docs-toc"
import { mdxComponents } from "../site/mdx-components"
import { usePrefs } from "../site/prefs"
import { components, loadComponentPage, loadDocPage, type PageModule } from "../site/registry"
import { strings } from "../site/strings"

function usePage(kind: "component" | "doc", slug: string) {
  const [page, setPage] = React.useState<PageModule | null | undefined>(undefined)
  React.useEffect(() => {
    let live = true
    setPage(undefined)
    const loader = kind === "component" ? loadComponentPage(slug) : loadDocPage(slug)
    if (!loader) {
      setPage(null)
      return
    }
    loader.then((m) => live && setPage(m))
    return () => {
      live = false
    }
  }, [kind, slug])
  return page
}

export function DocsPage({ kind }: { kind: "component" | "doc" }) {
  const params = useParams()
  const slug = params.name ?? params.slug ?? "index"
  const page = usePage(kind, slug)
  const { lang } = usePrefs()
  const t = strings[lang]

  React.useEffect(() => {
    window.scrollTo(0, 0)
  }, [slug])

  if (page === undefined) return <div className="min-h-[60vh]" />
  if (page === null) return <p className="text-muted-foreground py-20">Not found: {slug}</p>

  const Content = page.default
  const fm = page.frontmatter ?? {}
  const i = kind === "component" ? components.findIndex((c) => c.slug === slug) : -1
  const prev = i > 0 ? components[i - 1] : undefined
  const next = i >= 0 && i < components.length - 1 ? components[i + 1] : undefined

  return (
    <div className="flex min-w-0 flex-1 gap-10">
      <article className="kit-prose min-w-0 flex-1 py-8 lg:py-10" data-page={slug}>
        <header className="mb-8">
          <h1 className="font-heading text-3xl font-semibold tracking-tight">{fm.title}</h1>
          {fm.description ? <p className="text-muted-foreground mt-2 text-base">{fm.description}</p> : null}
        </header>
        {/* A component page opens on its preview, before any h2: name that section so a demo's own
            headings (AccordionHeader is an h3) do not skip a level. */}
        {kind === "component" ? <h2 className="sr-only">{t.preview}</h2> : null}
        <Content components={mdxComponents} />
        {prev || next ? (
          <nav aria-label={t.pager} className="mt-16 flex items-center justify-between border-t pt-6">
            {prev ? (
              <Button variant="ghost" nativeButton={false} render={<Link to={`/docs/components/${prev.slug}`} />}>
                <ChevronLeftIcon />
                {prev.title}
              </Button>
            ) : (
              <span />
            )}
            {next ? (
              <Button variant="ghost" nativeButton={false} render={<Link to={`/docs/components/${next.slug}`} />}>
                {next.title}
                <ChevronRightIcon />
              </Button>
            ) : null}
          </nav>
        ) : null}
        <span className="sr-only">{t.siteName}</span>
      </article>
      <aside aria-label={t.onThisPage} className="sticky top-14 hidden h-[calc(100svh-3.5rem)] w-52 shrink-0 overflow-y-auto py-10 xl:block">
        <DocsToc deps={slug} />
      </aside>
    </div>
  )
}
