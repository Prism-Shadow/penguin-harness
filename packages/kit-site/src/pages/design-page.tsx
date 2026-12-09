import * as React from "react"
import { Link, useParams } from "react-router"
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import { buttonVariants, cn } from "@prismshadow/penguin-kit"

import { designPages, designRoute, designSequence } from "../site/design-pages"
import { agentTextOf } from "../site/design-source"
import { DocsToc } from "../site/docs-toc"
import { ComponentPreview } from "../site/component-preview"
import { mdxComponents } from "../site/mdx-components"
import { Do, Dont } from "../site/pattern-template"
import { PageActions } from "../site/page-actions"
import { usePrefs } from "../site/prefs"
import { hasZhDesignPage, loadDesignPage, type PageModule } from "../site/registry"
import { strings } from "../site/strings"
import { TokensPage } from "./tokens"

/**
 * A guideline page shows its examples, not their code (as M3, Carbon and Primer do): every preview on
 * a Design page, Do and Don't included, drops the code peek and hugs its demo.
 */
const designMdxComponents = {
  ...mdxComponents,
  ComponentPreview: (props: React.ComponentProps<typeof ComponentPreview>) => <ComponentPreview hideCode compact {...props} />,
  Do: (props: React.ComponentProps<typeof Do>) => <Do hideCode compact {...props} />,
  Dont: (props: React.ComponentProps<typeof Dont>) => <Dont hideCode compact {...props} />,
}

/** React pages of the section, by slug (design-pages.ts `custom`). */
const customPages: Record<string, React.ComponentType> = { tokens: TokensPage }

function useDesignModule(slug: string, lang: "en" | "zh", enabled: boolean) {
  const [page, setPage] = React.useState<PageModule | null | undefined>(undefined)
  React.useEffect(() => {
    if (!enabled) return
    let live = true
    setPage(undefined)
    const loader = loadDesignPage(slug, lang)
    if (!loader) {
      setPage(null)
      return
    }
    loader.then((m) => live && setPage(m))
    return () => {
      live = false
    }
  }, [slug, lang, enabled])
  return page
}

/**
 * A page of the Design section (/design, /design/<slug>): the docs page's anatomy (a 640px column,
 * page actions, prev / next, a table of contents from xl). A page generated from DESIGN.md copies
 * its DESIGN.md sections for agents; a React page (tokens) takes the width of the column and the
 * table of contents together.
 */
export function DesignPage() {
  const { slug = "index" } = useParams()
  const { lang } = usePrefs()
  const t = strings[lang]
  const entry = designPages.find((p) => p.slug === slug)
  const Custom = entry?.custom ? customPages[slug] : undefined
  const page = useDesignModule(slug, lang, !!entry && !Custom)
  // In Chinese a page with no Chinese version says so, and its text is marked English.
  const english = lang === "zh" && !Custom && !hasZhDesignPage(slug)

  React.useEffect(() => {
    window.scrollTo(0, 0)
  }, [slug])

  if (!entry) return <p className="text-muted-foreground py-20">Not found: {slug}</p>
  if (!Custom && page === undefined) return <div className="min-h-[60vh]" />
  if (!Custom && !page) return <p className="text-muted-foreground py-20">Not found: {slug}</p>

  const sequence = designSequence().map((p) => ({ to: designRoute(p.slug), title: p.title[lang] }))
  const route = designRoute(slug)
  const i = sequence.findIndex((p) => p.to === route)
  const prev = i > 0 ? sequence[i - 1] : undefined
  const next = i >= 0 && i < sequence.length - 1 ? sequence[i + 1] : undefined
  const Content = page?.default

  return (
    <div className="flex min-w-0 flex-1 items-stretch">
      <div className="flex min-w-0 flex-1 flex-col">
        <article
          className={cn(
            "mx-auto w-full min-w-0 px-4 py-6 md:px-0 lg:pt-12 lg:pb-8",
            // A React page brings its own type; the docs prose (15px, chip-styled code) is for MDX.
            Custom ? "max-w-[72rem] md:px-6" : "kit-prose max-w-[40rem]"
          )}
          data-page={`design-${slug}`}
        >
          <header className="mb-6">
            <div className="flex items-start justify-between gap-4">
              <h1 className="font-heading min-w-0 scroll-m-24 text-3xl font-semibold tracking-tight">{entry.title[lang]}</h1>
              <PageActions
                route={route}
                zh={!Custom && hasZhDesignPage(slug)}
                agentText={entry.sections ? agentTextOf(entry.sections) : undefined}
                forAgents
                prev={prev}
                next={next}
              />
            </div>
            {/* The overview's lead says what the section is; its description is for the agents' index. */}
            {slug !== "index" ? (
              <p className="text-muted-foreground mt-2 text-base text-pretty md:max-w-[80%]">{entry.description[lang]}</p>
            ) : null}
            {english ? <p className="text-muted-foreground mt-3 text-sm">{t.englishOnly}</p> : null}
          </header>
          {Custom ? (
            <Custom />
          ) : Content ? (
            <div lang={english ? "en" : undefined} className="kit-prose-body kit-design-body">
              <Content components={designMdxComponents} />
            </div>
          ) : null}
          {prev || next ? (
            <nav aria-label={t.pager} className="mt-12 flex h-16 items-center justify-between gap-2">
              {prev ? (
                <Link to={prev.to} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                  <ChevronLeftIcon data-icon="inline-start" />
                  {prev.title}
                </Link>
              ) : (
                <span />
              )}
              {next ? (
                <Link to={next.to} className={buttonVariants({ variant: "secondary", size: "sm" })}>
                  {next.title}
                  <ChevronRightIcon data-icon="inline-end" />
                </Link>
              ) : null}
            </nav>
          ) : null}
        </article>
      </div>
      {Custom ? null : (
        <aside aria-label={t.onThisPage} className="sticky top-16 hidden h-[calc(100svh-4rem)] w-72 shrink-0 overflow-y-auto px-8 pt-8 pb-8 xl:block">
          <DocsToc deps={page} english={english} />
        </aside>
      )}
    </div>
  )
}
