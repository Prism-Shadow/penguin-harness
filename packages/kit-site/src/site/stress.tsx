/**
 * Stress pages: every component family in its realistic states, in Chinese and English, and under
 * `?worst=1` with the break-ui worst case. The copyable demos in `src/examples` keep tidy data, like
 * ui.shadcn.com's (their copy follows the site language through `src/examples/zh.json`); these pages
 * are what the review loop screenshots for long CJK copy and worst-case data.
 *
 * A page lives in `src/stress/<name>.tsx`, default-exports its component and exports `meta`. Popups
 * that position against the viewport (dialogs, sheets, menus, toasts) render open in a section with
 * `frame`: an iframe of the same page with `?only=<section>`, so each one gets a viewport of its own
 * and can stay open next to the others.
 */
import * as React from "react"
import { Link, useParams } from "react-router"
import { Badge, cn } from "@prismshadow/penguin-kit"

import { type Lang, usePrefs } from "./prefs"

export interface StressMeta {
  title: { en: string; zh: string }
  /** Kit components the page covers, by their docs slug. */
  covers: string[]
}

interface StressModule {
  default: React.ComponentType
  meta: StressMeta
}

const modules = import.meta.glob<StressModule>("../stress/*.tsx")
const metas = import.meta.glob<StressMeta>("../stress/*.tsx", { import: "meta" })
const base = (p: string) => p.replace(/^.*\//, "").replace(/\.tsx$/, "")

export const stressNames = Object.keys(modules).map(base).sort()

/** The copy for the current language and data set: `pick({ en, zh }, { en, zh })`. */
export function useStress() {
  const { lang, worst } = usePrefs()
  function pick<T>(normal: Record<Lang, T>, worstCase?: Record<Lang, T>): T {
    return (worst && worstCase ? worstCase : normal)[lang]
  }
  return { lang, worst, pick }
}

/** Formats a count the way the product would, in the current language. */
export function useFormat() {
  const { lang } = usePrefs()
  const locale = lang === "zh" ? "zh-CN" : "en"
  return (n: number) => new Intl.NumberFormat(locale).format(n)
}

/** A count for a narrow slot (a sidebar badge): 1.2M / 123万, so it never needs truncating. */
export function useCompactFormat() {
  const { lang } = usePrefs()
  const locale = lang === "zh" ? "zh-CN" : "en"
  return (n: number) => new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(n)
}

const OnlyContext = React.createContext<{ name: string; only: string | null }>({ name: "", only: null })

function onlyParam() {
  return new URLSearchParams(location.search).get("only")
}

export function StressPage({ name, meta, children }: { name: string; meta: StressMeta; children: React.ReactNode }) {
  const { lang, worst } = usePrefs()
  const only = onlyParam()
  if (only) {
    return (
      <OnlyContext.Provider value={{ name, only }}>
        <main className="bg-background min-h-svh" data-view={`stress-${name}-${only}`}>
          {children}
        </main>
      </OnlyContext.Provider>
    )
  }
  return (
    <OnlyContext.Provider value={{ name, only: null }}>
      <main className="bg-background min-h-svh" data-page={`stress-${name}`}>
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-8 md:px-8">
          <header className="flex flex-col gap-2">
            <Link to="/stress" className="text-muted-foreground text-sm hover:underline">
              {lang === "zh" ? "压力页" : "Stress pages"}
            </Link>
            <h1 className="font-heading text-2xl font-semibold">{meta.title[lang]}</h1>
            <div className="flex flex-wrap gap-2">
              <Badge variant="outline">{lang === "zh" ? "中文" : "English"}</Badge>
              <Badge variant={worst ? "warning" : "secondary"}>
                {worst ? (lang === "zh" ? "最坏数据" : "Worst case") : lang === "zh" ? "常规数据" : "Normal data"}
              </Badge>
              {meta.covers.map((c) => (
                <Badge key={c} variant="ghost">
                  {c}
                </Badge>
              ))}
            </div>
          </header>
          {children}
        </div>
      </main>
    </OnlyContext.Provider>
  )
}

/**
 * One block on a stress page. With `frame`, the block renders in an iframe of `?only=<id>` that is
 * `height` pixels tall, so popups can be open without covering the rest of the page.
 */
export function Section({
  id,
  title,
  frame,
  height = 520,
  className,
  children,
}: {
  id: string
  title: string
  frame?: boolean
  height?: number
  className?: string
  children: React.ReactNode
}) {
  const { name, only } = React.useContext(OnlyContext)
  const { mode, lang, worst } = usePrefs()
  // Alone in its frame, the section is the whole page: its title becomes the page's h1.
  if (only)
    return id === only ? (
      <div className={cn("p-6", className)}>
        <h1 className="sr-only">{title}</h1>
        {children}
      </div>
    ) : null
  const q = new URLSearchParams({ only: id, mode, lang, ...(worst ? { worst: "1" } : {}) })
  return (
    <section className="flex flex-col gap-3" data-stress-section={id}>
      <h2 className="text-muted-foreground text-sm font-medium">{title}</h2>
      {frame ? (
        <div className="overflow-hidden rounded-xl border">
          <iframe
            src={`${import.meta.env.BASE_URL.replace(/\/$/, "")}/stress/${name}?${q}`}
            title={title}
            className="block w-full"
            style={{ height }}
            data-stress-frame={id}
          />
        </div>
      ) : (
        <div className={cn("rounded-xl border p-4 md:p-6", className)}>{children}</div>
      )}
    </section>
  )
}

/** A labeled row of examples inside a section. */
export function Row({ label, className, children }: { label?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      {label ? <div className="text-muted-foreground text-xs">{label}</div> : null}
      <div className={cn("flex flex-wrap items-center gap-3", className)}>{children}</div>
    </div>
  )
}

const lazyPages = new Map<string, React.LazyExoticComponent<React.ComponentType>>()

function lazyPage(name: string) {
  let page = lazyPages.get(name)
  if (!page) {
    const loader = modules[`../stress/${name}.tsx`]
    page = React.lazy(async () => (loader ? await loader() : { default: () => <MissingPage name={name} /> }))
    lazyPages.set(name, page)
  }
  return page
}

function MissingPage({ name }: { name: string }) {
  return (
    <p className="text-muted-foreground p-10 text-sm" data-page={`stress-missing-${name}`}>
      No stress page named {name}.
    </p>
  )
}

class StressBoundary extends React.Component<{ name: string; children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    if (this.state.error) {
      return (
        <p className="text-destructive p-10 text-sm" data-page={`stress-error-${this.props.name}`} data-demo-error={this.props.name}>
          {this.props.name}: {this.state.error.message}
        </p>
      )
    }
    return this.props.children
  }
}

