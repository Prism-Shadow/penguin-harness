import * as React from "react"
import { Link, useParams } from "react-router"
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import { buttonVariants, cn } from "@prismshadow/penguin-kit"

import { DocsToc } from "../site/docs-toc"
import { mdxComponents } from "../site/mdx-components"
import { NotFound } from "../site/not-found"
import { usePrefs } from "../site/prefs"
import { PageActions } from "../site/page-actions"
import { groupedPatterns, patternTitle } from "../site/patterns-nav"
import { components, docs, hasZhPage, loadComponentPage, loadDocPage, loadPatternPage, type PageModule } from "../site/registry"
import { SizesNote } from "../site/sizes"
import { strings } from "../site/strings"

type Kind = "component" | "doc" | "pattern"

function usePage(kind: Kind, slug: string, lang: "en" | "zh") {
  const [page, setPage] = React.useState<PageModule | null | undefined>(undefined)
  React.useEffect(() => {
    let live = true
    setPage(undefined)
    const loader =
      kind === "component" ? loadComponentPage(slug, lang) : kind === "pattern" ? loadPatternPage(slug, lang) : loadDocPage(slug, lang)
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

export function DocsPage({ kind }: { kind: Kind }) {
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
  if (page === null) return <NotFound />

  const Content = page.default
  const fm = page.frontmatter ?? {}
  // Prev / next walk the sidebar: the docs pages, then the components (as on ui.shadcn.com). A
  // pattern page walks the Patterns sidebar instead: the overview, then each group's pages.
  const sequence =
    kind === "pattern"
      ? [
          { to: "/patterns", title: t.patternsOverview },
          ...groupedPatterns(lang).flatMap((g) => g.pages.map((p) => ({ to: `/patterns/${p.slug}`, title: patternTitle(p, lang) }))),
        ]
      : [
          ...docs.map((d) => ({ to: d.slug === "index" ? "/docs" : `/docs/${d.slug}`, title: lang === "zh" ? (d.titleZh ?? d.title) : d.title })),
          ...components.map((c) => ({ to: `/docs/components/${c.slug}`, title: c.title })),
        ]
  const route =
    kind === "component"
      ? `/docs/components/${slug}`
      : kind === "pattern"
        ? `/patterns/${slug}`
        : slug === "index"
          ? "/docs"
          : `/docs/${slug}`
  const i = sequence.findIndex((p) => p.to === route)
  const prev = i > 0 ? sequence[i - 1] : undefined
  const next = i >= 0 && i < sequence.length - 1 ? sequence[i + 1] : undefined

  return (
    // ui.shadcn.com's page: a 640px column centred in the space beside the sidebar, and a 288px
    // table of contents at the right edge from xl. The column's box carries the page gutter
    // (app.css, --site-page-px) at every width, so an article wider than the space left for it
    // (a pattern page at 1024) still stands clear of the sidebar and the window edge.
    <div className="flex min-w-0 flex-1 items-stretch">
      <div className="flex min-w-0 flex-1 flex-col px-(--site-page-px)">
      {/* A pattern page leads with a picture and sets its do and don't side by side: 48rem, not 40. */}
      <article
        className={cn(
          "kit-prose mx-auto w-full min-w-0 pt-(--site-page-pt) pb-6 lg:pb-8",
          kind === "pattern" ? "max-w-[48rem]" : "max-w-[40rem]"
        )}
        data-page={slug}
        data-kind={kind}
      >
        <header className="mb-6">
          <div className="flex items-start justify-between gap-4">
            <h1 className="font-heading min-w-0 scroll-m-24 text-3xl font-semibold tracking-tight">
              {/* A component's name is API: its page title stays English in Chinese too. */}
              {lang === "zh" && kind !== "component" && fm.titleZh ? fm.titleZh : fm.title}
            </h1>
            <PageActions route={route} zh={hasZhPage(kind, slug)} prev={prev} next={next} />
          </div>
          {fm.description ? (
            <p
              lang={english && !fm.descriptionZh ? "en" : undefined}
              className="text-muted-foreground mt-2 text-base text-pretty md:max-w-[80%]"
            >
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
        {page.statesPixels ? <SizesNote className="text-muted-foreground mt-10 border-t pt-4 text-sm text-pretty" /> : null}
        {prev || next ? (
          // Each link takes at most half the row, and a long label wraps.
          <nav aria-label={t.pager} className="mt-12 flex min-h-16 items-center justify-between gap-2">
            {prev ? (
              <Link to={prev.to} className={buttonVariants({ variant: "secondary", size: "sm", className: "max-w-[calc(50%-0.25rem)]! text-left" })}>
                <ChevronLeftIcon data-icon="inline-start" />
                {prev.title}
              </Link>
            ) : (
              <span />
            )}
            {next ? (
              <Link to={next.to} className={buttonVariants({ variant: "secondary", size: "sm", className: "max-w-[calc(50%-0.25rem)]! text-right" })}>
                {next.title}
                <ChevronRightIcon data-icon="inline-end" />
              </Link>
            ) : null}
          </nav>
        ) : null}
        <span className="sr-only">{t.siteName}</span>
      </article>
      </div>
      <aside aria-label={t.onThisPage} className="sticky top-16 hidden h-[calc(100svh-(--spacing(16)))] w-[18rem] shrink-0 overflow-y-auto px-8 pt-8 pb-8 xl:block">
        <DocsToc deps={page} english={english} />
      </aside>
    </div>
  )
}
