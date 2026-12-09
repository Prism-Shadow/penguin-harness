import * as React from "react"
import { Link, useParams } from "react-router"
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import { Button } from "@prismshadow/penguin-kit"

import { DocsToc } from "../site/docs-toc"
import { mdxComponents } from "../site/mdx-components"
import { usePrefs } from "../site/prefs"
import { PageActions } from "../site/page-actions"
import { components, docs, hasZhPage, loadComponentPage, loadDocPage, type PageModule } from "../site/registry"
import { strings } from "../site/strings"

function usePage(kind: "component" | "doc", slug: string, lang: "en" | "zh") {
  const [page, setPage] = React.useState<PageModule | null | undefined>(undefined)
  React.useEffect(() => {
    let live = true
    setPage(undefined)
    const loader = kind === "component" ? loadComponentPage(slug) : loadDocPage(slug, lang)
    if (!loader) {
      setPage(null)
      return
    }
    loader.then((m) => live && setPage(m))
    return () => {
      live = false
    }
  }, [kind, slug, lang])
  return page
}

export function DocsPage({ kind }: { kind: "component" | "doc" }) {
  const params = useParams()
  const slug = params.name ?? params.slug ?? "index"
  const { lang } = usePrefs()
  const page = usePage(kind, slug, lang)
  // In Chinese mode a page with no Chinese version says so, and its English text is marked as such.
  const english = lang === "zh" && !hasZhPage(kind, slug)
  const t = strings[lang]

  React.useEffect(() => {
    window.scrollTo(0, 0)
  }, [slug])

  if (page === undefined) return <div className="min-h-[60vh]" />
  if (page === null) return <p className="text-muted-foreground py-20">Not found: {slug}</p>

  const Content = page.default
  const fm = page.frontmatter ?? {}
  // Prev / next walk the sidebar: the docs pages, then the components (as on ui.shadcn.com).
  const sequence = [
    ...docs.map((d) => ({ to: d.slug === "index" ? "/docs" : `/docs/${d.slug}`, title: lang === "zh" ? (d.titleZh ?? d.title) : d.title })),
    ...components.map((c) => ({ to: `/docs/components/${c.slug}`, title: c.title })),
  ]
  const route = kind === "component" ? `/docs/components/${slug}` : slug === "index" ? "/docs" : `/docs/${slug}`
  const i = sequence.findIndex((p) => p.to === route)
  const prev = i > 0 ? sequence[i - 1] : undefined
  const next = i >= 0 && i < sequence.length - 1 ? sequence[i + 1] : undefined

  return (
    <div className="flex min-w-0 flex-1 gap-10">
      <article className="kit-prose min-w-0 flex-1 py-8 lg:py-10" data-page={slug}>
        <header className="mb-8">
          <div className="flex items-start justify-between gap-4">
            <h1 className="font-heading min-w-0 text-3xl font-semibold tracking-tight">
              {/* A component's name is API: its page title stays English in Chinese too. */}
              {lang === "zh" && kind === "doc" && fm.titleZh ? fm.titleZh : fm.title}
            </h1>
            <PageActions route={route} zh={kind === "doc" && hasZhPage("doc", slug)} prev={prev} next={next} />
          </div>
          {fm.description ? (
            <p lang={english && !fm.descriptionZh ? "en" : undefined} className="text-muted-foreground mt-2 text-base">
              {lang === "zh" ? (fm.descriptionZh ?? fm.description) : fm.description}
            </p>
          ) : null}
          {english ? <p className="text-muted-foreground mt-3 text-sm">{t.englishOnly}</p> : null}
        </header>
        {/* A component page opens on its preview, before any h2: name that section so a demo's own
            headings (AccordionHeader is an h3) do not skip a level. */}
        {kind === "component" ? <h2 className="sr-only">{t.preview}</h2> : null}
        <div lang={english ? "en" : undefined} className="kit-prose-body">
          <Content components={mdxComponents} />
        </div>
        {prev || next ? (
          <nav aria-label={t.pager} className="mt-16 flex items-center justify-between border-t pt-6">
            {prev ? (
              <Button variant="ghost" nativeButton={false} render={<Link to={prev.to} />}>
                <ChevronLeftIcon />
                {prev.title}
              </Button>
            ) : (
              <span />
            )}
            {next ? (
              <Button variant="ghost" nativeButton={false} render={<Link to={next.to} />}>
                {next.title}
                <ChevronRightIcon />
              </Button>
            ) : null}
          </nav>
        ) : null}
        <span className="sr-only">{t.siteName}</span>
      </article>
      <aside aria-label={t.onThisPage} className="sticky top-14 hidden h-[calc(100svh-3.5rem)] w-52 shrink-0 overflow-y-auto py-10 xl:block">
        <DocsToc deps={page} english={english} />
      </aside>
    </div>
  )
}