/** The bare `/stress/:name` route. */
export function StressRoute() {
  const { name = "" } = useParams()
  const Page = lazyPage(name)
  return (
    <StressBoundary name={name}>
      <React.Suspense fallback={null}>
        <Page />
      </React.Suspense>
    </StressBoundary>
  )
}

/** The bare `/stress` index. */
export function StressIndex() {
  const { lang } = usePrefs()
  const [loaded, setLoaded] = React.useState<Record<string, StressMeta>>({})
  React.useEffect(() => {
    let live = true
    Promise.all(
      Object.entries(metas).map(async ([path, load]) => [base(path), await load()] as const)
    ).then((entries) => {
      if (live) setLoaded(Object.fromEntries(entries))
    })
    return () => {
      live = false
    }
  }, [])
  const search = location.search
  return (
    <main className="bg-background min-h-svh" data-page="stress-index">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 md:px-8">
        <h1 className="font-heading text-2xl font-semibold">{lang === "zh" ? "压力页" : "Stress pages"}</h1>
        <p className="text-muted-foreground text-sm">
          {lang === "zh"
            ? "每个组件族的真实状态，中英文各一套；加上 ?worst=1 换成最坏数据。"
            : "Every component family in its realistic states, in Chinese and English. Add ?worst=1 for the worst case."}
        </p>
        <ul className="flex flex-col divide-y rounded-xl border">
          {stressNames.map((name) => (
            <li key={name} className="flex flex-col gap-1 px-4 py-3">
              <Link to={`/stress/${name}${search}`} className="font-medium hover:underline">
                {loaded[name]?.title[lang] ?? name}
              </Link>
              <span className="text-muted-foreground text-xs">{loaded[name]?.covers.join(", ")}</span>
            </li>
          ))}
        </ul>
      </div>
    </main>
  )
}
